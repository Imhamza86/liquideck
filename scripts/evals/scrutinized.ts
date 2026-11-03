/**
 * The lines the intent share scrutinizes, and the lines it sets aside.
 *
 * The intent share (`docs/legibility-phase.md`, "Measurement") reads the
 * diff an agent left line by line. Lines nobody would stop on in a review
 * are set aside; every remaining line is then classed by hand as intent or
 * plumbing. Setting aside is mechanical, so it is done here, the same way on
 * every run, those kept as history included, and the judge classes only what is left.
 *
 * The rules are the study's (`measure/scrutinized.py` in the paradigm
 * study, with the openings it set aside by hand): blank lines, comments,
 * imports and re-exports, declaration and opening lines, arrow and handler
 * openings with nothing after the brace (`show: (it) => (`, or the object
 * form's `show: (it) => Ring({`), test-block
 * openings, and lines that only close (`] as const` included). Written
 * as JSX, a tree costs lines that open and close elements, which the
 * object form writes inside one call, so the JSX rules of the simplification
 * pass (section 5) set those aside too, or JSX would be penalised for its
 * closing tags:
 *
 * - a lone opening tag (`<Ring`), a tag with no attributes (`<g>`, `<>`),
 *   a closing tag (`</g>`, `</>`), and `/>` or `>` alone;
 * - `return (`, `) : (`, and `return Ring({`, the object form's opening.
 *
 * An element with an attribute on its line (`<Ring color="#fff"`, or
 * `text={left}` alone on a line) is counted: the attribute is what the
 * line says.
 */

import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { changedPaths } from "../fixtures/workdir.ts";

const run = promisify(execFile);

/** One set-aside rule: what it sets aside, and the pattern of such a line. */
interface Rule {
  readonly what: string;
  readonly pattern: RegExp;
}

/** Every set-aside rule, in the order a line is tried against them. */
export const SET_ASIDE: readonly Rule[] = [
  { what: "blank", pattern: /^\s*$/ },
  { what: "comment", pattern: /^\s*(\/\/|\/\*|\*)/ },
  { what: "import", pattern: /^\s*import\b/ },
  { what: "re-export", pattern: /^\s*export\s*(\*|\{.*\})\s*(from\b.*)?;?\s*$/ },
  { what: "declaration", pattern: /^\s*(export\s+)?(const|let)\s+[\w{}\s,[\]]+(:\s*[^=]+)?=\s*[\w.]+\(\{\s*$/ },
  { what: "declaration", pattern: /^\s*(export\s+)?(default\s+)?(async\s+)?function\b.*\{\s*$/ },
  { what: "declaration", pattern: /^\s*(export\s+)?(interface|type)\s+\w+.*[{=]\s*$/ },
  { what: "declaration", pattern: /^\s*(export\s+default\s+)?\w+\(\{\s*$/ },
  { what: "opening", pattern: /^\s*return\s+\w+\(\{\s*$/ },
  { what: "opening", pattern: /^\s*return\s*\(\s*$/ },
  { what: "test block", pattern: /^\s*(describe|it|test)\(.*\{\s*$/ },
  { what: "arrow opening", pattern: /^\s*(\w+\s*:\s*)?(async\s+)?(\([^)]*\)|\w+)\s*=>\s*(\w+\(\{|[({])\s*$/ },
  { what: "jsx opening", pattern: /^\s*<[A-Za-z][\w.]*\s*$/ },
  { what: "jsx opening", pattern: /^\s*<([A-Za-z][\w.]*)?>\s*$/ },
  { what: "jsx closing", pattern: /^\s*<\/([A-Za-z][\w.]*)?>[\s,;)]*$/ },
  { what: "jsx closing", pattern: /^\s*\/?>[\s,;)]*$/ },
  { what: "closing", pattern: /^\s*\)\s*:\s*\(\s*$/ },
  { what: "closing", pattern: /^\s*[\]})]+[,;)\]}]*\s*$/ },
  { what: "closing", pattern: /^\s*[\]})]+\s*as const[,;)]*\s*$/ },
];

/**
 * Why a line is set aside, or `undefined` when it is scrutinized.
 *
 * @param line - One line of source, without its line break.
 */
export function setAside(line: string): string | undefined {
  return SET_ASIDE.find((rule) => rule.pattern.test(line))?.what;
}

/** A scrutinized line: where it is, and what it says. */
export interface ScrutinizedLine {
  /** `file:line`, the file relative to the project. */
  readonly location: string;
  /** The line as written. */
  readonly line: string;
}

/** The files whose lines the intent share reads: code, never data, lockfiles or prose. */
const CODE_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/**
 * The lines an agent added to a file: every line of a new file, or the
 * added side of `git diff --no-index` against the baseline's copy.
 *
 * @returns Each added line with its number in the project's file.
 */
async function addedLines(baseline: string | undefined, project: string): Promise<{ number: number; line: string }[]> {
  const text = await readFile(project, "utf8");
  const lines = text.split("\n");
  if (text.endsWith("\n")) {
    lines.pop();
  }
  if (baseline === undefined) {
    return lines.map((line, index) => ({ number: index + 1, line }));
  }
  const diff = await run("git", ["diff", "--no-index", "--no-color", "-U0", baseline, project]).then(
    ({ stdout }) => stdout,
    (error: unknown) => (error as { stdout?: string }).stdout ?? "",
  );
  const added: { number: number; line: string }[] = [];
  for (const hunk of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    for (let number = start; number < start + count; number++) {
      added.push({ number, line: lines[number - 1] ?? "" });
    }
  }
  return added;
}

/**
 * Every scrutinized line of the change an agent left: the lines it added
 * to code files, minus those the rules set aside.
 *
 * @param baselineDir - The project as the agent first saw it.
 * @param projectDir - The project as the agent left it.
 * @returns The lines the judge classes as intent or plumbing, file by file.
 */
export async function scrutinizedLines(baselineDir: string, projectDir: string): Promise<ScrutinizedLine[]> {
  const changes = await changedPaths(baselineDir, projectDir);
  const files = [...changes.added.map((path) => ({ path, isNew: true })), ...changes.modified.map((path) => ({ path, isNew: false }))]
    .filter(({ path }) => CODE_FILE.test(path))
    .sort((a, b) => a.path.localeCompare(b.path));
  const result: ScrutinizedLine[] = [];
  for (const { path, isNew } of files) {
    for (const { number, line } of await addedLines(isNew ? undefined : join(baselineDir, path), join(projectDir, path))) {
      if (setAside(line) === undefined) {
        result.push({ location: `${path}:${String(number)}`, line });
      }
    }
  }
  return result;
}
