/**
 * The scenario format: a fixture, a recorded change, and what to check.
 *
 * A scenario lives in `scenarios/<name>/`. Its `scenario.json` names the
 * fixture it starts from, the paths a change may touch, and the render
 * descriptions the deck's keys must emit once the change is applied. Its
 * `change/` directory mirrors the project and holds the after-state of every
 * file the change adds or rewrites; `remove` lists the files it deletes.
 *
 * Everything here is plain data so the same file can later judge a change an
 * agent produced instead of a recorded one: the expectations describe the
 * outcome, not how the change was made.
 */

import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import type { KeySlot } from "@liquideck/core";

/**
 * A render description as a scenario writes it: plain JSON.
 *
 * A frame (text, icon) is written as core emits it. An effect is written
 * with the effect's name in place of the effect reference, since `name` plus
 * `params` is the identity of an effect description.
 */
export type SerializedDescription =
  | { readonly type: "effect"; readonly effect: string; readonly params: unknown }
  | { readonly type: string; readonly [field: string]: unknown };

/**
 * An input event as a scenario writes it: a tap, or a source's event recorded
 * in place of the source.
 *
 * A `data` event carries the `data` the source would have delivered, in the
 * source's own shape; a `failure` event carries the `message`. The runner
 * passes events through to the button untouched, so a scenario's data event
 * reaches the button exactly as a live source's would and the scenario
 * installs no integration. Beyond those two, the format need not know the
 * event vocabulary; a `type` core does not know is simply an event the
 * button ignores or mishandles, which the descriptions then show.
 */
export interface SerializedEvent {
  readonly type: string;
  readonly [field: string]: unknown;
}

/**
 * What one key of the finished deck must do.
 */
export interface ExpectedKey {
  /** The key the button must be placed on. */
  readonly slot: KeySlot;
  /** The inputs delivered to the button, in order, after it is mounted. */
  readonly events: readonly SerializedEvent[];
  /**
   * The descriptions the button must emit: the first at mount, then one
   * after each event, so there is always one more description than events.
   */
  readonly descriptions: readonly SerializedDescription[];
}

/**
 * One scenario, as read from `scenario.json`.
 */
export interface Scenario {
  /** The scenario's name: its directory name under `scenarios/`. */
  readonly name: string;
  /** The absolute path of the scenario's directory. */
  readonly dir: string;
  /** The name of the fixture the scenario starts from: a directory under `fixtures/`. */
  readonly fixture: string;
  /** One line saying what the change does, for people and reports. */
  readonly description: string;
  /**
   * Where the change may touch the project, relative to its root.
   *
   * An entry ending in `/` allows everything under that directory; any other
   * entry allows exactly that file. Matching is on path segments, so `src/`
   * allows `src/toggle.ts` but not `src-old/toggle.ts`. Never empty: a
   * scenario that allows nothing cannot have a change, and one meaning to
   * allow everything must say so with `/`-free prefixes of its own.
   */
  readonly allowedPaths: readonly string[];
  /** Files the change deletes, relative to the project root; applied after the overlay. */
  readonly remove: readonly string[];
  /** Every key the finished deck must have, and nothing else. */
  readonly keys: readonly ExpectedKey[];
}

/** The file inside a scenario directory that holds the scenario. */
export const SCENARIO_FILE = "scenario.json";

/** The directory inside a scenario directory that holds the change overlay. */
export const CHANGE_DIR = "change";

/** Whether a value is a plain object, as JSON produces: no array, no class instance, no symbol keys. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) && Object.getOwnPropertySymbols(value).length === 0;
}

/** Whether a value is an array whose every element is a non-empty string. */
export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string" && entry !== "");
}

/**
 * Whether a relative path is well formed for the scenario format: relative,
 * with `/` separators and no `.` or `..` segments.
 */
export function isCleanRelativePath(path: string): boolean {
  if (path === "" || path.startsWith("/") || path.includes("\\")) {
    return false;
  }
  return path.split("/").every((segment, index, segments) => {
    const last = index === segments.length - 1;
    return segment !== "." && segment !== ".." && (segment !== "" || last);
  });
}

/** Whether a value has the shape of a key slot. */
function isKeySlot(value: unknown): value is KeySlot {
  return (
    isRecord(value) &&
    typeof value["row"] === "number" &&
    Number.isInteger(value["row"]) &&
    value["row"] >= 0 &&
    typeof value["column"] === "number" &&
    Number.isInteger(value["column"]) &&
    value["column"] >= 0
  );
}

/** Whether a value has the shape of a serialized event or description: a record with a string `type`. */
function isTyped(value: unknown): value is SerializedEvent {
  return isRecord(value) && typeof value["type"] === "string";
}

/**
 * Check one entry of `keys` and name what is wrong with it.
 *
 * @returns The expected key, or a message naming the problem.
 */
function parseExpectedKey(value: unknown, index: number): ExpectedKey | string {
  const where = `keys[${String(index)}]`;
  if (!isRecord(value)) {
    return `${where} must be an object.`;
  }
  const { slot, events, descriptions } = value;
  if (!isKeySlot(slot)) {
    return `${where}.slot must be { row, column } with non-negative integers.`;
  }
  if (!Array.isArray(events) || !events.every(isTyped)) {
    return `${where}.events must be a list of events, each with a string type.`;
  }
  for (const [i, event] of events.entries()) {
    if (event.type === "data" && !("data" in event)) {
      return `${where}.events[${String(i)}] is a data event, so "data" must carry what the source would have delivered.`;
    }
    if (event.type === "failure" && typeof event["message"] !== "string") {
      return `${where}.events[${String(i)}] is a failure event, so "message" must say why there was no data.`;
    }
  }
  if (!Array.isArray(descriptions) || !descriptions.every(isTyped)) {
    return `${where}.descriptions must be a list of render descriptions, each with a string type.`;
  }
  if (descriptions.length !== events.length + 1) {
    return `${where} needs one description per event plus one for the mount: ${String(events.length)} event(s) but ${String(descriptions.length)} description(s).`;
  }
  for (const [i, description] of descriptions.entries()) {
    if (description.type === "effect" && typeof description["effect"] !== "string") {
      return `${where}.descriptions[${String(i)}] is an effect, so "effect" must be the effect's name.`;
    }
  }
  return { slot: { row: slot.row, column: slot.column }, events, descriptions };
}

/**
 * Read and validate the scenario in a directory.
 *
 * @param dir - The scenario's directory, holding `scenario.json` and `change/`.
 * @returns The scenario.
 * @throws Error naming the file and the first problem found when the
 * scenario is malformed.
 */
export async function readScenario(dir: string): Promise<Scenario> {
  const file = join(dir, SCENARIO_FILE);
  const fail = (problem: string): never => {
    throw new Error(`${file}: ${problem}`);
  };
  const raw: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!isRecord(raw)) {
    return fail("must hold a JSON object.");
  }
  if (raw["driver"] === "agent") {
    return fail('is an agent-driven scenario ("driver": "agent"); scripts/evals/ reads it, not the recorded runner.');
  }
  const { fixture, description, allowedPaths, remove, keys } = raw;
  if (typeof fixture !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(fixture)) {
    return fail('"fixture" must name a directory under fixtures/.');
  }
  if (typeof description !== "string" || description === "") {
    return fail('"description" must be one line saying what the change does.');
  }
  if (!isStringList(allowedPaths) || allowedPaths.length === 0) {
    return fail('"allowedPaths" must list at least one path; a scenario that allows nothing cannot have a change.');
  }
  for (const path of allowedPaths) {
    if (!isCleanRelativePath(path)) {
      return fail(`"allowedPaths" entry ${JSON.stringify(path)} must be a relative path with / separators and no . or .. segments.`);
    }
  }
  if (remove !== undefined && !isStringList(remove)) {
    return fail('"remove", when present, must list paths relative to the project root.');
  }
  for (const path of remove ?? []) {
    if (!isCleanRelativePath(path) || path.endsWith("/")) {
      return fail(`"remove" entry ${JSON.stringify(path)} must be a relative file path with / separators and no . or .. segments.`);
    }
  }
  if (!Array.isArray(keys) || keys.length === 0) {
    return fail('"keys" must list at least one expected key.');
  }
  const expectedKeys: ExpectedKey[] = [];
  for (const [index, entry] of keys.entries()) {
    const parsed = parseExpectedKey(entry, index);
    if (typeof parsed === "string") {
      return fail(parsed);
    }
    if (expectedKeys.some((key) => key.slot.row === parsed.slot.row && key.slot.column === parsed.slot.column)) {
      return fail(`keys[${String(index)}] repeats slot ${slotName(parsed.slot)}.`);
    }
    expectedKeys.push(parsed);
  }
  const changeDir = join(dir, CHANGE_DIR);
  if (!(await stat(changeDir).then((s) => s.isDirectory(), () => false))) {
    return fail(`the scenario has no ${CHANGE_DIR}/ directory.`);
  }
  return {
    name: dir.split("/").at(-1) ?? dir,
    dir,
    fixture,
    description,
    allowedPaths,
    remove: remove ?? [],
    keys: expectedKeys,
  };
}

/**
 * Who makes a scenario's change. A `recorded` scenario carries its change in
 * `change/` and runs on every pull request; an `agent` scenario is an eval
 * of the legibility phase, whose change an agent makes in a run launched on
 * purpose, and which `scripts/evals/` reads. A `scenario.json` says
 * `"driver": "agent"` for the second and nothing for the first.
 */
export type ScenarioDriver = "recorded" | "agent";

/**
 * Every scenario directory under `scenarios/` made by the given driver, in
 * name order.
 *
 * @param scenariosDir - The `scenarios/` directory.
 * @param driver - Which scenarios: the recorded ones unless told otherwise,
 * so the command that runs on every pull request never meets an eval.
 * @returns Absolute paths of the directories that hold such a `scenario.json`.
 */
export async function listScenarioDirs(scenariosDir: string, driver: ScenarioDriver = "recorded"): Promise<string[]> {
  const entries = await readdir(scenariosDir, { withFileTypes: true });
  const dirs: string[] = [];
  for (const entry of entries.filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = join(scenariosDir, entry.name, SCENARIO_FILE);
    const raw: unknown = await readFile(file, "utf8").then((text) => JSON.parse(text) as unknown, () => undefined);
    if (raw !== undefined && (isRecord(raw) && raw["driver"] === "agent" ? "agent" : "recorded") === driver) {
      dirs.push(join(scenariosDir, entry.name));
    }
  }
  return dirs;
}

/**
 * Whether a change to a path is allowed by a scenario's `allowedPaths`.
 *
 * An entry ending in `/` matches every path under that directory, on a
 * segment boundary; any other entry matches exactly that path.
 *
 * @param path - A path relative to the project root, with `/` separators.
 * @param allowedPaths - The scenario's allowed paths.
 * @returns `true` when some entry allows the path.
 */
export function isAllowedPath(path: string, allowedPaths: readonly string[]): boolean {
  return allowedPaths.some((entry) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry));
}

/**
 * A slot as reports name it: `row,column`.
 *
 * @param slot - The slot.
 * @returns The name, e.g. `0,1`.
 */
export function slotName(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}
