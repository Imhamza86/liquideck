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
  it("joins the PR-wide area without clearing or posting another reviewer's findings", async () => {
    const text = await readFile(SKILL, "utf8");
    expect(text).toContain("scratch/pr-review/pr-<n>/work");
    expect(text).toContain("docs/review-posting.md");
    expect(commands(text).some((line) => /\brm\b/.test(line))).toBe(false);
    expect(text).not.toContain("post-review.mjs");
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

  it("compares raw and merged counts before one post, and preserves foreign drafts", async () => {
    const text = await readFile(
      new URL("../../docs/review-posting.md", import.meta.url),
      "utf8",
    );
    const lines = commands(text);
    const compare = lines.findIndex((line) => line.includes("prepare-post.ts"));
    const post = lines.findIndex(
      (line) => line.includes("post-review.mjs") && !line.includes("--dry-run"),
    );
    expect(compare).toBeGreaterThan(-1);
    expect(post).toBeGreaterThan(compare);
    expect(text).toContain("rawCount");
    expect(text).toContain("mergedCount");
    expect(text.replace(/\s+/g, " ")).toContain(
      "foreign pending review stops the post",
    );
    expect(text).toContain(
      "gh pr view <n> --repo mike-north/liquideck --json headRefOid,reviews",
    );
    expect(lines.some((line) => /\bgh api\b/.test(line))).toBe(false);
  });

  it("uses the normal poster ownership gate without personal comment tooling", async () => {
    const text = await readFile(
      new URL("../../docs/review-posting.md", import.meta.url),
      "utf8",
    );
    expect(text).not.toContain(".claude/toolsmith");
    expect(text).not.toContain("previous-plan.json");
    expect(text).toContain("isPendingReviewFullyOurs");
    expect(text).toContain("exit 6");
    expect(
      commands(text).some((line) => line.includes("--force-recreate")),
    ).toBe(false);
  });

  it("archives the whole interrupted area and reruns every required reviewer at the same head", async () => {
    const posting = await readFile(
      new URL("../../docs/review-posting.md", import.meta.url),
      "utf8",
    );
    const skill = await readFile(SKILL, "utf8");
    expect(posting).toContain('mv "$AREA" "$ARCHIVE/work"');
    expect(posting).toContain("every required reviewer again");
    expect(posting).toContain("fresh material");
    expect(skill).toContain("archive the whole partial area");
    expect(skill).toContain("every required reviewer again");
  });

  it("gates merging on current clean verdicts and CI, never on submitting a draft", async () => {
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
    expect(signoff).toContain("CI is green");
    expect(signoff).toContain("may remain pending at merge");
    expect(signoff).not.toMatch(/wait.*Mike|submitted or discarded by Mike/i);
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
