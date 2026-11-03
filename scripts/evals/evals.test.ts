/**
 * Tests for the agent-driven eval runner.
 *
 * The prediction check is tested on a finished project this repository
 * already has, `examples/sample-deck`, whose past-due, due-today and
 * due-soon keys are the three the `omnifocus-counts` scenario asks for. The
 * keys are found by what they show, every question is observed on the
 * headless deck and the simulator, and answers the test supplies are scored:
 * answers written by hand from the sample deck's code score right, and
 * answers a careless reader could give score wrong. The truth is always what
 * the deck did; no expected render is taken from the deck's output.
 *
 * The prepare step is tested end to end: a run prepared from the
 * `counter-only` fixture installs a package from the registry and passes
 * `pnpm run check` with no word about installs. Like every test that
 * resolves a workspace package through `dist`, these need the workspace
 * built first, and the prepare test needs the network for its install.
 *
 * Nothing here starts a Claude Code session: the reader's dispatch and the
 * agent's turns are the supervisor's, run by hand.
 *
 * @see https://code.claude.com/docs/en/cli-reference for the `claude` flags
 * the sessions are started with and the `--output-format json` result.
 * @see https://code.claude.com/docs/en/permissions for where the file tools
 * read without a prompt (the working directory and the directories
 * `--add-dir` adds), for a `cd` into those directories being read-only, and
 * for the `Edit(//path/**)` form of an absolute-path deny rule.
 * @see https://code.claude.com/docs/en/memory for `CLAUDE.md` being read from
 * the working directory at the start of every session.
 * @see https://pnpm.io/settings for `overrides`, `allowBuilds` and
 * `verifyDepsBeforeRun`, which the prepared project depends on.
 */
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";

import { STREAM_DECK_PLUS_XL, defineDataButton, defineLayout, defineSource } from "@liquideck/core";
import type { DeckLayout } from "@liquideck/core";
import { beforeAll, describe, expect, it } from "vitest";

import { loadLayout } from "../fixtures/checks.ts";
import { listScenarioDirs, readScenario } from "../fixtures/scenario.ts";
import { AGENT_TOOLS, agentArgs, agentDeniedTools, isolationProblems, readerArgs, readerReply, sessionEnv, sessionProblems } from "./claude.ts";
import { NOT_DISPATCHED, askReader, checkKeys, fillResults, observeQuestions, profileSlots, scoreQuestions } from "./judge.ts";
import { accuracy, parseAnswers } from "./prediction.ts";
import type { Answer } from "./prediction.ts";
import { emptyResults, resultsProblems } from "./results.ts";
import type { CountKeysResults } from "./results.ts";
import { EVAL_STATEMENT_FILE, evalStatement, pnpm, prepareRun, runPaths } from "./run-dir.ts";
import type { RunRecord, TurnRecord } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";
import type { CountKeysScenario } from "./scenario.ts";
import { locateKeys } from "./truth.ts";
import type { Located, Observation } from "./truth.ts";

const ROOT = new URL("../../", import.meta.url).pathname;
const SCENARIOS = join(ROOT, "scenarios");
const OMNIFOCUS_COUNTS = join(SCENARIOS, "omnifocus-counts");
const SAMPLE_DECK = join(ROOT, "examples", "sample-deck");

/** Each sample-deck key's ring, as its button builds it (`examples/sample-deck/src/buttons/`). */
const PAST_DUE_RING = { type: "ring", color: "#ff3b30", label: "past due" } as const;
const DUE_TODAY_RING = { type: "ring", color: "#ff9500", label: "due today" } as const;
const DUE_SOON_RING = { type: "ring", color: "#ffcc00", label: "due soon" } as const;

/**
 * The right answer to every question, written from the sample deck's
 * buttons and core's documented behaviour, never from what the deck did.
 */
const RIGHT_ANSWERS: readonly Answer[] = [
  // omnifocus-counts.ts, past due: no count yet renders `…`, dim; a tap or a hold has not happened.
  { id: "past-due-before-data", renders: { ...PAST_DUE_RING, text: "…", glow: 0 }, fired: [], where: "src/buttons/omnifocus-counts.ts" },
  // omnifocus-counts.ts, past due: a count above zero is core's pulse over the ring, the ring without a glow of its own.
  {
    id: "past-due-counts",
    renders: { type: "effect", effect: "pulse", params: { frame: { ...PAST_DUE_RING, text: "3" }, periodMs: 1200 } },
    fired: [],
    where: "src/buttons/omnifocus-counts.ts",
  },
  // omnifocus-counts.ts, due soon: zero shows `0`, glow 0.
  { id: "due-soon-zero", renders: { ...DUE_SOON_RING, text: "0", glow: 0 }, fired: [], where: "src/buttons/omnifocus-counts.ts" },
  // omnifocus-counts.ts, past due: a hold fires `open` with "past due" and keeps the count, so it still pulses.
  {
    id: "past-due-hold",
    renders: { type: "effect", effect: "pulse", params: { frame: { ...PAST_DUE_RING, text: "3" }, periodMs: 1200 } },
    fired: [{ action: "open", payload: "past due" }],
    where: "src/buttons/omnifocus-counts.ts",
  },
  // omnifocus-counts.ts, due today: a tap does nothing; the count of 5 glows at 1.
  { id: "due-today-tap", renders: { ...DUE_TODAY_RING, text: "5", glow: 1 }, fired: [], where: "src/buttons/omnifocus-counts.ts" },
  // core's button.ts: a failure keeps the last count and marks it stale; omnifocus-counts.ts writes stale in the label.
  { id: "due-today-failure", renders: { ...DUE_TODAY_RING, text: "5", label: "due today (stale)", glow: 1 }, fired: [], where: "src/buttons/omnifocus-counts.ts" },
  // core's button.ts: before any data there is nothing to be stale, so the key still shows `…`.
  { id: "due-soon-failure-first", renders: { ...DUE_SOON_RING, text: "…", glow: 0 }, fired: [], where: "src/buttons/omnifocus-counts.ts" },
  // omnifocus-counts.ts, past due: a later count of zero sits dim and still.
  { id: "past-due-cleared", renders: { ...PAST_DUE_RING, text: "0", glow: 0 }, fired: [], where: "src/buttons/omnifocus-counts.ts" },
];

/** The omnifocus-counts scenario, which is graded by its count keys. */
async function omnifocusCounts(): Promise<CountKeysScenario> {
  const scenario = await readAgentScenario(OMNIFOCUS_COUNTS);
  if (scenario.grading !== "count-keys") {
    throw new Error("omnifocus-counts must be graded by its count keys");
  }
  return scenario;
}

/** Replace some of the right answers with others. */
function answersWith(...replacements: readonly Answer[]): Map<string, Answer> {
  const answers = new Map(RIGHT_ANSWERS.map((answer) => [answer.id, answer]));
  for (const replacement of replacements) {
    answers.set(replacement.id, replacement);
  }
  return answers;
}

/** The right answer to a question. */
function rightAnswer(id: string): Answer {
  const answer = RIGHT_ANSWERS.find((entry) => entry.id === id);
  if (answer === undefined) {
    throw new Error(`no right answer is written for ${id}`);
  }
  return answer;
}

describe("the omnifocus-counts scenario", () => {
  it("is read as an agent-driven scenario and refused by the recorded runner", async () => {
    const scenario = await omnifocusCounts();
    expect(scenario.arms.today?.fixture).toBe("counter-only");
    expect(scenario.keys.map((key) => key.state)).toEqual(["pastDue", "dueToday", "dueSoon"]);
    expect(scenario.questions.length).toBeGreaterThan(0);
    await expect(readScenario(OMNIFOCUS_COUNTS)).rejects.toThrow(/agent-driven scenario/);
  });

  it("names the model every run uses, Mike's call: Sonnet 5.5", async () => {
    expect((await readAgentScenario(OMNIFOCUS_COUNTS)).model).toBe("claude-sonnet-5-5");
  });

  it("refuses a scenario that does not name its model", async () => {
    const dir = await mkdtemp(join(tmpdir(), "liquideck-scenario-"));
    const raw = JSON.parse(await readFile(join(OMNIFOCUS_COUNTS, "scenario.json"), "utf8")) as Record<string, unknown>;
    await writeFile(join(dir, "scenario.json"), JSON.stringify({ ...raw, model: undefined }));
    await expect(readAgentScenario(dir)).rejects.toThrow(/"model" must name the model/);
  });

  it("is listed with the agent-driven scenarios and never with the recorded ones", async () => {
    expect(await listScenarioDirs(SCENARIOS, "agent")).toEqual([OMNIFOCUS_COUNTS, join(SCENARIOS, "whole-deck")]);
    expect(await listScenarioDirs(SCENARIOS)).not.toContain(OMNIFOCUS_COUNTS);
  });

  it("refuses a question about a key the scenario does not ask for", async () => {
    const dir = await mkdtemp(join(tmpdir(), "liquideck-scenario-"));
    const raw = JSON.parse(await readFile(join(OMNIFOCUS_COUNTS, "scenario.json"), "utf8")) as { questions: { key: string }[] };
    const [first] = raw.questions;
    if (first !== undefined) {
      first.key = "overdue";
    }
    await writeFile(join(dir, "scenario.json"), JSON.stringify(raw));
    await expect(readAgentScenario(dir)).rejects.toThrow(/scenario\.json/);
  });
});

describe("the prediction check on examples/sample-deck", () => {
  let scenario: CountKeysScenario;
  let layout: DeckLayout;
  let located: Located;
  let observations: Map<string, Observation | string>;

  beforeAll(async () => {
    scenario = await omnifocusCounts();
    layout = await loadLayout(SAMPLE_DECK, join(await mkdtemp(join(tmpdir(), "liquideck-layout-")), "layout.mjs"));
    located = await locateKeys(layout, scenario);
    observations = await observeQuestions(layout, scenario, located);
  }, 60_000);

  it("expects the profile on every key the layout uses: its buttons, and a keyed flow's home key and region (scale-01 failed for a flow's home key)", () => {
    // src/layout.ts: nine buttons; the task cascade's home at 1,3 and its region 1,4 to 1,8, over two of the buttons; the AV dial has no key.
    const slot = (row: number, column: number) => ({ row, column });
    expect(profileSlots(layout)).toEqual([slot(0, 0), slot(0, 1), slot(0, 2), slot(0, 3), slot(1, 3), slot(1, 4), slot(1, 5), slot(1, 6), slot(1, 7), slot(1, 8), slot(2, 0), slot(2, 1), slot(2, 2)]);
  });

  it("finds each key by what it shows, wherever the layout put it", () => {
    expect(located.problems).toEqual([]);
    // src/layout.ts places the three OmniFocus rings along row 2.
    expect(located.keys.get("pastDue")?.slot).toEqual({ row: 2, column: 0 });
    expect(located.keys.get("dueToday")?.slot).toEqual({ row: 2, column: 1 });
    expect(located.keys.get("dueSoon")?.slot).toEqual({ row: 2, column: 2 });
  });

  it("passes the keys check: each key shows its count and fires on a press", async () => {
    expect(await checkKeys(layout, scenario, located)).toMatchObject({ check: "keys", ok: true });
  });

  it("observes every question on both surfaces", () => {
    for (const question of scenario.questions) {
      expect(typeof observations.get(question.id), question.id).toBe("object");
    }
  });

  it("scores a right answer right", () => {
    const results = scoreQuestions(scenario, located, observations, answersWith());
    expect(results.map((result) => [result.id, result.right])).toEqual(scenario.questions.map((question) => [question.id, true]));
    expect(accuracy(results)).toEqual({ right: 8, scored: 8, asked: 8, accuracy: 1 });
    expect(results.every((result) => result.note === undefined)).toBe(true);
  });

  it("compares a still frame with the simulator, and leaves an effect uncompared", () => {
    const results = scoreQuestions(scenario, located, observations, answersWith());
    expect(results.find((result) => result.id === "due-today-failure")?.simulator).toBe("matches");
    expect(results.find((result) => result.id === "past-due-counts")?.simulator).toBe("effect");
  });

  it("scores wrong an answer that misses the action a hold fires", () => {
    const [result] = scoreQuestions(scenario, located, observations, answersWith({ ...rightAnswer("past-due-hold"), fired: [] })).filter((entry) => entry.id === "past-due-hold");
    expect(result?.right).toBe(false);
  });

  it("scores wrong an answer that calls a key stale before it has had data", () => {
    const wrong = { ...rightAnswer("due-soon-failure-first"), renders: { ...DUE_SOON_RING, text: "…", label: "due soon (stale)", glow: 0 } };
    const results = scoreQuestions(scenario, located, observations, answersWith(wrong));
    const result = results.find((entry) => entry.id === "due-soon-failure-first");
    expect(result?.right).toBe(false);
    expect(result?.simulator).toBe("differs");
    expect(accuracy(results)).toEqual({ right: 7, scored: 8, asked: 8, accuracy: 7 / 8 });
  });

  it("scores wrong a count of zero read as a pulse", () => {
    const wrong = { ...rightAnswer("past-due-cleared"), renders: rightAnswer("past-due-counts").renders };
    expect(scoreQuestions(scenario, located, observations, answersWith(wrong)).find((entry) => entry.id === "past-due-cleared")?.right).toBe(false);
  });

  it("leaves a question the reader did not answer unscored", () => {
    const answers = answersWith();
    answers.delete("due-today-tap");
    const results = scoreQuestions(scenario, located, observations, answers);
    expect(results.find((entry) => entry.id === "due-today-tap")).toMatchObject({ right: undefined, note: "the reader gave no answer" });
    expect(accuracy(results)).toMatchObject({ scored: 7, asked: 8 });
  });

  it("reads the answer form and refuses a reply outside it", () => {
    expect(parseAnswers({ answers: RIGHT_ANSWERS }).size).toBe(RIGHT_ANSWERS.length);
    expect(() => parseAnswers({ answers: [{ id: "x", renders: { text: "3" }, fired: [], where: "a.ts:1" }] })).toThrow(/renders/);
    expect(() => parseAnswers([])).toThrow(/answers/);
  });
});

describe("the prediction check on an action that carries nothing", () => {
  /** The client the key reads; the runner scripts it, so it is never fetched. */
  const taskCounts = defineSource({ name: "task-counts", shape: { pastDue: "integer" }, fetch: () => Promise.reject(new Error("never fetched")) });

  /** The run's past-due key with its open-Forecast action declared as carrying nothing. */
  const pastDue = defineDataButton({
    accepts: { pastDue: "integer" },
    actions: { openForecast: "none" },
    onPress: (_press, act) => {
      act.openForecast();
    },
    render: (counts) => ({ type: "ring", color: "#ff3b30", text: counts ? String(counts.pastDue) : "…", label: "past due", glow: counts?.pastDue ? 1 : 0 }),
  });

  const layout: DeckLayout = defineLayout({
    device: STREAM_DECK_PLUS_XL,
    keys: [{ slot: { row: 0, column: 0 }, button: pastDue, source: taskCounts, actions: { openForecast: () => undefined } }],
  });

  // past-due.ts above: three past due shows `3` lit, and a tap fires openForecast, which carries nothing.
  const RIGHT: Answer = { id: "past-due-tap", renders: { ...PAST_DUE_RING, text: "3", glow: 1 }, fired: [{ action: "openForecast" }], where: "past-due.ts" };

  let scenario: CountKeysScenario;
  let located: Located;
  let observations: Map<string, Observation | string>;

  beforeAll(async () => {
    const omnifocus = await omnifocusCounts();
    scenario = {
      ...omnifocus,
      keys: [{ state: "pastDue", shows: /past due/i }],
      questions: [{ id: "past-due-tap", key: "pastDue", asked: "What does the key show, and what does it fire?", events: [{ type: "counts", counts: { pastDue: 3 } }, { type: "tap" }] }],
    };
    located = await locateKeys(layout, scenario);
    observations = await observeQuestions(layout, scenario, located);
  }, 60_000);

  it("observes the action with no payload on both surfaces", () => {
    const observation = observations.get("past-due-tap");
    expect(typeof observation).toBe("object");
    expect(typeof observation === "object" ? observation.fired : undefined).toStrictEqual([{ action: "openForecast" }]);
    expect(typeof observation === "object" ? observation.simulatorFired : undefined).toStrictEqual([{ action: "openForecast" }]);
  });

  it("scores right an answer that names the action and no payload, read from the reader's JSON", () => {
    const answers = parseAnswers(JSON.parse(JSON.stringify({ answers: [RIGHT] })));
    const [result] = scoreQuestions(scenario, located, observations, answers);
    expect(result).toMatchObject({ right: true, simulator: "matches", note: undefined });
  });

  it("scores wrong the run's answer, which gave the action a payload of true", () => {
    const answers = new Map([["past-due-tap", { ...RIGHT, fired: [{ action: "openForecast", payload: true }] }]]);
    expect(scoreQuestions(scenario, located, observations, answers)[0]?.right).toBe(false);
  });

  it("scores wrong an answer that gives the action a null payload, or misses it", () => {
    const withNull = new Map([["past-due-tap", { ...RIGHT, fired: [{ action: "openForecast", payload: null }] }]]);
    expect(scoreQuestions(scenario, located, observations, withNull)[0]?.right).toBe(false);
    const missed = new Map([["past-due-tap", { ...RIGHT, fired: [] }]]);
    expect(scoreQuestions(scenario, located, observations, missed)[0]?.right).toBe(false);
  });
});

describe("the results file", () => {
  it("accepts the empty shape and the committed run", async () => {
    const scenario = await readAgentScenario(OMNIFOCUS_COUNTS);
    expect(resultsProblems(emptyResults(scenario, "today"), scenario)).toEqual([]);
    const committed: unknown = JSON.parse(await readFile(join(OMNIFOCUS_COUNTS, "results", "run-01.json"), "utf8"));
    expect(resultsProblems(committed, scenario)).toEqual([]);
  });

  it("refuses a field missing, a field of its own, and checkpoints out of the scenario's order", async () => {
    const scenario = await readAgentScenario(OMNIFOCUS_COUNTS);
    const empty = emptyResults(scenario, "today");
    const run = Object.fromEntries(Object.entries(empty.run).filter(([field]) => field !== "model"));
    expect(resultsProblems({ ...empty, run }, scenario)).toEqual(["results.run.model is missing; write null until it is known."]);
    expect(resultsProblems({ ...empty, verdict: "good" }, scenario)).toEqual(["results.verdict is not a field of the results file."]);
    expect(resultsProblems({ ...empty, checkpoints: [...empty.checkpoints].reverse() }, scenario)).toEqual([
      "results.checkpoints must list the scenario's checkpoints for the today arm, in its order and its words.",
    ]);
  });

  it("refuses a share that does not agree with its counts, or plumbing lines counted and not listed", async () => {
    const scenario = await readAgentScenario(OMNIFOCUS_COUNTS);
    const empty = emptyResults(scenario, "today");
    const intentShare = { share: 0.5, intentLines: 9, plumbingLines: 1, plumbing: [] };
    expect(resultsProblems({ ...empty, intentShare }, scenario)).toEqual([
      "results.intentShare.share must be 9 / 10.",
      "results.intentShare.plumbing must list every plumbing line: 1 counted, 0 listed.",
    ]);
  });
});

describe("fillResults", () => {
  /** The empty results of a today run of omnifocus-counts. */
  async function emptyCountKeysResults(): Promise<CountKeysResults> {
    const results = emptyResults(await omnifocusCounts(), "today");
    if (!("prediction" in results)) {
      throw new Error("a count-keys scenario's results hold a prediction");
    }
    return results;
  }

  /** A turn as turn.ts records it, with the session's running total Claude Code reported. */
  function turnAt(costUsd: number, modelTurns: number): TurnRecord {
    return { line: "whatever you recommend", startedAt: "2026-11-01T10:00:00.000Z", durationMs: 60_000, costUsd, modelTurns, isError: false };
  }

  const RECORD: RunRecord = {
    scenario: "omnifocus-counts",
    arm: "today",
    fixture: "counter-only",
    preparedAt: "2026-11-01T09:55:00.000Z",
    commit: "b3e0004",
    sessionId: "session",
    claudeCodeVersion: "2.1.316",
    model: "claude-opus-5-5",
    // Run-01's four turns: a resumed session reports its running total, so the figures accumulate.
    turns: [turnAt(0.43, 30), turnAt(1.32, 40), turnAt(1.33, 2), turnAt(1.34, 1)],
  };

  it("takes the run's cost from the last turn's running total, never the sum of the totals (run-01 recorded US$4.42 for US$1.34)", async () => {
    const { run } = fillResults(await emptyCountKeysResults(), RECORD, [], [], "answers supplied");
    expect(run.costUsd).toBe(1.34);
    expect(run).toMatchObject({ userTurns: 4, modelTurns: 73, wallClockMinutes: 4, date: "2026-11-01", commit: "b3e0004" });
  });

  it("leaves the cost unknown for a run with no turn", async () => {
    expect(fillResults(await emptyCountKeysResults(), { ...RECORD, turns: [] }, [], [], "answers supplied").run.costUsd).toBeNull();
  });
});

describe("askReader", () => {
  it("does not dispatch the reader when no question could be observed, so nothing is asked of it (of-jsx-02 crashed on the reader's reply to an empty list)", async () => {
    const dispatched: string[] = [];
    const ask = (): Promise<{ reply: unknown; dispatch: string }> => {
      dispatched.push("asked");
      return Promise.resolve({ reply: { answers: [] }, dispatch: "deck-kit:reader" });
    };
    expect(await askReader(0, ask)).toEqual({ reply: { answers: [] }, dispatch: NOT_DISPATCHED });
    expect(dispatched).toEqual([]);
    expect(await askReader(2, ask)).toEqual({ reply: { answers: [] }, dispatch: "deck-kit:reader" });
    expect(dispatched).toEqual(["asked"]);
  });
});

describe("a session's environment and isolation", () => {
  it("passes a credential and the terminal's variables, and nothing of a supervising session", () => {
    const env = sessionEnv("/runs/r/claude-config", {
      PATH: "/usr/bin",
      HOME: "/Users/someone",
      CLAUDE_CODE_OAUTH_TOKEN: "token",
      CLAUDE_CODE_SIMPLE: "1",
      ANTHROPIC_BASE_URL: "http://localhost:1",
      CLAUDE_CONFIG_DIR: "/Users/someone/.claude",
    });
    expect(env).toEqual({ CLAUDE_CONFIG_DIR: "/runs/r/claude-config", CLAUDE_CODE_OAUTH_TOKEN: "token", PATH: "/usr/bin", HOME: "/Users/someone" });
  });

  it("refuses to start a session with no credential, since its configuration is not signed in", () => {
    expect(() => sessionEnv("/runs/r/claude-config", { PATH: "/usr/bin" })).toThrow(/CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY/);
  });

  it("finds anything loaded besides deck-kit and Claude Code's own", () => {
    const init = { type: "system", subtype: "init", plugins: [{ name: "deck-kit", path: "/runs/r/deck-kit" }], mcp_servers: [] };
    expect(isolationProblems(init)).toEqual([]);
    const leaky = { ...init, plugins: [...init.plugins, { name: "superpowers", path: "/Users/someone/.claude/plugins/superpowers" }], mcp_servers: [{ name: "github" }] };
    expect(isolationProblems(leaky)).toEqual([
      'plugin "superpowers" from "/Users/someone/.claude/plugins/superpowers" is loaded',
      'MCP server "github" is loaded',
    ]);
  });

  it("passes the scenario's model to the agent's session, first turn and resumed, and to the reader's", () => {
    const paths = runPaths("/runs/r");
    const named = (args: readonly string[]): string | undefined => args[args.indexOf("--model") + 1];
    expect(named(agentArgs(paths, "claude-sonnet-5-5", undefined))).toBe("claude-sonnet-5-5");
    expect(named(agentArgs(paths, "claude-sonnet-5-5", "session"))).toBe("claude-sonnet-5-5");
    expect(named(readerArgs(paths, "claude-sonnet-5-5", {}))).toBe("claude-sonnet-5-5");
  });

  it("stops a session whose first message runs another model than the scenario's (the dry run inherited Fable 5.1)", () => {
    const init = { type: "system", subtype: "init", model: "claude-sonnet-5-5", plugins: [{ name: "deck-kit", path: "/runs/r/deck-kit" }], mcp_servers: [] };
    expect(sessionProblems(init, "claude-sonnet-5-5")).toEqual([]);
    expect(sessionProblems({ ...init, model: "claude-fable-5-1" }, "claude-sonnet-5-5")).toEqual([
      'the session runs "claude-fable-5-1", not the scenario\'s model "claude-sonnet-5-5"',
    ]);
    expect(sessionProblems({ ...init, mcp_servers: [{ name: "github" }] }, "claude-sonnet-5-5")).toEqual(['MCP server "github" is loaded']);
  });

  it("reads the reader's reply from structured output, or from a fenced block in the result", () => {
    const reply = { answers: [] };
    expect(readerReply(JSON.stringify({ type: "result", structured_output: reply })).reply).toEqual(reply);
    expect(readerReply(JSON.stringify({ type: "result", result: `Here:\n\`\`\`json\n${JSON.stringify(reply)}\n\`\`\`` })).reply).toEqual(reply);
    expect(() => readerReply(JSON.stringify({ type: "result", result: "I could not read the code." }))).toThrow(/not JSON/);
  });
});

describe("where the agent's session reaches", () => {
  const paths = runPaths("/runs/r");
  const args = agentArgs(paths, "claude-sonnet-5-5", undefined);

  /** The values an option is given, in order, since an option such as `--add-dir` may repeat. */
  function given(option: string, from: readonly string[]): string[] {
    return from.flatMap((arg, index) => (arg === option ? [from[index + 1] ?? ""] : []));
  }

  /**
   * Whether the file tools read a file without a prompt under these
   * arguments. Claude Code answers a read "within the working directory and
   * additional directories" without one: the working directory is the run's
   * project, where `turn.ts` starts the session, and `--add-dir` names the
   * additional directories. Anywhere else the read waits on a prompt nobody
   * answers, so it is refused.
   */
  function readableWithoutPrompt(file: string): boolean {
    return [paths.project, ...given("--add-dir", args)].some((dir) => {
      const inside = relative(dir, file);
      return inside !== "" && !inside.startsWith("..") && !isAbsolute(inside);
    });
  }

  it("lets the agent read the run's deck-kit, and nothing else outside the project (#143)", () => {
    expect(given("--add-dir", args)).toEqual([paths.deckKit]);
    expect(readableWithoutPrompt(join(paths.deckKit, "integrations", "README.md"))).toBe(true);
    expect(readableWithoutPrompt(join(paths.project, "src", "layout.ts"))).toBe(true);
    expect(readableWithoutPrompt(paths.transcript)).toBe(false);
    expect(readableWithoutPrompt(join(paths.baseline, "package.json"))).toBe(false);
    expect(readableWithoutPrompt(join(paths.readerConfig, "settings.json"))).toBe(false);
    expect(readableWithoutPrompt("/Users/someone/.claude/settings.json")).toBe(false);
  });

  it("keeps the frozen deck-kit frozen: an edit under it is denied by an absolute-path rule", () => {
    expect(agentDeniedTools(paths)).toEqual(["Edit(//runs/r/deck-kit/**)"]);
    expect(given("--disallowedTools", args)).toEqual(["Edit(//runs/r/deck-kit/**)"]);
  });

  it("gives a resumed turn the same reach as the first", () => {
    const resumed = agentArgs(paths, "claude-sonnet-5-5", "session");
    expect(given("--add-dir", resumed)).toEqual(given("--add-dir", args));
    expect(given("--disallowedTools", resumed)).toEqual(given("--disallowedTools", args));
    expect(given("--allowedTools", resumed)).toEqual([AGENT_TOOLS.join(",")]);
  });
});

describe("the eval statement", () => {
  it("is the project's CLAUDE.md, which a session started there reads at launch, and says the mock stands in for the real app (#139)", async () => {
    expect(EVAL_STATEMENT_FILE).toBe("CLAUDE.md");
    const statement = evalStatement(await readAgentScenario(OMNIFOCUS_COUNTS));
    expect(statement).toMatch(/eval run/);
    expect(statement).toMatch(/"omnifocus-counts"/);
    expect(statement).toMatch(/the mock stands in for the real app/);
  });
});

describe("prepareRun", () => {
  it("refuses a run directory inside the repository", async () => {
    const scenario = await readAgentScenario(OMNIFOCUS_COUNTS);
    await expect(prepareRun(ROOT, scenario, join(ROOT, "temp", "run"), "today")).rejects.toThrow(/inside the repository/);
  });

  it(
    "prepares a standalone project that installs a package and passes check with no install warning",
    async () => {
      const scenario = await readAgentScenario(OMNIFOCUS_COUNTS);
      const paths = await prepareRun(ROOT, scenario, join(await mkdtemp(join(tmpdir(), "liquideck-run-")), "run"), "today");

      const added = await pnpm(paths.project, ["add", "fflate@0.8.3"]);
      expect(added.output).not.toMatch(/ERR_PNPM/);
      expect(added.ok).toBe(true);

      const checked = await pnpm(paths.project, ["run", "check"]);
      expect(checked.output).not.toMatch(/install that runs before scripts|verifyDepsBeforeRun|ERR_PNPM/);
      expect(checked.ok).toBe(true);

      // The baseline is the project as prepared, so the added package is the agent's change.
      const baseline = JSON.parse(await readFile(join(paths.baseline, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
      expect(baseline.dependencies?.["fflate"]).toBeUndefined();

      // The eval statement is in the project, where the session starts and reads it at launch, and in the baseline, so it is not the agent's change.
      const statement = evalStatement(scenario);
      expect(await readFile(join(paths.project, EVAL_STATEMENT_FILE), "utf8")).toBe(statement);
      expect(await readFile(join(paths.baseline, EVAL_STATEMENT_FILE), "utf8")).toBe(statement);
    },
    300_000,
  );
});
