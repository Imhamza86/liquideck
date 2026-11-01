/**
 * The five checks a scenario runs on a changed work copy.
 *
 * Each check judges one thing and returns a {@link CheckResult} whose message
 * starts with the check's name, so a report says which check failed without
 * reading further. The checks are independent: every one runs even when an
 * earlier one failed, so a report (and later an eval) sees all five verdicts.
 *
 * - `diff-in-scope`: every path the change touched is allowed by the scenario.
 * - `layers`: every module under `src/` sits in its layer and no import
 *   crosses a layer rule, by the framework's own rules (`@liquideck/layers`).
 * - `descriptions`: the layout places exactly the expected keys, and each
 *   button emits the expected render descriptions for the given events.
 * - `profile`: the project's own pack command produces a profile that places
 *   the plugin's key action on exactly the expected slots.
 * - `tests`: the project type-checks and its tests pass.
 *
 * Deterministic by construction: descriptions are data compared field by
 * field (an effect by name plus params, never by reference); the profile is
 * compared by structure, since its UUIDs are fresh on every pack; the diff is
 * computed before any check writes build output; the layer check reads the
 * sources and nothing else.
 */

import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, promisify } from "node:util";

import type { ButtonDefinition, DeckLayout, KeyInput, RenderDescription } from "@liquideck/core";
import { findLayerViolations, formatLayerViolation } from "@liquideck/layers";
import { createHeadlessSurface } from "@liquideck/testing";
import { build } from "esbuild";
import { unzipSync } from "fflate";

import { isAllowedPath, slotName } from "./scenario.ts";
import type { ExpectedKey, SerializedDescription } from "./scenario.ts";
import type { ChangedPaths } from "./workdir.ts";

/** The names of the checks, in the order a report lists them. */
export const CHECK_NAMES = ["diff-in-scope", "layers", "descriptions", "profile", "tests"] as const;

/** One of the five checks. */
export type CheckName = (typeof CHECK_NAMES)[number];

/**
 * The verdict of one check.
 */
export interface CheckResult {
  /** Which check this is. */
  readonly check: CheckName;
  /** Whether the check passed. */
  readonly ok: boolean;
  /**
   * What happened, starting with the check's name: what passed, or what was
   * expected and what was found.
   */
  readonly message: string;
}

const run = promisify(execFile);

/**
 * Run a command inside the work copy and capture its output.
 *
 * The environment is passed through except for Vitest's own variables, so a
 * nested test run never mistakes itself for a worker of the outer one.
 *
 * @returns `ok` and the combined output.
 */
async function runInWorkdir(workdir: string, args: readonly string[]): Promise<{ ok: boolean; output: string }> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("VITEST")));
  try {
    const { stdout, stderr } = await run(process.execPath, [...args], { cwd: workdir, env, maxBuffer: 64 * 1024 * 1024 });
    return { ok: true, output: stdout + stderr };
  } catch (error: unknown) {
    const failed = error as { stdout?: string; stderr?: string; message?: string };
    return { ok: false, output: (failed.stdout ?? "") + (failed.stderr ?? "") || (failed.message ?? String(error)) };
  }
}

/** The last lines of a command's output, for a failure message. */
function tail(output: string, lines = 40): string {
  return output.trim().split("\n").slice(-lines).join("\n");
}

/**
 * Check that the change stayed within the scenario's allowed paths.
 *
 * @param changes - What the diff found.
 * @param allowedPaths - The scenario's allowed paths.
 * @returns The verdict, listing the touched paths or the offending ones.
 */
export function checkDiffInScope(changes: ChangedPaths, allowedPaths: readonly string[]): CheckResult {
  const touched = [...changes.added, ...changes.modified, ...changes.deleted].sort((a, b) => a.localeCompare(b));
  const outside = touched.filter((path) => !isAllowedPath(path, allowedPaths));
  if (outside.length > 0) {
    return {
      check: "diff-in-scope",
      ok: false,
      message: `diff-in-scope: the change touched ${outside.map((p) => JSON.stringify(p)).join(", ")}, outside the allowed paths ${allowedPaths.map((p) => JSON.stringify(p)).join(", ")}.`,
    };
  }
  const summary = [
    changes.added.length > 0 ? `added ${changes.added.join(", ")}` : undefined,
    changes.modified.length > 0 ? `modified ${changes.modified.join(", ")}` : undefined,
    changes.deleted.length > 0 ? `deleted ${changes.deleted.join(", ")}` : undefined,
  ].filter((part) => part !== undefined);
  return {
    check: "diff-in-scope",
    ok: true,
    message: `diff-in-scope: ${String(touched.length)} file(s) changed, all within the allowed paths${summary.length > 0 ? ` (${summary.join("; ")})` : ""}.`,
  };
}

/**
 * Check that the project keeps to the layer convention.
 *
 * Runs the framework's own rules (`findLayerViolations` from
 * `@liquideck/layers`, the same check the project's `check:layers` script
 * runs) on the work copy's `src/`. A failure names each offending file and,
 * for an import, the import as the author wrote it, so nobody has to read
 * the code to see which button reached for a source.
 *
 * @param workdir - The work copy, after the change.
 * @returns The verdict, one line per violation.
 */
export async function checkLayers(workdir: string): Promise<CheckResult> {
  const violations = await findLayerViolations(workdir);
  if (violations.length > 0) {
    return {
      check: "layers",
      ok: false,
      message: `layers: ${String(violations.length)} violation(s):\n${violations.map((violation) => formatLayerViolation(violation)).join("\n")}`,
    };
  }
  return { check: "layers", ok: true, message: "layers: every module under src/ is in its layer and no import crosses a layer rule." };
}

/** Whether a value has the shape of a key placement: a slot and a button definition. */
function looksLikePlacement(value: unknown): value is { slot: { row: number; column: number }; button: ButtonDefinition<unknown> } {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { slot, button } = value as { slot?: unknown; button?: unknown };
  return (
    typeof slot === "object" &&
    slot !== null &&
    typeof (slot as { row?: unknown }).row === "number" &&
    typeof (slot as { column?: unknown }).column === "number" &&
    typeof button === "object" &&
    button !== null &&
    "initialState" in button &&
    typeof (button as { onInput?: unknown }).onInput === "function" &&
    typeof (button as { render?: unknown }).render === "function"
  );
}

/**
 * Bundle and import a work copy's `src/layout.ts`, the way the pack step
 * does, and return its default export.
 *
 * Bundling resolves the project's `.js`-suffixed imports of its own `.ts`
 * files and inlines the framework, so the result is a self-contained module
 * with no resolution of its own. The bundle is written beside the work
 * directory and imported with a fresh query string, so a re-run in the same
 * process never sees a cached module.
 *
 * @param workdir - The work copy.
 * @param bundleFile - Where to write the bundle.
 * @returns The layout the module exports.
 * @throws Error when bundling fails or the module does not default-export a layout.
 */
export async function loadLayout(workdir: string, bundleFile: string): Promise<DeckLayout> {
  await build({
    entryPoints: [join(workdir, "src", "layout.ts")],
    outfile: bundleFile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    logLevel: "silent",
  });
  const url = pathToFileURL(bundleFile);
  url.searchParams.set("t", String(Date.now()) + String(Math.random()));
  const loaded: unknown = await import(url.href);
  const layout: unknown = typeof loaded === "object" && loaded !== null && "default" in loaded ? loaded.default : undefined;
  if (
    typeof layout !== "object" ||
    layout === null ||
    typeof (layout as { device?: unknown }).device !== "number" ||
    !Array.isArray((layout as { keys?: unknown }).keys) ||
    !(layout as { keys: unknown[] }).keys.every(looksLikePlacement)
  ) {
    throw new Error("src/layout.ts does not default-export a DeckLayout.");
  }
  return layout as DeckLayout;
}

/**
 * A render description as plain JSON: an effect by its name plus params,
 * anything else as emitted.
 *
 * @param description - What a button emitted.
 * @returns The serialized form a scenario writes.
 */
export function serializeDescription(description: RenderDescription): SerializedDescription {
  if (description.type === "effect") {
    return { type: "effect", effect: description.effect.name, params: description.params };
  }
  return { ...description };
}

/**
 * Check that the layout places exactly the expected keys and that each
 * button emits the expected descriptions.
 *
 * Buttons are mounted on `@liquideck/testing`'s headless surface, the same
 * surface a user project's own tests use, so the check and the project's
 * tests share one code path from event to description.
 *
 * @param layout - The changed project's layout.
 * @param keys - What the scenario expects of each key.
 * @returns The verdict, naming the first slot and step that differ.
 */
export function checkDescriptions(layout: DeckLayout, keys: readonly ExpectedKey[]): CheckResult {
  const placed = new Map(layout.keys.map((placement) => [slotName(placement.slot), placement.button]));
  const expectedSlots = keys.map((key) => slotName(key.slot));
  const missing = expectedSlots.filter((slot) => !placed.has(slot));
  const extra = [...placed.keys()].filter((slot) => !expectedSlots.includes(slot));
  if (missing.length > 0 || extra.length > 0) {
    const parts = [
      missing.length > 0 ? `no button at slot(s) ${missing.join("; ")}` : undefined,
      extra.length > 0 ? `unexpected button(s) at slot(s) ${extra.join("; ")}` : undefined,
    ].filter((part) => part !== undefined);
    return {
      check: "descriptions",
      ok: false,
      message: `descriptions: the layout should place exactly slot(s) ${expectedSlots.join("; ")}, but ${parts.join(" and ")}.`,
    };
  }
  let compared = 0;
  for (const key of keys) {
    const button = placed.get(slotName(key.slot));
    if (button === undefined) {
      continue;
    }
    // Events pass through untouched: a tap as a tap, a recorded source event
    // in place of the source, so a recorded failure turns the key stale the
    // way a live source's would. The scenario format carries any `type` and
    // the live button decides what to make of it.
    const surface = createHeadlessSurface(button);
    for (const event of key.events) {
      surface.deliver(event as KeyInput);
    }
    const actual = surface.renders.map(serializeDescription);
    for (const [step, expected] of key.descriptions.entries()) {
      compared += 1;
      if (!isDeepStrictEqual(actual[step], expected)) {
        const when = step === 0 ? "at mount" : `after event ${String(step)} (${JSON.stringify(key.events[step - 1])})`;
        return {
          check: "descriptions",
          ok: false,
          message: `descriptions: slot ${slotName(key.slot)} ${when} should emit ${JSON.stringify(expected)} but emitted ${JSON.stringify(actual[step])}.`,
        };
      }
    }
  }
  return {
    check: "descriptions",
    ok: true,
    message: `descriptions: ${String(keys.length)} key(s) placed as expected, ${String(compared)} description(s) matched.`,
  };
}

/** The pieces of a profile this check reads. */
interface ProfilePackage {
  readonly RequiredPlugins?: unknown;
}
interface ProfileManifest {
  readonly Name?: unknown;
  readonly Pages?: { readonly Pages?: unknown };
}
interface PageManifest {
  readonly Controllers?: readonly { readonly Type?: unknown; readonly Actions?: unknown }[];
}
interface PlacedAction {
  readonly UUID?: unknown;
  readonly Plugin?: { readonly UUID?: unknown };
}

/** Parse one JSON file out of an unzipped profile. */
function profileJson(entries: Record<string, Uint8Array>, path: string): unknown {
  const bytes = entries[path];
  return bytes === undefined ? undefined : JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * Judge an unzipped `.streamDeckProfile` against the expected slots.
 *
 * Exposed apart from {@link checkProfile} so the structural rules can be
 * tested without packing.
 *
 * @param entries - The zip's entries by path.
 * @param expectedSlots - The slots that must carry the plugin's key action.
 * @returns A problem, or `undefined` when the profile is as expected.
 */
export function profileProblem(entries: Record<string, Uint8Array>, expectedSlots: readonly { row: number; column: number }[]): string | undefined {
  const pkg = profileJson(entries, "package.json") as ProfilePackage | undefined;
  if (pkg === undefined) {
    return "the profile has no package.json";
  }
  const required = pkg.RequiredPlugins;
  if (!Array.isArray(required) || required.length !== 1 || typeof required[0] !== "string") {
    return `package.json should require exactly one plugin but RequiredPlugins is ${JSON.stringify(required)}`;
  }
  const pluginUuid: string = required[0];
  const manifestPaths = Object.keys(entries).filter((path) => /^Profiles\/[^/]+\.sdProfile\/manifest\.json$/.test(path));
  if (manifestPaths.length !== 1) {
    return `the profile should hold exactly one profile manifest but holds ${String(manifestPaths.length)}`;
  }
  const manifestPath = manifestPaths[0] ?? "";
  const manifest = profileJson(entries, manifestPath) as ProfileManifest | undefined;
  const pages = manifest?.Pages?.Pages;
  if (typeof manifest?.Name !== "string" || manifest.Name === "" || !Array.isArray(pages) || pages.length !== 1 || typeof pages[0] !== "string") {
    return `${manifestPath} should name the profile and list exactly one page`;
  }
  const pagePath = `${manifestPath.slice(0, -"manifest.json".length)}Profiles/${pages[0].toUpperCase()}/manifest.json`;
  const page = profileJson(entries, pagePath) as PageManifest | undefined;
  const keypad = page?.Controllers?.find((controller) => controller.Type === "Keypad");
  if (keypad === undefined) {
    return `${pagePath} has no Keypad controller`;
  }
  const actions = (keypad.Actions ?? {}) as Record<string, PlacedAction>;
  const placed = Object.keys(actions).sort((a, b) => a.localeCompare(b));
  const expected = expectedSlots.map((slot) => `${String(slot.column)},${String(slot.row)}`).sort((a, b) => a.localeCompare(b));
  if (!isDeepStrictEqual(placed, expected)) {
    return `the page should place keys at column,row ${expected.join("; ")} but places ${placed.length === 0 ? "none" : placed.join("; ")}`;
  }
  for (const [key, action] of Object.entries(actions)) {
    if (action.Plugin?.UUID !== pluginUuid || typeof action.UUID !== "string" || !action.UUID.startsWith(`${pluginUuid}.`)) {
      return `the action at ${key} does not belong to the required plugin ${pluginUuid}`;
    }
  }
  return undefined;
}

/**
 * Check that the project's own pack command produces a valid profile.
 *
 * Runs `liquideck-plugin pack src/layout.ts` in the work copy, exactly as the
 * project's `build:deck` script does, then reads the `.streamDeckProfile`
 * it wrote into `dist/`.
 *
 * @param workdir - The work copy, after the change.
 * @param expectedSlots - The slots the profile must place.
 * @returns The verdict.
 */
export async function checkProfile(workdir: string, expectedSlots: readonly { row: number; column: number }[]): Promise<CheckResult> {
  const cli = join(workdir, "node_modules", "@liquideck", "plugin", "dist", "cli.js");
  const packed = await runInWorkdir(workdir, [cli, "pack", "src/layout.ts", "--out", "dist"]);
  if (!packed.ok) {
    return { check: "profile", ok: false, message: `profile: liquideck-plugin pack failed:\n${tail(packed.output)}` };
  }
  const distDir = join(workdir, "dist");
  const profiles = (await readdir(distDir)).filter((name) => name.endsWith(".streamDeckProfile"));
  if (profiles.length !== 1) {
    return { check: "profile", ok: false, message: `profile: expected one .streamDeckProfile in dist/ but found ${String(profiles.length)}.` };
  }
  const profileFile = profiles[0] ?? "";
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(await readFile(join(distDir, profileFile))));
  } catch (error: unknown) {
    return { check: "profile", ok: false, message: `profile: dist/${profileFile} is not a zip: ${error instanceof Error ? error.message : String(error)}` };
  }
  const problem = profileProblem(entries, expectedSlots);
  if (problem !== undefined) {
    return { check: "profile", ok: false, message: `profile: dist/${profileFile}: ${problem}.` };
  }
  return { check: "profile", ok: true, message: `profile: dist/${profileFile} places ${String(expectedSlots.length)} key(s) for the plugin.` };
}

/**
 * Check that the project type-checks and its tests pass.
 *
 * Runs the project's `tsc -p tsconfig.json` and `vitest run`, the same
 * commands its `check:types` and `test` scripts run, inside the work copy.
 *
 * @param workdir - The work copy, after the change.
 * @returns The verdict, with the tail of the failing tool's output.
 */
export async function checkTests(workdir: string): Promise<CheckResult> {
  const tsc = join(workdir, "node_modules", "typescript", "bin", "tsc");
  const typed = await runInWorkdir(workdir, [tsc, "-p", "tsconfig.json"]);
  if (!typed.ok) {
    return { check: "tests", ok: false, message: `tests: tsc -p tsconfig.json failed:\n${tail(typed.output)}` };
  }
  const vitest = join(workdir, "node_modules", "vitest", "vitest.mjs");
  const tested = await runInWorkdir(workdir, [vitest, "run"]);
  if (!tested.ok) {
    return { check: "tests", ok: false, message: `tests: vitest run failed:\n${tail(tested.output)}` };
  }
  return { check: "tests", ok: true, message: "tests: tsc and vitest passed." };
}
