/**
 * Tests for the `/api-review` skill's instructions.
 *
 * The skill is a document an agent follows, so its re-run contract is pinned
 * by reading the commands it gives: a second run against a new head must
 * begin from an empty work area, because the plugin's `review-init.mjs`
 * creates the area's directories but never empties them and its
 * `review-cleanup.mjs` leaves `findings/` in place.
 *
 * @see ../../.claude/skills/api-review/SKILL.md
 */
import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

const SKILL = new URL("../../.claude/skills/api-review/SKILL.md", import.meta.url);

/** The shell commands of the skill's fenced `bash` blocks, in order, one string per line. */
async function skillCommands(): Promise<string[]> {
  const text = await readFile(SKILL, "utf8");
  const blocks = [...text.matchAll(/```bash\n([\s\S]*?)```/g)].map((match) => match[1] ?? "");
  return blocks.flatMap((block) => block.split("\n"));
}

describe("the api-review skill's re-run path (#37)", () => {
  it("empties the review's own work area before review-init creates it", async () => {
    const commands = await skillCommands();
    const clear = commands.findIndex((line) => /^rm -rf scratch\/api-review\/pr-<n>\/work$/.test(line.trim()));
    const init = commands.findIndex((line) => line.includes("review-init.mjs"));
    expect(init).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(-1);
    expect(clear).toBeLessThan(init);
  });

  it("deletes nothing but that pull request's work area", async () => {
    const deletions = (await skillCommands()).filter((line) => /\brm\b/.test(line));
    expect(deletions.map((line) => line.trim())).toEqual(["rm -rf scratch/api-review/pr-<n>/work"]);
  });
});
