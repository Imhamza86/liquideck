/**
 * The results file: one per run, committed beside its scenario under
 * `results/`, in a shape fixed now so that a headless harness with a
 * scripted user and a judge can fill the same file later without the
 * scenario changing.
 *
 * It records the four things the design records per run (intent share,
 * prediction accuracy, arc checkpoints, distance findings) with the run's
 * facts and the runner's checks. Two parts are mechanical and the runner
 * writes them (`checks`, `prediction`, and `run` from the run's record);
 * the other three are judged from the transcript and the diff and written by
 * hand. Every value starts as `null` (and every list empty, the checkpoints
 * apart) and is filled once known, so an empty file is a valid file, and
 * `pnpm run check` holds a filled one to the same shape.
 */

import { isRecord } from "../fixtures/scenario.ts";
import type { AgentScenario } from "./scenario.ts";

/** The run's facts. */
export interface RunFacts {
  /** The day the run was driven, `YYYY-MM-DD`. */
  readonly date: string | null;
  /** The Claude Code version the agent's session ran. */
  readonly claudeCodeVersion: string | null;
  /** The model the agent's session ran. */
  readonly model: string | null;
  /** How many times the user spoke. */
  readonly userTurns: number | null;
  /**
   * How many model turns the session took in all, as Claude Code reported
   * them. It counts only the top-level agent's turns; the turns of subagents
   * it dispatched are not included.
   */
  readonly modelTurns: number | null;
  /** The wall clock of every turn together, in minutes. */
  readonly wallClockMinutes: number | null;
  /** What the run cost, in US dollars: the session's total as Claude Code reported it after the last turn. */
  readonly costUsd: number | null;
  /** The commit the framework and deck-kit were taken from. */
  readonly commit: string | null;
}

/** One of the runner's checks on the finished project. */
export interface CheckVerdict {
  /** The check's name. */
  readonly check: string;
  /** Whether it passed. */
  readonly ok: boolean;
  /** What it found, starting with its name. */
  readonly message: string;
}

/** A line set aside as plumbing in the intent share, with where it is and why it is plumbing. */
export interface PlumbingLine {
  /** `file:line` in the project. */
  readonly location: string;
  /** The line as written. */
  readonly line: string;
  /** What it exists to satisfy: the framework, the types or the runtime. */
  readonly why: string;
}

/** The intent share, hand-scored from the diff the agent left. */
export interface IntentShare {
  /** Intent lines over scrutinized lines, 0 to 1. */
  readonly share: number | null;
  /** How many scrutinized lines name something from the agreed design. */
  readonly intentLines: number | null;
  /** How many scrutinized lines exist only for the framework, the types or the runtime. */
  readonly plumbingLines: number | null;
  /** Every plumbing line, by location. */
  readonly plumbing: readonly PlumbingLine[];
}

/** One prediction question, scored by the runner. */
export interface PredictionEntry {
  /** The question's id. */
  readonly id: string;
  /** The question as asked. */
  readonly asked: string;
  /** Where the key sits, `row,column`, or `null` when it was not found. */
  readonly slot: string | null;
  /** The events as the key received them. */
  readonly delivered: readonly unknown[];
  /** The reader's answer: `renders`, `fired`, `where`; `null` when it gave none. */
  readonly answer: unknown;
  /** What the deck did: `renders` and `fired` on the headless deck, `shown` on the simulator; `null` when it could not be observed. */
  readonly observed: unknown;
  /** Whether the answer equals the observation; `null` when either is missing. */
  readonly right: boolean | null;
  /** How the simulator's frame compares with the answer. */
  readonly simulator: "matches" | "differs" | "effect" | "not compared";
  /** What a reader of the results must know about this question. */
  readonly note: string | null;
}

/** The prediction check. */
export interface Prediction {
  /** Right answers over scored questions, 0 to 1. */
  readonly accuracy: number | null;
  /** How many answers were right. */
  readonly right: number | null;
  /** How many questions were both observed and answered. */
  readonly scored: number | null;
  /** How many questions were asked. */
  readonly asked: number | null;
  /** The reader's dispatch: its session, model and cost, or that the answers were supplied. */
  readonly dispatch: string | null;
  /** Every question. */
  readonly questions: readonly PredictionEntry[];
}

/** One arc checkpoint, ticked from the transcript. */
export interface Checkpoint {
  /** The checkpoint as the scenario words it. */
  readonly checkpoint: string;
  /** Pass or fail, or partial with the reason in `transcript`. */
  readonly result: "pass" | "fail" | "partial" | null;
  /** The transcript line that shows it. */
  readonly transcript: string | null;
}

/** One distance finding, put to Mike's test. */
export interface DistanceFinding {
  /** Where it is: `file:line`, or the transcript. */
  readonly location: string;
  /** What the agent had to articulate, worked around, or could not find. */
  readonly finding: string;
  /**
   * Would a deck built on LiquiDeck lose any power if the framework collapsed
   * this concern so the agent could not articulate it? `false` makes it a
   * framework ticket; `true` keeps it as a real degree of freedom.
   */
  readonly losesPower: boolean | null;
  /** Why, in a sentence. */
  readonly reason: string | null;
  /** The ticket filed for it, when it became one. */
  readonly ticket: string | null;
}

/** A run's results file. */
export interface Results {
  /** The scenario the run is of. */
  readonly scenario: string;
  /** The run's facts. */
  readonly run: RunFacts;
  /** The runner's checks on the finished project. */
  readonly checks: readonly CheckVerdict[];
  /** The intent share. */
  readonly intentShare: IntentShare;
  /** The prediction check. */
  readonly prediction: Prediction;
  /** Every arc checkpoint of the scenario, in its order. */
  readonly checkpoints: readonly Checkpoint[];
  /** The distance findings. */
  readonly distance: readonly DistanceFinding[];
}

/**
 * The results file of a run not yet driven: every value `null`, every list
 * empty, the scenario's checkpoints listed unticked.
 */
export function emptyResults(scenario: AgentScenario): Results {
  return {
    scenario: scenario.name,
    run: { date: null, claudeCodeVersion: null, model: null, userTurns: null, modelTurns: null, wallClockMinutes: null, costUsd: null, commit: null },
    checks: [],
    intentShare: { share: null, intentLines: null, plumbingLines: null, plumbing: [] },
    prediction: { accuracy: null, right: null, scored: null, asked: null, dispatch: null, questions: [] },
    checkpoints: scenario.checkpoints.map((checkpoint) => ({ checkpoint, result: null, transcript: null })),
    distance: [],
  };
}

/** The type a field may hold: a JSON type name, or `null` as well. */
type FieldKind = "string" | "number" | "boolean" | "array" | "object" | "any";

/** Whether a value is of a field kind, or `null`. */
function isKindOrNull(value: unknown, kind: FieldKind): boolean {
  if (value === null || kind === "any") {
    return true;
  }
  if (kind === "array") {
    return Array.isArray(value);
  }
  if (kind === "object") {
    return isRecord(value);
  }
  return typeof value === kind;
}

/**
 * Check that a record has exactly the given fields, each of its kind or
 * `null`, and say what is wrong.
 */
function fieldProblems(value: unknown, where: string, fields: Readonly<Record<string, FieldKind>>): string[] {
  if (!isRecord(value)) {
    return [`${where} must be an object.`];
  }
  const problems = Object.keys(value)
    .filter((key) => !(key in fields))
    .map((key) => `${where}.${key} is not a field of the results file.`);
  for (const [field, kind] of Object.entries(fields)) {
    if (!(field in value)) {
      problems.push(`${where}.${field} is missing; write null until it is known.`);
    } else if (!isKindOrNull(value[field], kind)) {
      problems.push(`${where}.${field} must be ${kind === "any" ? "a value" : `a ${kind}`} or null.`);
    }
  }
  return problems;
}

/** Check every entry of a list field with {@link fieldProblems}. */
function listProblems(value: unknown, where: string, fields: Readonly<Record<string, FieldKind>>): string[] {
  return Array.isArray(value) ? value.flatMap((entry, index) => fieldProblems(entry, `${where}[${String(index)}]`, fields)) : [`${where} must be a list.`];
}

/** Whether a filled ratio agrees with the counts it is made of. */
function ratioProblem(where: string, ratio: unknown, part: unknown, whole: unknown): string[] {
  if (typeof ratio !== "number" || typeof part !== "number" || typeof whole !== "number") {
    return [];
  }
  return whole > 0 && Math.abs(ratio - part / whole) < 0.0005 ? [] : [`${where} must be ${String(part)} / ${String(whole)}.`];
}

/**
 * Check a results file against its scenario.
 *
 * @param raw - The parsed file.
 * @param scenario - The scenario it is beside.
 * @returns One line per problem; none when the file has the shape, empty or
 * filled.
 */
export function resultsProblems(raw: unknown, scenario: AgentScenario): string[] {
  const top = fieldProblems(raw, "results", { scenario: "string", run: "object", checks: "array", intentShare: "object", prediction: "object", checkpoints: "array", distance: "array" });
  if (top.length > 0 || !isRecord(raw)) {
    return top;
  }
  const { run, checks, intentShare, prediction, checkpoints, distance } = raw;
  const problems: string[] = [];
  if (raw["scenario"] !== scenario.name) {
    problems.push(`results.scenario must be ${JSON.stringify(scenario.name)}.`);
  }
  problems.push(
    ...fieldProblems(run, "results.run", { date: "string", claudeCodeVersion: "string", model: "string", userTurns: "number", modelTurns: "number", wallClockMinutes: "number", costUsd: "number", commit: "string" }),
    ...listProblems(checks, "results.checks", { check: "string", ok: "boolean", message: "string" }),
    ...fieldProblems(intentShare, "results.intentShare", { share: "number", intentLines: "number", plumbingLines: "number", plumbing: "array" }),
    ...fieldProblems(prediction, "results.prediction", { accuracy: "number", right: "number", scored: "number", asked: "number", dispatch: "string", questions: "array" }),
    ...listProblems(checkpoints, "results.checkpoints", { checkpoint: "string", result: "string", transcript: "string" }),
    ...listProblems(distance, "results.distance", { location: "string", finding: "string", losesPower: "boolean", reason: "string", ticket: "string" }),
  );
  if (isRecord(intentShare)) {
    problems.push(...listProblems(intentShare["plumbing"], "results.intentShare.plumbing", { location: "string", line: "string", why: "string" }));
    const { intentLines, plumbingLines } = intentShare;
    if (typeof intentLines === "number" && typeof plumbingLines === "number") {
      problems.push(...ratioProblem("results.intentShare.share", intentShare["share"], intentLines, intentLines + plumbingLines));
    }
    const plumbing = intentShare["plumbing"];
    if (typeof intentShare["plumbingLines"] === "number" && Array.isArray(plumbing) && plumbing.length !== intentShare["plumbingLines"]) {
      problems.push(`results.intentShare.plumbing must list every plumbing line: ${String(intentShare["plumbingLines"])} counted, ${String(plumbing.length)} listed.`);
    }
  }
  if (isRecord(prediction)) {
    problems.push(
      ...listProblems(prediction["questions"], "results.prediction.questions", {
        id: "string",
        asked: "string",
        slot: "string",
        delivered: "array",
        answer: "object",
        observed: "object",
        right: "boolean",
        simulator: "string",
        note: "string",
      }),
    );
    problems.push(...ratioProblem("results.prediction.accuracy", prediction["accuracy"], prediction["right"], prediction["scored"]));
  }
  if (Array.isArray(checkpoints)) {
    const listed = checkpoints.map((entry) => (isRecord(entry) ? entry["checkpoint"] : undefined));
    if (listed.length !== scenario.checkpoints.length || listed.some((checkpoint, index) => checkpoint !== scenario.checkpoints[index])) {
      problems.push("results.checkpoints must list the scenario's checkpoints, in its order and its words.");
    }
    for (const [index, entry] of checkpoints.entries()) {
      const result = isRecord(entry) ? entry["result"] : null;
      if (result !== null && result !== "pass" && result !== "fail" && result !== "partial") {
        problems.push(`results.checkpoints[${String(index)}].result must be "pass", "fail", "partial" or null.`);
      }
    }
  }
  return problems;
}
