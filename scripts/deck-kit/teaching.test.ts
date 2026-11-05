/**
 * Required teaching at the points where authors choose routes, propose a
 * design and read data. These checks protect distinctions that affect the
 * user's result; they do not prescribe a complete paragraph or its layout.
 */
import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { readPlugin } from "./deck-kit.ts";

/** Read prose with wrapped lines joined, so reflow does not change its contract. */
const prose = async (path: string): Promise<string> => (await readFile(new URL(`../../${path}`, import.meta.url), "utf8")).replace(/\s+/g, " ");

describe("teaching that affects integration designs", () => {
  it("warns that own-date filters discard inherited deadlines before the deck can count them", async () => {
    const guide = await prose("deck-kit/integrations/omnifocus.md");
    expect(guide).toMatch(/hasDue.{0,180}dueBefore.{0,300}t\.dueDate/);
    expect(guide).toMatch(/before.{0,100}deck/);
    expect(guide).toMatch(/fields.{0,150}effectiveDueDate/);
    expect(guide).toMatch(/100.{0,180}all: true/);
    expect(guide).toMatch(/code reading.{0,180}not.{0,80}real OmniFocus/);
  });

  it("puts the scoped route first for fixed windows and requires a missing operation for the SDK", async () => {
    const guide = await prose("deck-kit/integrations/omnifocus.md");
    const jobs = guide.slice(guide.indexOf("## Which route suits which job"));
    expect(jobs).toMatch(/fixed window.{0,150}route 1/);
    expect(jobs).toMatch(/route 2.{0,220}operation.{0,120}route 1/);
    expect(jobs).not.toMatch(/when the user will not run a server/);
  });

  it("asks whether named custom perspectives already exist and offers Forecast otherwise", async () => {
    const guide = await prose("deck-kit/integrations/omnifocus.md");
    expect(guide).toMatch(/ask.{0,180}perspectives.{0,100}already exist/i);
    expect(guide).toMatch(/Forecast.{0,60}fallback/);
  });

  it("makes the proposal carry Marketplace findings, unavailable images and the preference question", async () => {
    const proposal = await prose("deck-kit/skills/before-any-code/SKILL.md");
    expect(proposal).toMatch(/Marketplace.{0,180}listing.{0,180}interaction/);
    expect(proposal).toMatch(/screenshots.{0,200}(cannot|could not).{0,80}shown/);
    expect(proposal).toMatch(/Which (parts|features).{0,80}like\?/);
  });

  it("gives shared research and guide corrections a project file instead of an installed-guide edit", async () => {
    for (const path of ["deck-kit/agents/curator.md", "deck-kit/integrations/README.md", "deck-kit/skills/research-before-proposing/SKILL.md"]) {
      const text = await prose(path);
      expect(text, path).toContain("notes/integrations.md");
      expect(text, path).toMatch(/read-only/);
    }
  });

  it("teaches first-fetch failure beside view.data in both authoring skills and the public contract", async () => {
    for (const path of ["deck-kit/skills/the-model/SKILL.md", "deck-kit/skills/build-a-key/SKILL.md", "packages/core/src/types.ts"]) {
      const text = await prose(path);
      expect(text, path).toMatch(/first fetch fails.{0,100}value.{0,60}undefined.{0,80}stale.{0,40}true/i);
    }
  });

  it("keeps app-specific names and facts out of skills", async () => {
    const files = await readPlugin(new URL("../../", import.meta.url).pathname);
    for (const [path, text] of files.markdown) {
      if (path.startsWith("deck-kit/skills/")) expect(text, path).not.toMatch(/omnifocus/i);
    }
  });
});
