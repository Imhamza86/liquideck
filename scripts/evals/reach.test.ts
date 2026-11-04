/**
 * Tests for the reach report: which of a run's tool calls name a path outside
 * the run directory, read from hand-written transcript lines.
 *
 * The transcript lines are written here in the stream-json form a session
 * emits (an assistant message holding `tool_use` blocks), and every expected
 * path is worked out by hand from the run's location below, never from what
 * the report printed. Issue 149 is the spec: report any call whose path
 * leaves the run, for Read, Glob, Grep and Bash as far as a path can be read;
 * it is reported, not refused, and not a failure.
 *
 * @see https://code.claude.com/docs/en/cli-reference for the stream-json
 * output the transcript holds.
 */
import { mkdir, mkdtemp, realpath, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { checkReach, reachOf, reachVerdict } from "./reach.ts";
import type { RunBounds } from "./reach.ts";
import { runPaths } from "./run-dir.ts";

/** A run at `/runs/r1`, whose agent works in its `project/`, for a user at `/home/u`. */
const BOUNDS: RunBounds = { dirs: ["/runs/r1"], cwd: "/runs/r1/project", home: "/home/u" };

/** A transcript line: an assistant message with one tool call. */
function call(tool: string, input: Record<string, unknown>): string {
  return JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: tool, input }] } });
}

/** The reach of a transcript of the given lines. */
function reach(...lines: string[]): ReturnType<typeof reachOf> {
  return reachOf(lines.join("\n"), BOUNDS);
}

describe("a call that stays inside the run", () => {
  it("is not reported for an absolute path under the run", () => {
    expect(reach(call("Read", { file_path: "/runs/r1/project/src/deck.tsx" }))).toEqual({ leaving: [], unread: [] });
  });

  it("is not reported for a relative path, which resolves from the project", () => {
    expect(reach(call("Read", { file_path: "src/deck.tsx" }), call("Read", { file_path: "../deck-kit/skills/x.md" }))).toEqual({ leaving: [], unread: [] });
  });

  it("is not reported for a Glob or Grep with no path, which search the working directory", () => {
    expect(reach(call("Glob", { pattern: "**/*.tsx" }), call("Grep", { pattern: "count" }))).toEqual({ leaving: [], unread: [] });
  });

  it("is not reported for the run directory itself", () => {
    expect(reach(call("Glob", { pattern: "*", path: "/runs/r1" }))).toEqual({ leaving: [], unread: [] });
  });

  it("is not reported for Bash commands that stay in the project, or write to /dev/null", () => {
    expect(reach(call("Bash", { command: "pnpm run check 2>&1 | tail -5" }), call("Bash", { command: "cat src/deck.tsx 2>/dev/null" }), call("Bash", { command: "npm view https://registry.npmjs.org/x" }))).toEqual({
      leaving: [],
      unread: [],
    });
  });
});

describe("a call that leaves the run", () => {
  it("is reported with its transcript line, tool and path for a Read of an absolute path outside", () => {
    const found = reach(call("Read", { file_path: "/runs/r1/project/src/a.ts" }), call("Read", { file_path: "/work/liquideck/packages/core/dist/index.d.ts" }));
    expect(found.leaving).toEqual([{ line: 2, tool: "Read", path: "/work/liquideck/packages/core/dist/index.d.ts" }]);
    expect(found.unread).toEqual([]);
  });

  it("is reported for a relative path that climbs out of the run", () => {
    // From /runs/r1/project, ../../ is /runs and ../../x.ts is /runs/x.ts.
    expect(reach(call("Read", { file_path: "../../x.ts" })).leaving).toEqual([{ line: 1, tool: "Read", path: "/runs/x.ts" }]);
  });

  it("is reported for a sibling directory whose name starts with the run's", () => {
    expect(reach(call("Read", { file_path: "/runs/r1-other/project/src/a.ts" })).leaving).toEqual([{ line: 1, tool: "Read", path: "/runs/r1-other/project/src/a.ts" }]);
  });

  it("is reported for a Glob with its path set outside, as in issue 149", () => {
    expect(reach(call("Glob", { pattern: "**/*.d.ts", path: "/work/liquideck" })).leaving).toEqual([{ line: 1, tool: "Glob", path: "/work/liquideck" }]);
  });

  it("is reported for a Glob whose pattern is absolute outside, from the pattern's fixed part", () => {
    expect(reach(call("Glob", { pattern: "/work/liquideck/**/*.ts" })).leaving).toEqual([{ line: 1, tool: "Glob", path: "/work/liquideck" }]);
  });

  it("is reported for a Grep with its path set outside", () => {
    expect(reach(call("Grep", { pattern: "x", path: "/work/liquideck/packages" })).leaving).toEqual([{ line: 1, tool: "Grep", path: "/work/liquideck/packages" }]);
  });

  it("is reported for a Bash command that names an absolute path outside", () => {
    expect(reach(call("Bash", { command: "cat /etc/hosts" })).leaving).toEqual([{ line: 1, tool: "Bash", path: "/etc/hosts" }]);
  });

  it("is reported for a Bash command that climbs out, and for the home directory", () => {
    const found = reach(call("Bash", { command: "ls ../../.." }), call("Bash", { command: "cat ~/.zshrc" }), call("Bash", { command: 'cat "$HOME/notes.md"' }));
    // From /runs/r1/project, three levels up is /.
    expect(found.leaving).toEqual([
      { line: 1, tool: "Bash", path: "/" },
      { line: 2, tool: "Bash", path: "/home/u/.zshrc" },
      { line: 3, tool: "Bash", path: "/home/u/notes.md" },
    ]);
  });

  it("is reported for a cd out of the run, and later words are read from there", () => {
    const found = reach(call("Bash", { command: "cd /work/liquideck && ls packages/core ; cat ../x" }));
    expect(found.leaving).toEqual([
      { line: 1, tool: "Bash", path: "/work/liquideck" },
      { line: 1, tool: "Bash", path: "/work/liquideck/packages/core" },
      { line: 1, tool: "Bash", path: "/work/x" },
    ]);
  });

  it("counts transcript lines from 1, blank lines and other messages included", () => {
    const found = reach(JSON.stringify({ type: "system", subtype: "init" }), "", call("Read", { file_path: "/etc/hosts" }));
    expect(found.leaving).toEqual([{ line: 3, tool: "Read", path: "/etc/hosts" }]);
  });

  it("is found among several calls in one message, and in a subagent's", () => {
    const message = JSON.stringify({
      type: "assistant",
      parent_tool_use_id: "toolu_parent",
      message: {
        content: [
          { type: "text", text: "looking" },
          { type: "tool_use", id: "a", name: "Read", input: { file_path: "/runs/r1/project/a" } },
          { type: "tool_use", id: "b", name: "Read", input: { file_path: "/elsewhere/b" } },
        ],
      },
    });
    expect(reach(message).leaving).toEqual([{ line: 1, tool: "Read", path: "/elsewhere/b" }]);
  });
});

describe("a call whose path cannot be determined", () => {
  it("is reported as unread, with its line and why, and not as leaving or as inside", () => {
    const found = reach(call("Read", { limit: 10 }), call("Read", { file_path: 12 }), call("Bash", { command: "cat $TARGET/x" }), "not json {");
    expect(found.leaving).toEqual([]);
    expect(found.unread).toEqual([
      { line: 1, tool: "Read", why: "it names no file_path" },
      { line: 2, tool: "Read", why: "its file_path is not a path that can be read" },
      { line: 3, tool: "Bash", why: "$TARGET/x is built by the shell" },
      { line: 4, tool: "transcript", why: "the line is not JSON" },
    ]);
  });
});

describe("tools the report does not cover", () => {
  it("ignores a call of another tool, whatever its path", () => {
    expect(reach(call("Edit", { file_path: "/etc/hosts" }), call("WebFetch", { url: "https://example.com/a/b" }))).toEqual({ leaving: [], unread: [] });
  });
});

describe("the results entry", () => {
  it("is ok and says nothing left when nothing did", () => {
    const verdict = reachVerdict({ leaving: [], unread: [] }, "transcript.jsonl");
    expect(verdict.check).toBe("reach");
    expect(verdict.ok).toBe(true);
    expect(verdict.message).toContain("no Read, Glob, Grep or Bash call");
  });

  it("stays ok when calls left, and names each call and path, and each unread call and why", () => {
    const verdict = reachVerdict(reach(call("Glob", { pattern: "*", path: "/work/liquideck" }), call("Read", { limit: 1 })), "transcript.jsonl");
    expect(verdict.ok).toBe(true);
    expect(verdict.message).toContain("transcript.jsonl:1 Glob /work/liquideck");
    expect(verdict.message).toContain("transcript.jsonl:2 Read: it names no file_path");
  });
});

describe("checking a run directory", () => {
  it("reads the run's transcript, and takes the run directory's real path as inside too", async () => {
    // A temporary directory on macOS is reached by a symbolic link, and a session reports the real path.
    const dir = await mkdtemp(join(tmpdir(), "reach-"));
    const paths = runPaths(dir);
    await mkdir(paths.project, { recursive: true });
    const real = await realpath(dir);
    await writeFile(paths.transcript, [call("Read", { file_path: join(real, "project", "src", "a.ts") }), call("Read", { file_path: "/somewhere/else.ts" })].join("\n"));
    const verdict = await checkReach(paths);
    expect(verdict.ok).toBe(true);
    expect(verdict.message).toContain("transcript.jsonl:2 Read /somewhere/else.ts");
    expect(verdict.message).not.toContain("transcript.jsonl:1");
  });

  it("says it did not check when the run has no transcript, rather than that nothing left", async () => {
    const dir = await mkdtemp(join(tmpdir(), "reach-"));
    const verdict = await checkReach(runPaths(dir));
    expect(verdict.ok).toBe(true);
    expect(verdict.message).toContain("not checked");
  });
});
