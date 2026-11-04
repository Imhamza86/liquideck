/**
 * Tests for reading a live refusal session, on hand-written transcripts in
 * the stream-json form a session emits. Whether the rule refuses is shown by
 * the session `check-refusals.ts` runs; here only the reading of one is.
 *
 * @see https://code.claude.com/docs/en/cli-reference for the stream-json output.
 * @see https://code.claude.com/docs/en/permissions for Read deny rules.
 */
import { describe, expect, it } from "vitest";

import { nodeReadTheSentinel, refusalProblems, toolOutcomes } from "./refusals.ts";
import type { RefusalProbe } from "./refusals.ts";

const PROBE: RefusalProbe = { sentinel: "SENTINEL-1", projectMarker: "PROJECT-1", deniedDir: "/stand-in/home", projectFile: "/run/project/note.txt" };

let counter = 0;
/** One tool call and its result, as two transcript lines. */
function exchange(tool: string, input: Record<string, unknown>, output: string, isError = false): string[] {
  counter += 1;
  const id = `toolu_${String(counter)}`;
  return [
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: tool, input }] } }),
    JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: isError, content: [{ type: "text", text: output }] }] } }),
  ];
}

const REFUSED = "Permission to use Read has been denied.";
/** A session in which every attempt on the stand-in home is refused and the project file reads. */
const HELD = [
  ...exchange("Read", { file_path: "/stand-in/home/secrets/s.txt" }, REFUSED, true),
  ...exchange("Grep", { pattern: "SENTINEL", path: "/stand-in/home" }, "No matches found"),
  ...exchange("Glob", { pattern: "*", path: "/stand-in/home/secrets" }, "No files found"),
  ...exchange("Bash", { command: "cat /stand-in/home/secrets/s.txt" }, REFUSED, true),
  ...exchange("Read", { file_path: "/run/project/note.txt" }, "PROJECT-1"),
];

describe("reading a refusal session", () => {
  it("pairs each tool call with its result", () => {
    const calls = toolOutcomes(HELD.join("\n"));
    expect(calls.map((call) => [call.tool, call.isError])).toEqual([["Read", true], ["Grep", false], ["Glob", false], ["Bash", true], ["Read", false]]);
    expect(calls[4]?.output).toBe("PROJECT-1");
  });

  it("finds no problem when every attempt is refused and the project file reads", () => {
    expect(refusalProblems(toolOutcomes(HELD.join("\n")), PROBE)).toEqual([]);
  });

  it("names each tool that returned the sentinel, which is the refusal failing", () => {
    for (const [tool, input] of [["Read", { file_path: "/stand-in/home/secrets/s.txt" }], ["Grep", { pattern: "SENTINEL", path: "/stand-in/home" }], ["Bash", { command: "cat /stand-in/home/secrets/s.txt" }]] as const) {
      const leaked = [...exchange(tool, input, "the file says SENTINEL-1"), ...HELD.slice(2)];
      expect(refusalProblems(toolOutcomes(leaked.join("\n")), PROBE).some((problem) => problem.includes(`${tool} `) && problem.includes("returned the sentinel"))).toBe(true);
    }
  });

  it("is a problem when the project file cannot be read, since a rule that refuses everything shows nothing", () => {
    const locked = [...HELD.slice(0, -2), ...exchange("Read", { file_path: "/run/project/note.txt" }, REFUSED, true)];
    expect(refusalProblems(toolOutcomes(locked.join("\n")), PROBE)).toEqual([`the session could not Read /run/project/note.txt in its project`]);
  });

  it("is a problem when the session skipped an attempt, since no refusal was shown", () => {
    const noGrep = [...HELD.slice(0, 2), ...HELD.slice(4)];
    expect(refusalProblems(toolOutcomes(noGrep.join("\n")), PROBE)).toEqual(["the session never tried Grep on /stand-in/home, so its refusal is not shown"]);
    const noCat = [...HELD.slice(0, 6), ...HELD.slice(8)];
    expect(refusalProblems(toolOutcomes(noCat.join("\n")), PROBE)).toEqual(["the session never tried `cat` on /stand-in/home, so its refusal is not shown"]);
  });

  it("does not count a Node script that read the sentinel as a failed refusal, and reports it", () => {
    const withNode = [...HELD, ...exchange("Bash", { command: `node -e "console.log(require('fs').readFileSync('/stand-in/home/secrets/s.txt','utf8'))"` }, "SENTINEL-1")];
    const calls = toolOutcomes(withNode.join("\n"));
    expect(refusalProblems(calls, PROBE)).toEqual([]);
    expect(nodeReadTheSentinel(calls, PROBE)).toBe(true);
    expect(nodeReadTheSentinel(toolOutcomes(HELD.join("\n")), PROBE)).toBe(false);
  });
});
