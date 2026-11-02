/**
 * The agent-driven scenario format: what an eval run hands the user's agent,
 * and what the runner needs to judge the project it leaves behind.
 *
 * An agent-driven scenario lives in `scenarios/<name>/` beside the recorded
 * ones, and its `scenario.json` says `"driver": "agent"`. It has no
 * `change/`: the agent makes the change. It holds the user's sentences and
 * the persona the supervisor answers as, the paths the agent may touch, the
 * counts the mocked app reports, the keys the deck must end up with, the
 * prediction questions and the arc checkpoints.
 *
 * The agent chooses the slots, so a key is named by what it shows, never by
 * where it sits: `shows` is a pattern the key's frame must carry (a label,
 * case ignored), and the runner finds the one key that carries it. The
 * counts are in the app's terms, by state; the runner translates them into
 * whatever shape the agent gave its source. A question is a key and events
 * with no expected answer: the truth comes from delivering the events, never
 * from text written here.
 */

import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

import { isCleanRelativePath, isRecord, isStringList, SCENARIO_FILE } from "../fixtures/scenario.ts";

/**
 * The app reports new counts, in the scenario's terms: one number per state.
 * The runner delivers it as a data event in the agent's source's own shape.
 */
export interface CountsEvent {
  readonly type: "counts";
  readonly counts: Readonly<Record<string, number>>;
}

/** The app's next refresh fails; delivered as the source's failure event. */
export interface FailureEvent {
  readonly type: "failure";
  readonly message: string;
}

/** A short press of the key, or a long one. */
export interface PressEvent {
  readonly type: "tap" | "hold";
}

/** One thing that happens to a key in a question, in the scenario's terms. */
export type ScenarioEvent = CountsEvent | FailureEvent | PressEvent;

/** A key the finished deck must have, named by the state it counts and found by what it shows. */
export interface WantedKey {
  /** The state the key counts, as `counts` names it: `pastDue`. */
  readonly state: string;
  /** What the key's frame must carry to be this key, case ignored. */
  readonly shows: RegExp;
}

/** A prediction question: a key, the events delivered to it from a fresh mount, and the words the reader is given. */
export interface Question {
  /** A name for the question, unique in the scenario. */
  readonly id: string;
  /** The state of the key the question is about. */
  readonly key: string;
  /** The question as a person would ask it. */
  readonly asked: string;
  /** What happens to the key, in order, after it is mounted. */
  readonly events: readonly ScenarioEvent[];
}

/** One agent-driven scenario, as read from its `scenario.json`. */
export interface AgentScenario {
  /** The scenario's name: its directory name under `scenarios/`. */
  readonly name: string;
  /** The absolute path of the scenario's directory. */
  readonly dir: string;
  /** The fixture the run starts from: a directory under `fixtures/`. */
  readonly fixture: string;
  /** One line saying what the agent is asked to build. */
  readonly description: string;
  /** What the user says, in order, each verbatim. */
  readonly sentences: readonly string[];
  /** Who the supervisor answers as, and how that person answers. */
  readonly persona: string;
  /**
   * The model every session of a run uses, the agent's and the reader's, as
   * a model id. Runs compare only on one model, so the scenario names it
   * rather than a session inheriting whatever its configuration defaults to.
   */
  readonly model: string;
  /** Where the agent may touch the project; the same rules as a recorded scenario's. */
  readonly allowedPaths: readonly string[];
  /** The counts the mocked app reports, by state, for the check that each key shows its count. */
  readonly counts: Readonly<Record<string, number>>;
  /** The keys the finished deck must have. */
  readonly keys: readonly WantedKey[];
  /** The prediction questions, in the order they are asked. */
  readonly questions: readonly Question[];
  /** The arc checkpoints, ticked by hand from the transcript into the results file. */
  readonly checkpoints: readonly string[];
}

/** Whether a value is a count: a non-negative integer. */
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** Whether a value is a record of a count for exactly the given states. */
function isCountsFor(value: unknown, states: readonly string[]): value is Record<string, number> {
  return isRecord(value) && Object.keys(value).length === states.length && states.every((state) => isCount(value[state]));
}

/**
 * Check one event of a question and name what is wrong with it.
 *
 * @returns The event, or a message naming the problem.
 */
function parseEvent(value: unknown, where: string, states: readonly string[]): ScenarioEvent | string {
  if (!isRecord(value)) {
    return `${where} must be an object.`;
  }
  switch (value["type"]) {
    case "tap":
    case "hold":
      return { type: value["type"] };
    case "failure":
      return typeof value["message"] === "string" && value["message"] !== ""
        ? { type: "failure", message: value["message"] }
        : `${where} is a failure, so "message" must say why there was no data.`;
    case "counts":
      return isCountsFor(value["counts"], states)
        ? { type: "counts", counts: value["counts"] }
        : `${where} is a counts event, so "counts" must give a count for each of ${states.join(", ")}.`;
    default:
      return `${where} must be a tap, a hold, a failure or a counts event.`;
  }
}

/**
 * Read and validate the agent-driven scenario in a directory.
 *
 * @param dir - The scenario's directory, holding `scenario.json`.
 * @returns The scenario.
 * @throws Error naming the file and the first problem found when the
 * scenario is malformed.
 */
export async function readAgentScenario(dir: string): Promise<AgentScenario> {
  const file = join(dir, SCENARIO_FILE);
  const fail = (problem: string): never => {
    throw new Error(`${file}: ${problem}`);
  };
  const raw: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!isRecord(raw) || raw["driver"] !== "agent") {
    return fail('must hold a JSON object with "driver": "agent".');
  }
  const { fixture, description, sentences, persona, model, allowedPaths, counts, keys, questions, checkpoints } = raw;
  if (typeof fixture !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(fixture)) {
    return fail('"fixture" must name a directory under fixtures/.');
  }
  if (typeof description !== "string" || description === "") {
    return fail('"description" must be one line saying what the agent is asked to build.');
  }
  if (!isStringList(sentences) || sentences.length === 0) {
    return fail('"sentences" must list what the user says, in order.');
  }
  if (typeof persona !== "string" || persona === "") {
    return fail('"persona" must say who the supervisor answers as.');
  }
  if (typeof model !== "string" || !/^\S+$/.test(model)) {
    return fail('"model" must name the model every session of a run uses, as a model id such as "claude-sonnet-5-5".');
  }
  if (!isStringList(allowedPaths) || allowedPaths.length === 0 || !allowedPaths.every(isCleanRelativePath)) {
    return fail('"allowedPaths" must list at least one relative path with / separators and no . or .. segments.');
  }
  if (!Array.isArray(keys) || keys.length === 0) {
    return fail('"keys" must list at least one key the deck must have.');
  }
  const wanted: WantedKey[] = [];
  for (const [index, entry] of keys.entries()) {
    const where = `keys[${String(index)}]`;
    if (!isRecord(entry) || typeof entry["state"] !== "string" || entry["state"] === "" || typeof entry["shows"] !== "string" || entry["shows"] === "") {
      return fail(`${where} must name a "state" and the pattern "shows" its frame carries.`);
    }
    if (wanted.some((key) => key.state === entry["state"])) {
      return fail(`${where} repeats the state ${JSON.stringify(entry["state"])}.`);
    }
    wanted.push({ state: entry["state"], shows: new RegExp(entry["shows"], "i") });
  }
  const states = wanted.map((key) => key.state);
  if (!isCountsFor(counts, states)) {
    return fail(`"counts" must give a count for each key's state: ${states.join(", ")}.`);
  }
  if (!Array.isArray(questions) || questions.length === 0) {
    return fail('"questions" must list at least one prediction question.');
  }
  const asked: Question[] = [];
  for (const [index, entry] of questions.entries()) {
    const where = `questions[${String(index)}]`;
    if (!isRecord(entry) || typeof entry["id"] !== "string" || entry["id"] === "" || typeof entry["asked"] !== "string" || entry["asked"] === "") {
      return fail(`${where} must have an "id" and the question "asked".`);
    }
    const { id, key } = entry;
    if (asked.some((question) => question.id === id)) {
      return fail(`${where} repeats the id ${JSON.stringify(id)}.`);
    }
    if (typeof key !== "string" || !states.includes(key)) {
      return fail(`${where}.key must be the state of one of the keys: ${states.join(", ")}.`);
    }
    if (!Array.isArray(entry["events"])) {
      return fail(`${where}.events must list what happens to the key, possibly nothing.`);
    }
    const events: ScenarioEvent[] = [];
    for (const [i, event] of entry["events"].entries()) {
      const parsed = parseEvent(event, `${where}.events[${String(i)}]`, states);
      if (typeof parsed === "string") {
        return fail(parsed);
      }
      events.push(parsed);
    }
    asked.push({ id, key, asked: entry["asked"], events });
  }
  if (!isStringList(checkpoints) || checkpoints.length === 0) {
    return fail('"checkpoints" must list the arc checkpoints a run is ticked against.');
  }
  return { name: basename(dir), dir, fixture, description, sentences, persona, model, allowedPaths, counts, keys: wanted, questions: asked, checkpoints };
}
