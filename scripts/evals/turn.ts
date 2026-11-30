/**
 * Command-line entry point for one turn of the user's agent.
 *
 * Usage: `node scripts/evals/turn.ts <run-dir> "<what the user says>"`, or
 * `node scripts/evals/turn.ts <run-dir> --sentence <n>` to send the
 * scenario's `n`th sentence (from 1) word for word, which is how a sentence
 * kept in a file, such as the whole-deck ask, is sent.
 *
 * Sends the line to the agent's session in the run's project (starting the
 * session on the first turn, resuming it after), appends every message to
 * the run's `transcript.jsonl`, records the session's cost so far and the
 * turn's duration in `run.json`, and prints the agent's reply for the
 * supervisor to answer as the persona. The session runs under the run's own configuration
 * directory, on the model the scenario names, so the shell must hold a
 * credential (see `claude.ts`). On the first message the session is checked
 * for anything loaded besides deck-kit and Claude Code's own, and for a model
 * other than the scenario's; if either is found, the turn is stopped before
 * the agent does any work. Its shell commands run in Claude Code's sandbox
 * (see `session-sandbox.ts`); a session whose sandbox cannot start exits
 * before the turn. A successful reply requires a clean child exit, and a
 * reported failure remains the outcome even if later results update its
 * accounting. Stdout remains in the transcript for diagnosis. A turn starts
 * from the prepared project or the last recorded snapshot. The scoring
 * snapshot advances only with a recorded turn.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { isRecord } from "../fixtures/scenario.ts";
import { agentArgs, agentSessionEnv, runClaude, sessionProblems } from "./claude.ts";
import { readRunRecord, runPaths, writeRunRecord } from "./run-dir.ts";
import type { TurnRecord } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";
import { assertTurnSubject, beginScoring, freezeSubject } from "./subject-end.ts";
import { agentSettings, sandboxPlaces } from "./session-sandbox.ts";

/** The fields of a record that hold a value, so an unknown fact stays absent rather than `undefined`. */
function definedOnly(fields: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

const root = new URL("../../", import.meta.url).pathname;
const { values, positionals } = parseArgs({ allowPositionals: true, options: { sentence: { type: "string" } } });
const [dir, said] = positionals;
const paths = dir === undefined ? undefined : runPaths(dir);
const record = paths === undefined ? undefined : await readRunRecord(paths);
const scenario = record === undefined ? undefined : await readAgentScenario(join(root, "scenarios", record.scenario));
const line = values.sentence === undefined ? said : scenario?.sentences[Number(values.sentence) - 1];

if (paths === undefined || record === undefined || scenario === undefined || line === undefined || line === "" || (values.sentence !== undefined && said !== undefined)) {
  console.error('usage: node scripts/evals/turn.ts <run-dir> "<what the user says>" | --sentence <n, from 1>');
  process.exitCode = 2;
} else {
  const { model } = scenario;
  const startedAt = new Date();
  const facts: { sessionId?: string; version?: string; model?: string; problems: string[]; result?: Record<string, unknown>; failure?: Record<string, unknown> } = { problems: [] };
  const env = agentSessionEnv(paths);
  // The temporary root is under /tmp, which the system may have emptied since the run was prepared.
  await mkdir(paths.agentTmp, { recursive: true, mode: 0o700 });
  const settings = agentSettings(await sandboxPlaces(paths));
  const args = agentArgs(paths, model, record.sessionId, settings);
  try {
    await assertTurnSubject(paths, record);
  } catch (cause) {
    throw new Error("Refusing turn: the project must match its prepared or last recorded state. Prepare a new run directory with prepare.ts and replay the scenario.", { cause });
  }
  // Failed launch prerequisites leave earlier scoring valid. Once a prepared
  // turn reaches its launcher, its possible writes retire that old receipt.
  await beginScoring(paths);
  const output = await runClaude(args, {
    cwd: paths.project,
    env,
    input: line,
    onLine: (text) => {
      const message: unknown = text.trim() === "" ? undefined : JSON.parse(text);
      if (isRecord(message) && message["type"] === "system" && message["subtype"] === "init") {
        facts.sessionId = String(message["session_id"]);
        facts.version = String(message["claude_code_version"]);
        facts.model = String(message["model"]);
        facts.problems = sessionProblems(message, model);
        return facts.problems.length === 0;
      }
      if (isRecord(message) && message["type"] === "result") {
        // The latest result carries the final accounting. Only an explicit error can update the failure diagnostic.
        facts.result = message;
        if (message["is_error"] === true) {
          facts.failure = message;
        }
      }
      return true;
    },
  });
  const endedMs = Date.now();
  await appendFile(paths.transcript, output.stdout.endsWith("\n") || output.stdout === "" ? output.stdout : `${output.stdout}\n`);
  const refusal = facts.problems.length === 0 ? undefined : `stopped: the session is not the one the scenario measures:\n${facts.problems.map((problem) => `  ${problem}`).join("\n")}`;
  if (output.streamError !== undefined) {
    const { lineNumber, cause } = output.streamError;
    console.error(`the turn failed reading stdout line ${String(lineNumber)}: ${String(cause)}\n${output.stderr}`);
    process.exitCode = 1;
  } else if (output.inputError !== undefined) {
    // An incomplete prompt can still have a startup diagnostic on stdout.
    console.error([`the turn failed writing its prompt (exit ${String(output.code)}): ${output.inputError}`, refusal ?? output.stdout.trim(), output.stderr].filter(Boolean).join("\n"));
    process.exitCode = 1;
  } else if (refusal !== undefined) {
    console.error(refusal);
    process.exitCode = 1;
  } else if (facts.result === undefined || (output.code !== 0 && facts.failure === undefined)) {
    // A success frame before an unsuccessful close is provisional. An explicit failure still accounts for the turn.
    console.error(`the turn ended without a result (exit ${String(output.code)}):\n${output.stderr}`);
    process.exitCode = 1;
  } else {
    const { failure, result } = facts;
    const turn: TurnRecord = {
      line,
      startedAt: startedAt.toISOString(),
      durationMs: endedMs - startedAt.getTime(),
      costUsd: typeof result["total_cost_usd"] === "number" ? result["total_cost_usd"] : 0,
      modelTurns: typeof result["num_turns"] === "number" ? result["num_turns"] : 0,
      isError: failure !== undefined,
    };
    // Grading can use a new snapshot only with the outcome and accounting of the same closed attempt.
    const subjectEnd = await freezeSubject(paths, new Date(endedMs).toISOString());
    await writeRunRecord(paths, {
      ...record,
      ...definedOnly({ sessionId: record.sessionId ?? facts.sessionId, claudeCodeVersion: record.claudeCodeVersion ?? facts.version, model: record.model ?? facts.model }),
      turns: [...record.turns, turn],
      subjectEnd,
    });
    const reported = failure ?? result;
    const reply = typeof reported["result"] === "string" ? reported["result"] : JSON.stringify(reported);
    if (turn.isError) {
      console.error(`the turn reported a failure (exit ${String(output.code)}):\n${reply}\n${output.stderr}`);
      process.exitCode = 1;
    } else {
      console.log(reply);
    }
    const before = record.turns.at(-1)?.costUsd ?? 0;
    console.error(
      `turn ${String(record.turns.length + 1)}: ${String(turn.modelTurns)} model turns, ${(turn.durationMs / 60_000).toFixed(1)} min, US$${(turn.costUsd - before).toFixed(2)} (US$${turn.costUsd.toFixed(2)} so far)`,
    );
  }
}
