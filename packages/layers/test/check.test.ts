/**
 * The layer check on small user projects written into a temp directory.
 *
 * Each case lays out a project in the prescribed shape (or deliberately out
 * of it) with relative imports only, so the verdict depends on the rules and
 * nothing on what is installed: a button importing a source is named by the
 * file, the import as written and the rule's sentence; a type-only import
 * counts; a source importing the deck, a module importing the layout and a
 * module beside the layers are each a violation; a project in shape, with or
 * without a `flows/` directory, has none; `test/` is never checked. The
 * projects sit under the OS temp directory, which on macOS is reached through
 * a symlink, so every case also proves the check judges by real paths.
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { LAYERS, findLayerViolations, formatLayerViolation, layerRules } from "../src/index.js";
import type { LayerViolation } from "../src/index.js";

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "liquideck-layers-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

/** A project under a fresh directory: each entry is a file (relative to the project root) and its text. */
async function project(name: string, files: Record<string, string>): Promise<string> {
  const dir = join(root, name);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
  }
  return dir;
}

/** The one violation a case expects, so its line can be checked. */
function only(violations: readonly LayerViolation[]): LayerViolation {
  const [first, ...rest] = violations;
  if (first === undefined || rest.length > 0) {
    throw new Error(`expected exactly one violation, got ${String(violations.length)}`);
  }
  return first;
}

/** The files every case starts from: a source, a button that accepts data, and the layout wiring them. */
const IN_SHAPE: Record<string, string> = {
  "src/sources/task-counts.ts": 'export const taskCounts = { name: "task-counts" };\nexport type TaskCounts = typeof taskCounts;\n',
  "src/buttons/overdue-count.ts": 'export const overdueCount = { accepts: "overdue" };\n',
  "src/buttons/counter.ts": 'import { overdueCount } from "./overdue-count.js";\nexport const counter = { beside: overdueCount };\n',
  "src/layout.ts": 'import { counter } from "./buttons/counter.js";\nimport { overdueCount } from "./buttons/overdue-count.js";\nimport { taskCounts } from "./sources/task-counts.js";\nexport default { keys: [counter, { button: overdueCount, source: taskCounts }] };\n',
  "test/overdue-count.test.ts": 'import layout from "../src/layout.js";\nimport { taskCounts } from "../src/sources/task-counts.js";\nexport const both = { layout, taskCounts };\n',
};

describe("findLayerViolations", () => {
  it("finds nothing in a project in shape, with no flows/ directory", async () => {
    expect(await findLayerViolations(await project("in-shape", IN_SHAPE))).toEqual([]);
  });

  it("finds nothing when a flows/ directory exists and a flow imports a button", async () => {
    const dir = await project("with-flow", {
      ...IN_SHAPE,
      "src/flows/volume-or-brightness.ts": 'import { counter } from "../buttons/counter.js";\nexport const flow = { steps: [counter] };\n',
    });
    expect(await findLayerViolations(dir)).toEqual([]);
  });

  it("names the file, the import as written and the rule when a button imports a source", async () => {
    const dir = await project("button-imports-source", {
      ...IN_SHAPE,
      "src/buttons/overdue-count.ts": 'import { taskCounts } from "../sources/task-counts.js";\nexport const overdueCount = { accepts: "overdue", source: taskCounts };\n',
    });
    const violations = await findLayerViolations(dir);
    expect(violations).toEqual([
      {
        kind: "import",
        file: "src/buttons/overdue-count.ts",
        imports: "../sources/task-counts.js",
        rule: "button-never-imports-a-source",
        reason: "a button never imports a source; it declares the data it accepts and the layout names which source feeds it",
      },
    ]);
    expect(formatLayerViolation(only(violations))).toBe(
      "src/buttons/overdue-count.ts imports ../sources/task-counts.js: a button never imports a source; it declares the data it accepts and the layout names which source feeds it.",
    );
  });

  it("counts a type-only import from a source as an import", async () => {
    const dir = await project("type-only", {
      ...IN_SHAPE,
      "src/buttons/overdue-count.ts": 'import type { TaskCounts } from "../sources/task-counts.js";\nexport const overdueCount: { accepts: string; of?: TaskCounts } = { accepts: "overdue" };\n',
    });
    expect((await findLayerViolations(dir)).map((violation) => violation.rule)).toEqual(["button-never-imports-a-source"]);
  });

  it("flags a flow that imports a source", async () => {
    const dir = await project("flow-imports-source", {
      ...IN_SHAPE,
      "src/flows/cascade.ts": 'import { taskCounts } from "../sources/task-counts.js";\nexport const cascade = { from: taskCounts };\n',
    });
    expect(await findLayerViolations(dir)).toMatchObject([{ kind: "import", file: "src/flows/cascade.ts", imports: "../sources/task-counts.js", rule: "flow-never-imports-a-source" }]);
  });

  it("flags a source that imports a button or the layout", async () => {
    const dir = await project("source-imports-deck", {
      ...IN_SHAPE,
      "src/sources/task-counts.ts": 'import { overdueCount } from "../buttons/overdue-count.js";\nimport layout from "../layout.js";\nexport const taskCounts = { name: "task-counts", shows: overdueCount, on: layout };\nexport type TaskCounts = typeof taskCounts;\n',
    });
    const violations = await findLayerViolations(dir);
    expect(violations.map((violation) => [violation.file, violation.kind === "import" ? violation.imports : "", violation.rule])).toEqual([
      ["src/sources/task-counts.ts", "../buttons/overdue-count.js", "source-knows-nothing-of-the-deck"],
      ["src/sources/task-counts.ts", "../layout.js", "nothing-imports-the-layout"],
      ["src/sources/task-counts.ts", "../layout.js", "source-knows-nothing-of-the-deck"],
    ]);
  });

  it("flags a button that imports the layout", async () => {
    const dir = await project("button-imports-layout", {
      ...IN_SHAPE,
      "src/buttons/counter.ts": 'import layout from "../layout.js";\nexport const counter = { on: layout };\n',
    });
    expect(await findLayerViolations(dir)).toMatchObject([{ kind: "import", file: "src/buttons/counter.ts", imports: "../layout.js", rule: "nothing-imports-the-layout" }]);
  });

  it("flags a module under src/ that sits in no layer, and says where modules go", async () => {
    const dir = await project("stray-module", {
      ...IN_SHAPE,
      "src/helpers.ts": "export const label = (count: number): string => String(count);\n",
      "src/buttons/counter.ts": 'import { label } from "../helpers.js";\nexport const counter = { label };\n',
    });
    const violations = await findLayerViolations(dir);
    expect(violations).toEqual([
      {
        kind: "placement",
        file: "src/helpers.ts",
        rule: "every-module-has-a-layer",
        reason: "every module under src/ belongs to a layer: src/buttons/, src/flows/, src/sources/ or src/layout.ts",
      },
    ]);
    expect(formatLayerViolation(only(violations))).toBe("src/helpers.ts is in no layer: every module under src/ belongs to a layer: src/buttons/, src/flows/, src/sources/ or src/layout.ts.");
  });

  it("sorts violations by file so a report is stable", async () => {
    const dir = await project("sorted", {
      ...IN_SHAPE,
      "src/buttons/overdue-count.ts": 'import { taskCounts } from "../sources/task-counts.js";\nexport const overdueCount = { source: taskCounts };\n',
      "src/buttons/counter.ts": 'import { taskCounts } from "../sources/task-counts.js";\nexport const counter = { source: taskCounts };\n',
      "src/adapter.ts": "export const adapt = 1;\n",
    });
    expect((await findLayerViolations(dir)).map((violation) => violation.file)).toEqual(["src/adapter.ts", "src/buttons/counter.ts", "src/buttons/overdue-count.ts"]);
  });

  it("judges a project reached through a symlink by its real paths", async () => {
    const real = await project("symlinked-real", {
      ...IN_SHAPE,
      "src/buttons/overdue-count.ts": 'import { taskCounts } from "../sources/task-counts.js";\nexport const overdueCount = { source: taskCounts };\n',
    });
    const link = join(root, "symlinked-link");
    await symlink(real, link, "dir");
    expect((await findLayerViolations(link)).map((violation) => [violation.file, violation.rule])).toEqual([["src/buttons/overdue-count.ts", "button-never-imports-a-source"]]);
  });

  it("never checks test/, which may import anything", async () => {
    const dir = await project("tests-import-anything", {
      ...IN_SHAPE,
      "test/everything.test.ts": 'import { counter } from "../src/buttons/counter.js";\nimport layout from "../src/layout.js";\nimport { taskCounts } from "../src/sources/task-counts.js";\nexport const all = { counter, layout, taskCounts };\n',
    });
    expect(await findLayerViolations(dir)).toEqual([]);
  });

  it("refuses a directory with no src/, naming it", async () => {
    const dir = await project("no-src", { "README.md": "# not a user project\n" });
    await expect(findLayerViolations(dir)).rejects.toThrow(`${dir} has no src/ directory`);
  });
});

describe("the convention", () => {
  it("names one place per layer, directories ending in / and the layout as one file", () => {
    expect(LAYERS).toEqual({ sources: "src/sources/", flows: "src/flows/", buttons: "src/buttons/", layout: "src/layout.ts" });
  });

  it("ships every rule as an error with the sentence a failure prints", () => {
    const rules = layerRules.forbidden ?? [];
    expect(rules.map((rule) => rule.name)).toEqual(["button-never-imports-a-source", "flow-never-imports-a-source", "source-knows-nothing-of-the-deck", "nothing-imports-the-layout"]);
    for (const rule of rules) {
      expect(rule.severity).toBe("error");
      expect(rule.comment).toMatch(/^a |^nothing /);
    }
  });
});
