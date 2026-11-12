/**
 * Review instructions must preserve a fresh work area, executable evidence and
 * posting boundaries. These checks inspect the commands and finding examples
 * a runner will follow; they never start a reviewer or contact the host.
 */
import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

/** The instructions under test, read from this checkout rather than copied fixtures. */
const SKILL = new URL(
  "../../.claude/skills/teaching-design-review/SKILL.md",
  import.meta.url,
);

/** Commands in fenced shell blocks, in the order a runner encounters them. */
function commands(text: string): string[] {
  return [...text.matchAll(/```bash\n([\s\S]*?)```/g)].flatMap((match) =>
    (match[1] ?? "").split("\n").map((line) => line.trim()),
  );
}

describe("teaching/design review instructions", () => {
  it("clears only this PR's work area before initializing the record", async () => {
    const lines = commands(await readFile(SKILL, "utf8"));
    const deletion = "rm -rf scratch/teaching-design-review/pr-<n>/work";
    const clear = lines.indexOf(deletion);
    const init = lines.findIndex((line) => line.includes("review-init.mjs"));
    expect(clear).toBeGreaterThan(-1);
    expect(init).toBeGreaterThan(clear);
    expect(lines.filter((line) => /\brm\b/.test(line))).toEqual([deletion]);
  });

  it("gives the runner the three commands that produce teaching check evidence", async () => {
    const lines = commands(await readFile(SKILL, "utf8"));
    const build = lines.findIndex((line) =>
      line.startsWith('HOME="$CHECK_HOME" pnpm run build >'),
    );
    const structural = lines.findIndex((line) =>
      line.startsWith('HOME="$CHECK_HOME" pnpm run check:deck-kit >'),
    );
    const examples = lines.findIndex((line) =>
      line.startsWith(
        'HOME="$CHECK_HOME" pnpm exec vitest run --project deck-kit-examples >',
      ),
    );
    expect(build).toBeGreaterThan(-1);
    expect(structural).toBeGreaterThan(build);
    expect(examples).toBeGreaterThan(structural);
  });

  it("reads pending drafts with porcelain before posting and stops on any draft", async () => {
    const text = await readFile(SKILL, "utf8");
    const lines = commands(text);
    const pending = lines.findIndex(
      (line) => line.startsWith("gh pr view <n>") && line.includes("reviews"),
    );
    const post = lines.findIndex(
      (line) => line.includes("post-review.mjs") && !line.includes("--dry-run"),
    );
    expect(pending).toBeGreaterThan(-1);
    expect(post).toBeGreaterThan(pending);
    expect(text).toContain("Any pending review blocks posting");
    expect(lines.some((line) => /\bgh api\b/.test(line))).toBe(false);
  });

  it("makes all applicable reviews and draft sequencing prerequisites to sign-off", async () => {
    const text = await readFile(
      new URL("../../docs/process.md", import.meta.url),
      "utf8",
    );
    const signoff =
      text
        .split("## Merging: the supervisor sign-off")[1]
        ?.split("## Release")[0] ?? "";
    expect(signoff).toContain("/api-review <n>");
    expect(signoff).toContain("/teaching-design-review <n>");
    expect(signoff).toContain("submitted or discarded by Mike");
    expect(signoff.indexOf("/teaching-design-review <n>")).toBeLessThan(
      signoff.indexOf("gh workflow run supervisor-sign-off"),
    );
  });

  it.each(["teaching-reviewer", "design-reviewer"])(
    "%s demonstrates file scope for an unchanged line and can verify its checkout",
    async (name) => {
      const text = await readFile(
        new URL(`../../.claude/agents/${name}.md`, import.meta.url),
        "utf8",
      );
      const examples: unknown[] = [...text.matchAll(/--json '([^']+)'/g)].map(
        (match) => {
          const value: unknown = JSON.parse(match[1] ?? "null");
          return value;
        },
      );
      const fileFinding = examples.find(
        (value) =>
          typeof value === "object" &&
          value !== null &&
          "scope" in value &&
          value.scope === "file",
      );
      expect(fileFinding).toMatchObject({ scope: "file" });
      const message =
        typeof fileFinding === "object" &&
        fileFinding !== null &&
        "message" in fileFinding
          ? fileFinding.message
          : undefined;
      expect(message).toMatch(/:27:/);
      expect(fileFinding).not.toHaveProperty("startLine");
      expect(fileFinding).not.toHaveProperty("endLine");
      expect(text).toContain("git status --porcelain");
      expect(text).toContain("git rev-parse HEAD");
    },
  );
});
