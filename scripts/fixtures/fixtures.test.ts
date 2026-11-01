/**
 * Tests for the fixture scenario runner.
 *
 * The pure parts (allowed-path matching, the diff-in-scope and descriptions
 * verdicts, the profile's structural rules, scenario validation) are tested
 * directly. The runner as a whole is tested against tampered copies of the
 * real `add-toggle` scenario: a change that steps outside the allowed paths,
 * and expectations the change does not meet, each must fail with a message
 * that names the check. The layer check is tested against a tampered copy
 * of `add-overdue-count` whose button imports its source: that fails the
 * `layers` check alone, naming the file and the import, while the real
 * scenario passes it. Those runs need the workspace built first, like
 * every test that resolves a workspace package through `dist`. A recorded
 * source event reaches a button the way a tap does, and a malformed one is
 * refused when the scenario is read.
 *
 * @see https://docs.elgato.com/streamdeck/sdk/references/manifest for the
 * plugin and action UUID forms the profile rules rely on.
 */
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { defineButton, defineEffect, defineLayout, defineSource, STREAM_DECK_PLUS_XL } from "@liquideck/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CHECK_NAMES, checkDescriptions, checkDiffInScope, checkLayers, profileProblem, serializeDescription } from "./checks.ts";
import { applyScenarioChange, formatReport, prepareScenarioWorkdir, runScenario, workdirFor } from "./run.ts";
import { isAllowedPath, readScenario } from "./scenario.ts";
import { applyChange, changedPaths, prepareWorkdir } from "./workdir.ts";

const ROOT = new URL("../../", import.meta.url).pathname;
const PATHS = { fixturesDir: join(ROOT, "fixtures"), tempDir: join(ROOT, "temp") };
const ADD_TOGGLE = join(ROOT, "scenarios", "add-toggle");
const ADD_OVERDUE_COUNT = join(ROOT, "scenarios", "add-overdue-count");

describe("isAllowedPath", () => {
  it("allows a file under a directory entry, on a segment boundary", () => {
    expect(isAllowedPath("src/toggle.ts", ["src/"])).toBe(true);
    expect(isAllowedPath("src/deep/er.ts", ["src/"])).toBe(true);
    expect(isAllowedPath("src-old/toggle.ts", ["src/"])).toBe(false);
    expect(isAllowedPath("src", ["src/"])).toBe(false);
  });

  it("allows exactly the named file for a file entry", () => {
    expect(isAllowedPath("README.md", ["README.md"])).toBe(true);
    expect(isAllowedPath("README.md.bak", ["README.md"])).toBe(false);
    expect(isAllowedPath("docs/README.md", ["README.md"])).toBe(false);
  });
});

describe("checkDiffInScope", () => {
  it("passes when every added, modified and deleted path is allowed", () => {
    const result = checkDiffInScope({ added: ["src/toggle.ts"], modified: ["src/layout.ts"], deleted: ["test/old.test.ts"] }, ["src/", "test/"]);
    expect(result).toMatchObject({ check: "diff-in-scope", ok: true });
    expect(result.message).toMatch(/^diff-in-scope: 3 file\(s\) changed/);
  });

  it("fails, naming the check and the offending path, when a change steps outside the allowed paths", () => {
    const result = checkDiffInScope({ added: ["src/toggle.ts"], modified: ["package.json"], deleted: [] }, ["src/", "test/"]);
    expect(result).toMatchObject({ check: "diff-in-scope", ok: false });
    expect(result.message).toMatch(/^diff-in-scope: the change touched "package\.json"/);
  });

  it("treats a deletion outside the allowed paths as out of scope", () => {
    const result = checkDiffInScope({ added: [], modified: [], deleted: ["tsconfig.json"] }, ["src/"]);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('"tsconfig.json"');
  });
});

describe("checkDescriptions", () => {
  const counter = defineButton({
    initialState: 0,
    onInput: (count) => count + 1,
    render: (count) => ({ type: "text", text: String(count) }),
  });
  const blink = defineEffect({
    name: "blink",
    frame: (params: { readonly text: string }, timeMs) => ({ type: "text", text: timeMs % 2 === 0 ? params.text : "" }),
  });
  const blinker = defineButton({
    initialState: null,
    onInput: (state) => state,
    render: () => ({ type: "effect", effect: blink, params: { text: "hi" } }),
  });
  /** A key showing the last count it was fed, `?` before any, with `!` while the count is stale. */
  const count = defineButton({
    accepts: { overdue: "integer" },
    initialState: "?",
    onInput: (shown, event) => (event.type === "data" ? String(event.data.overdue) : shown),
    render: (shown, { stale }) => ({ type: "text", text: `${shown}${stale ? "!" : ""}` }),
  });
  const taskCounts = defineSource({ name: "task-counts", shape: { overdue: "integer" }, fetch: () => Promise.resolve({ overdue: 1 }) });
  const layout = defineLayout({
    device: STREAM_DECK_PLUS_XL,
    keys: [
      { slot: { row: 0, column: 0 }, button: counter },
      { slot: { row: 1, column: 0 }, button: blinker },
      { slot: { row: 2, column: 0 }, button: count, source: taskCounts },
    ],
  });
  /** The expectations for the blinker and the count keys, which the counter cases do not vary. */
  const otherKeys = [
    { slot: { row: 1, column: 0 }, events: [], descriptions: [{ type: "effect", effect: "blink", params: { text: "hi" } }] },
    { slot: { row: 2, column: 0 }, events: [], descriptions: [{ type: "text", text: "?" }] },
  ];

  it("passes when every key emits the expected descriptions, comparing effects by name plus params", () => {
    const result = checkDescriptions(layout, [
      { slot: { row: 0, column: 0 }, events: [{ type: "tap" }], descriptions: [{ type: "text", text: "0" }, { type: "text", text: "1" }] },
      ...otherKeys,
    ]);
    expect(result).toEqual({ check: "descriptions", ok: true, message: "descriptions: 3 key(s) placed as expected, 4 description(s) matched." });
  });

  it("delivers a recorded data or failure event to the key in place of its source", () => {
    const result = checkDescriptions(layout, [
      { slot: { row: 0, column: 0 }, events: [], descriptions: [{ type: "text", text: "0" }] },
      { slot: { row: 1, column: 0 }, events: [], descriptions: [{ type: "effect", effect: "blink", params: { text: "hi" } }] },
      {
        slot: { row: 2, column: 0 },
        events: [
          { type: "data", data: { overdue: 4 } },
          { type: "failure", message: "gone" },
        ],
        descriptions: [
          { type: "text", text: "?" },
          { type: "text", text: "4" },
          { type: "text", text: "4!" },
        ],
      },
    ]);
    expect(result).toMatchObject({ check: "descriptions", ok: true });
    expect(result.message).toContain("5 description(s) matched");
  });

  it("fails, naming the check, the slot and the step, when a description differs", () => {
    const result = checkDescriptions(layout, [
      { slot: { row: 0, column: 0 }, events: [{ type: "tap" }], descriptions: [{ type: "text", text: "0" }, { type: "text", text: "9" }] },
      ...otherKeys,
    ]);
    expect(result).toMatchObject({ check: "descriptions", ok: false });
    expect(result.message).toBe('descriptions: slot 0,0 after event 1 ({"type":"tap"}) should emit {"type":"text","text":"9"} but emitted {"type":"text","text":"1"}.');
  });

  it("fails when an effect's params differ, even though the effect is the same", () => {
    const result = checkDescriptions(layout, [
      { slot: { row: 0, column: 0 }, events: [], descriptions: [{ type: "text", text: "0" }] },
      { slot: { row: 1, column: 0 }, events: [], descriptions: [{ type: "effect", effect: "blink", params: { text: "bye" } }] },
      { slot: { row: 2, column: 0 }, events: [], descriptions: [{ type: "text", text: "?" }] },
    ]);
    expect(result.ok).toBe(false);
    expect(result.message).toContain("slot 1,0 at mount");
  });

  it("fails when the layout places other keys than expected", () => {
    const result = checkDescriptions(layout, [{ slot: { row: 0, column: 0 }, events: [], descriptions: [{ type: "text", text: "0" }] }]);
    expect(result.ok).toBe(false);
    expect(result.message).toBe("descriptions: the layout should place exactly slot(s) 0,0, but unexpected button(s) at slot(s) 1,0; 2,0.");

    const missing = checkDescriptions(layout, [
      { slot: { row: 0, column: 0 }, events: [], descriptions: [{ type: "text", text: "0" }] },
      ...otherKeys,
      { slot: { row: 2, column: 2 }, events: [], descriptions: [{ type: "text", text: "0" }] },
    ]);
    expect(missing.message).toBe("descriptions: the layout should place exactly slot(s) 0,0; 1,0; 2,0; 2,2, but no button at slot(s) 2,2.");
  });

  it("serializes an effect description by the effect's name", () => {
    expect(serializeDescription({ type: "effect", effect: blink, params: { text: "hi" } })).toEqual({ type: "effect", effect: "blink", params: { text: "hi" } });
    expect(serializeDescription({ type: "text", text: "1" })).toEqual({ type: "text", text: "1" });
  });
});

describe("profileProblem", () => {
  const encoder = new TextEncoder();
  /** A profile in the exported format (one profile, one page), with the plugin's key on the given `column,row` keys. */
  function profile(placed: readonly string[], overrides: { requiredPlugins?: unknown; actionPlugin?: string } = {}): Record<string, Uint8Array> {
    const plugin = "com.liquideck.plugin";
    const actions = Object.fromEntries(
      placed.map((key) => [key, { UUID: `${plugin}.key`, Plugin: { UUID: overrides.actionPlugin ?? plugin, Name: "LiquiDeck", Version: "0.0.0.1" } }]),
    );
    const files: Record<string, string> = {
      "package.json": JSON.stringify({ RequiredPlugins: overrides.requiredPlugins ?? [plugin], FormatVersion: 1 }),
      "Profiles/AAAA.sdProfile/manifest.json": JSON.stringify({ Name: "counter-only", Pages: { Pages: ["bbbb"], Default: "cccc" } }),
      "Profiles/AAAA.sdProfile/Profiles/BBBB/manifest.json": JSON.stringify({
        Controllers: [
          { Type: "Keypad", Actions: placed.length === 0 ? null : actions },
          { Type: "Encoder", Actions: null },
        ],
      }),
    };
    return Object.fromEntries(Object.entries(files).map(([path, text]) => [path, encoder.encode(text)]));
  }

  it("accepts a profile that places the required plugin's action on exactly the expected slots", () => {
    expect(profileProblem(profile(["0,0", "1,0"]), [{ row: 0, column: 0 }, { row: 0, column: 1 }])).toBeUndefined();
  });

  it("names the placed and expected keys when they differ", () => {
    expect(profileProblem(profile(["0,0"]), [{ row: 0, column: 0 }, { row: 0, column: 1 }])).toBe("the page should place keys at column,row 0,0; 1,0 but places 0,0");
    expect(profileProblem(profile([]), [{ row: 0, column: 0 }])).toBe("the page should place keys at column,row 0,0 but places none");
  });

  it("rejects a profile whose actions belong to another plugin, or that requires none", () => {
    expect(profileProblem(profile(["0,0"], { actionPlugin: "com.other" }), [{ row: 0, column: 0 }])).toBe("the action at 0,0 does not belong to the required plugin com.liquideck.plugin");
    expect(profileProblem(profile(["0,0"], { requiredPlugins: [] }), [{ row: 0, column: 0 }])).toMatch(/should require exactly one plugin/);
  });
});

describe("work copies", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "liquideck-workdir-"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("applies an overlay, then the removals, and the diff reports added, modified and deleted paths", async () => {
    const fixture = join(dir, "fixture");
    await mkdir(join(fixture, "src"), { recursive: true });
    await mkdir(join(fixture, "node_modules"), { recursive: true });
    await writeFile(join(fixture, "src", "keep.ts"), "keep");
    await writeFile(join(fixture, "src", "old.ts"), "old");
    await writeFile(join(fixture, "README.md"), "before");
    const change = join(dir, "change");
    await mkdir(join(change, "src"), { recursive: true });
    await writeFile(join(change, "src", "new.ts"), "new");
    await writeFile(join(change, "README.md"), "after");

    const workdir = join(dir, "work");
    await prepareWorkdir(fixture, workdir);
    expect(await changedPaths(fixture, workdir)).toEqual({ added: [], modified: [], deleted: [] });
    expect((await lstat(join(workdir, "node_modules"))).isSymbolicLink()).toBe(true);

    await applyChange(workdir, change, ["src/old.ts"]);
    expect(await changedPaths(fixture, workdir)).toEqual({ added: ["src/new.ts"], modified: ["README.md"], deleted: ["src/old.ts"] });
  });
});

describe("readScenario", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "liquideck-scenario-"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** A copy of add-toggle's scenario.json with some fields replaced, written beside a change/ directory. */
  async function scenarioWith(overrides: Record<string, unknown>): Promise<string> {
    const scenarioDir = join(dir, `s${String(Math.random()).slice(2)}`);
    await cp(ADD_TOGGLE, scenarioDir, { recursive: true });
    const raw = JSON.parse(await readFile(join(ADD_TOGGLE, "scenario.json"), "utf8")) as Record<string, unknown>;
    await writeFile(join(scenarioDir, "scenario.json"), JSON.stringify({ ...raw, ...overrides }));
    return scenarioDir;
  }

  it("reads the add-toggle scenario", async () => {
    const scenario = await readScenario(ADD_TOGGLE);
    expect(scenario).toMatchObject({ name: "add-toggle", fixture: "counter-only", allowedPaths: ["src/", "test/", "README.md"], remove: [] });
    expect(scenario.keys).toHaveLength(2);
  });

  it("rejects an empty allowedPaths rather than treating it as allow-all", async () => {
    await expect(readScenario(await scenarioWith({ allowedPaths: [] }))).rejects.toThrow(/"allowedPaths" must list at least one path/);
  });

  it("rejects a key whose descriptions do not number one more than its events", async () => {
    const keys = [{ slot: { row: 0, column: 0 }, events: [{ type: "tap" }], descriptions: [{ type: "text", text: "0" }] }];
    await expect(readScenario(await scenarioWith({ keys }))).rejects.toThrow(/keys\[0\] needs one description per event plus one for the mount/);
  });

  it("rejects a data event without its data and a failure event without its message", async () => {
    const dataless = [{ slot: { row: 0, column: 0 }, events: [{ type: "data" }], descriptions: [{ type: "text", text: "0" }, { type: "text", text: "0" }] }];
    await expect(readScenario(await scenarioWith({ keys: dataless }))).rejects.toThrow(/keys\[0\]\.events\[0\] is a data event, so "data" must carry/);
    const mute = [{ slot: { row: 0, column: 0 }, events: [{ type: "failure" }], descriptions: [{ type: "text", text: "0" }, { type: "text", text: "0" }] }];
    await expect(readScenario(await scenarioWith({ keys: mute }))).rejects.toThrow(/keys\[0\]\.events\[0\] is a failure event, so "message" must say/);
  });

  it("rejects allowedPaths and remove entries that are not clean relative paths", async () => {
    await expect(readScenario(await scenarioWith({ allowedPaths: ["../src/"] }))).rejects.toThrow(/"allowedPaths" entry "\.\.\/src\/"/);
    await expect(readScenario(await scenarioWith({ remove: ["/etc/passwd"] }))).rejects.toThrow(/"remove" entry "\/etc\/passwd"/);
  });
});

describe("runScenario", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "liquideck-scenario-"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** A tampered copy of add-toggle under a name of its own, so its work copy never collides with the real run. */
  async function tampered(name: string, edit: (raw: Record<string, unknown>) => Record<string, unknown>): Promise<string> {
    const scenarioDir = join(dir, name);
    await cp(ADD_TOGGLE, scenarioDir, { recursive: true });
    const raw = JSON.parse(await readFile(join(ADD_TOGGLE, "scenario.json"), "utf8")) as Record<string, unknown>;
    await writeFile(join(scenarioDir, "scenario.json"), JSON.stringify(edit(raw)));
    return scenarioDir;
  }

  it("fails the diff-in-scope check, and only that one, when the recorded change touches a path the scenario does not allow", async () => {
    const report = await runScenario(PATHS, await tampered("add-toggle-out-of-scope", (raw) => ({ ...raw, allowedPaths: ["src/", "test/"] })), `-${String(process.pid)}`);
    expect(report.ok).toBe(false);
    expect(report.results.map((result) => [result.check, result.ok])).toEqual([
      ["diff-in-scope", false],
      ["layers", true],
      ["descriptions", true],
      ["profile", true],
      ["tests", true],
    ]);
    expect(report.results[0]?.message).toBe('diff-in-scope: the change touched "README.md", outside the allowed paths "src/", "test/".');
    expect(formatReport(report)).toContain("  FAIL  diff-in-scope:");
    await rm(report.workdir, { recursive: true, force: true });
  }, 60_000);

  it("fails the descriptions check, and only that one, when the deck does not emit what the scenario expects", async () => {
    const report = await runScenario(
      PATHS,
      await tampered("add-toggle-wrong-descriptions", (raw) => {
        const keys = structuredClone(raw["keys"]) as { descriptions: { text: string }[] }[];
        const toggle = keys[1]?.descriptions[1];
        if (toggle !== undefined) {
          toggle.text = "ON";
        }
        return { ...raw, keys };
      }),
      `-${String(process.pid)}`,
    );
    expect(report.ok).toBe(false);
    expect(report.results.map((result) => [result.check, result.ok])).toEqual([
      ["diff-in-scope", true],
      ["layers", true],
      ["descriptions", false],
      ["profile", true],
      ["tests", true],
    ]);
    expect(report.results[2]?.message).toBe('descriptions: slot 0,1 after event 1 ({"type":"tap"}) should emit {"type":"text","text":"ON"} but emitted {"type":"text","text":"on"}.');
    await rm(report.workdir, { recursive: true, force: true });
  }, 60_000);

  it("lists the five checks in report order", () => {
    expect(CHECK_NAMES).toEqual(["diff-in-scope", "layers", "descriptions", "profile", "tests"]);
  });

  it("passes the layers check on the real add-overdue-count change, whose button names no source", async () => {
    const scenario = await readScenario(ADD_OVERDUE_COUNT);
    const workdir = workdirFor(PATHS, scenario, `-layers-${String(process.pid)}`);
    await prepareScenarioWorkdir(PATHS, scenario, workdir);
    await applyScenarioChange(scenario, workdir);
    expect(await checkLayers(workdir)).toEqual({ check: "layers", ok: true, message: "layers: every module under src/ is in its layer and no import crosses a layer rule." });
    await rm(workdir, { recursive: true, force: true });
  }, 60_000);

  it("fails the layers check, and only that one, when the change makes a button import its source, naming the file and the import", async () => {
    const scenarioDir = join(dir, "add-overdue-count-button-imports-source");
    await cp(ADD_OVERDUE_COUNT, scenarioDir, { recursive: true });
    const button = join(scenarioDir, "change", "src", "buttons", "overdue-count.ts");
    const shortcut = (await readFile(button, "utf8"))
      .replace('import { defineButton } from "@liquideck/core";', 'import { defineButton } from "@liquideck/core";\n\nimport { taskCounts } from "../sources/task-counts.js";')
      .concat("\n/** The source this key is fed from, named by the key itself. */\nexport const overdueSource = taskCounts;\n");
    expect(shortcut).toContain("../sources/task-counts.js");
    await writeFile(button, shortcut);

    const report = await runScenario(PATHS, scenarioDir, `-${String(process.pid)}`);
    expect(report.ok).toBe(false);
    expect(report.results.map((result) => [result.check, result.ok])).toEqual([
      ["diff-in-scope", true],
      ["layers", false],
      ["descriptions", true],
      ["profile", true],
      ["tests", true],
    ]);
    expect(report.results[1]?.message).toBe(
      "layers: 1 violation(s):\nsrc/buttons/overdue-count.ts imports ../sources/task-counts.js: a button never imports a source; it declares the data it accepts and the layout names which source feeds it.",
    );
    expect(formatReport(report)).toContain("  FAIL  layers: 1 violation(s):\n        src/buttons/overdue-count.ts imports ../sources/task-counts.js");
    await rm(report.workdir, { recursive: true, force: true });
  }, 60_000);
});
