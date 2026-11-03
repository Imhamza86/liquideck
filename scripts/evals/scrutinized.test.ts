/**
 * Tests for the intent share's set-aside rules.
 *
 * Every expectation is written from the rules as the standard and the
 * simplification pass state them, never from what the code returns: the
 * study's rules (imports, comments, declaration and opening lines, test
 * blocks, lines that only close) and the pass's JSX rules (a lone opening
 * tag, a tag with no attributes, a closing tag, `/>`, `return (`,
 * `) : (`, `return Ring({`), with an element that has an attribute on its
 * line counted.
 *
 * @see ../../docs/legibility-phase.md, "Measurement": what is set aside.
 * @see https://www.typescriptlang.org/docs/handbook/jsx.html for the JSX forms.
 */
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { scrutinizedLines, setAside } from "./scrutinized.ts";

describe("the set-aside rules", () => {
  it.each([
    ["", "blank"],
    ["   // a comment", "comment"],
    [" * a doc comment line", "comment"],
    ['import { Ring } from "@liquideck/core/next";', "import"],
    ['export { focusKey } from "./focus.js";', "re-export"],
    ["export const focusKey = key({", "declaration"],
    ["export function opKey(list: List, op: Op, armed: Armed): Key {", "declaration"],
    ["interface Gauge {", "declaration"],
    ["export default defineDeck({", "declaration"],
    ['describe("the lights", () => {', "test block"],
    ['  it("reverts when Govee refuses it", async () => {', "test block"],
    ["  });", "closing"],
    ["    ],", "closing"],
    ["  show: ({ status, left }) => {", "arrow opening"],
    ["  show: (count) => (", "arrow opening"],
    ["  show: ({ value, stale }) => Ring({", "arrow opening"],
    ["] as const;", "closing"],
  ])("sets aside %j as %s, as the study's rules do", (line, what) => {
    expect(setAside(line)).toBe(what);
  });

  it.each([
    ["    <Ring", "jsx opening"],
    ["      <g>", "jsx opening"],
    ["    <>", "jsx opening"],
    ["      </g>", "jsx closing"],
    ["    </>", "jsx closing"],
    ["    />", "jsx closing"],
    ["    />,", "jsx closing"],
    ["    >", "jsx closing"],
    ["    return (", "opening"],
    ["    ) : (", "closing"],
    ["    return Ring({", "opening"],
    ["    );", "closing"],
  ])("sets aside the JSX and object-form line %j, as the pass's section 5 says", (line, what) => {
    expect(setAside(line)).toBe(what);
  });

  it.each([
    '    <Ring color={color} text={status === "done" ? "done" : mmss(left)} label={label} glow={lit ? 1 : 0} breathe={breathe} />',
    '    <Ring color="#ff9f0a"',
    "      text={left}",
    "      glow={lit ? 1 : 0}",
    '    <text x={72} y={80} fontSize={40}>',
    '    color: "#ff9f0a",',
    "    const { color, label, lit, breathe } = STATUS[status];",
    '    tap: () => openApp("com.omnigroup.OmniFocus4"),',
  ])("counts %j, a line that says something", (line) => {
    expect(setAside(line)).toBeUndefined();
  });
});

describe("scrutinizedLines", () => {
  it("reads only the lines the agent added to code files, numbered in the project's file", async () => {
    const root = await mkdtemp(join(tmpdir(), "liquideck-scrutinized-"));
    const baseline = join(root, "baseline");
    const project = join(root, "project");
    for (const dir of [baseline, project]) {
      await mkdir(join(dir, "src", "keys"), { recursive: true });
    }
    const deckBefore = ['import { defineDeck, page, at } from "@liquideck/core/next";', "", "export default defineDeck({", '  pages: [page("Work", [at(0, 0, counter())])],', "});", ""];
    await writeFile(join(baseline, "src", "deck.ts"), deckBefore.join("\n"));
    await writeFile(join(project, "src", "deck.ts"), [...deckBefore.slice(0, 3), '  pages: [page("Work", [at(0, 0, counter()), at(0, 1, pastDue)])],', ...deckBefore.slice(4)].join("\n"));
    await writeFile(
      join(project, "src", "keys", "past-due.tsx"),
      [
        'import { key, Ring } from "@liquideck/core/next";',
        "export const pastDue = key({",
        "  read: (view) => view.data(omnifocus).value?.pastDue,",
        "  show: (count) => (",
        "    <Ring",
        '      color="#ff3b30"',
        '      text={count === undefined ? "…" : String(count)}',
        "    />",
        "  ),",
        "});",
        "",
      ].join("\n"),
    );
    await writeFile(join(project, "src", "data.json"), '{ "pastDue": 3 }\n');

    expect(await scrutinizedLines(baseline, project)).toEqual([
      { location: "src/deck.ts:4", line: '  pages: [page("Work", [at(0, 0, counter()), at(0, 1, pastDue)])],' },
      { location: "src/keys/past-due.tsx:3", line: "  read: (view) => view.data(omnifocus).value?.pastDue," },
      { location: "src/keys/past-due.tsx:6", line: '      color="#ff3b30"' },
      { location: "src/keys/past-due.tsx:7", line: '      text={count === undefined ? "…" : String(count)}' },
    ]);
  });
});
