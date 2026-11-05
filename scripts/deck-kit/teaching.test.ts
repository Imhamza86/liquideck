/**
 * Required teaching at the points where authors choose routes, propose a
 * design and read data. These checks protect distinctions that affect the
 * user's result; they do not prescribe a complete paragraph or its layout.
 */
import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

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
    expect(proposal).toMatch(/name and link the listings/);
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

  it.each(["deck-kit/agents/curator.md", "deck-kit/agents/designer.md", "deck-kit/skills/research-before-proposing/SKILL.md", "deck-kit/skills/arc/SKILL.md", "deck-kit/integrations/README.md"])("preserves separate research files and requires both handoff reads in %s", async (path) => {
    const text = await prose(path);
    expect(text).toMatch(/curator.{0,100}notes\/integrations\.md/);
    expect(text).toMatch(/designer.{0,100}notes\/marketplace\.md/);
    expect(text).toMatch(/(write|writing|writes) only (your|their|its) own note/);
    expect(text).toMatch(/orchestrating agent reads both.{0,80}before.{0,60}proposal/);
    expect(text).toMatch(/designer reads both.{0,80}before building/);
  });

  it.each(["deck-kit/agents/designer.md", "deck-kit/skills/research-before-proposing/SKILL.md"])("keeps each listing's link beside its name and interactions in %s", async (path) => {
    const text = await prose(path);
    expect(text).toMatch(/notes\/marketplace\.md.{0,150}each listing.{0,80}link.{0,50}beside.{0,40}name.{0,40}interactions/);
  });

  it.each(["deck-kit/agents/curator.md", "deck-kit/skills/research-before-proposing/SKILL.md"])("requires a licence check for notes, setup tools and unchosen packages in %s", async (path) => {
    const text = await prose(path);
    expect(text).toMatch(/note counts as naming.{0,100}setup tool.{0,100}unchosen/i);
    expect(text).toMatch(/check.{0,60}license.{0,60}or leave.{0,30}out/i);
  });

  it("requires the user handoff to install the CLI and app server before service or key commands", async () => {
    const guide = await prose("deck-kit/integrations/omnifocus.md");
    const setup = guide.slice(guide.indexOf("**Setting it up**"), guide.indexOf("**The client**"));
    expect(setup).toMatch(/handoff.{0,100}commands.{0,40}in order/i);
    expect(setup).toMatch(/CLI.{0,80}before the first `macts` command/);
    expect(setup).toMatch(/OmniFocus server.{0,80}before.{0,80}service.{0,80}key/);
  });

  it.each(["deck-kit/integrations/omnifocus.md", "deck-kit/skills/build-a-key/SKILL.md"])("limits URL-opening promises at the design choice in %s", async (path) => {
    const text = await prose(path);
    expect(text).toMatch(/openUrl.{0,80}cannot observe.{0,100}app.{0,80}opened.{0,60}item/);
    expect(text).toMatch(/(never|no|not).{0,60}automatic fallback/i);
    expect(text).toMatch(/(separate|manual).{0,40}gesture/);
  });

  it("keeps one-task opening in package route order even when counts and perspectives use other routes", async () => {
    const guide = await prose("deck-kit/integrations/omnifocus.md");
    const jobs = guide.slice(guide.indexOf("## Which route suits which job"));
    expect(jobs).toMatch(/Opening one task.{0,120}route 1.{0,100}no.{0,80}opening operation/);
    expect(jobs).toMatch(/Opening one task.{0,220}route 2.{0,60}openItem/);
    expect(jobs).toMatch(/Opening one task.{0,350}route 3.{0,100}(reason|missing operation)/i);
  });

  it("teaches first-fetch failure beside view.data in both authoring skills and the public contract", async () => {
    for (const path of ["deck-kit/skills/the-model/SKILL.md", "deck-kit/skills/build-a-key/SKILL.md", "packages/core/src/types.ts"]) {
      const text = await prose(path);
      expect(text, path).toMatch(/first fetch fails.{0,100}value.{0,60}undefined.{0,80}stale.{0,40}true/i);
    }
  });

  it("permits a client-derived narrow answer while preserving arguments and real fetch assignability", async () => {
    const text = await prose("deck-kit/skills/build-a-key/SKILL.md");
    const curator = await prose("deck-kit/agents/curator.md");
    expect(curator).toMatch(/client-derived.{0,120}(narrow|subset)/);
    expect(curator).not.toContain("never a type of your own");
    expect(text).toMatch(/narrow.{0,100}(input|answer).{0,180}Pick/);
    expect(text).toMatch(/Parameters<typeof queryTasks>/);
    expect(text).toMatch(/real call.{0,140}assignab/i);
    expect(text).toMatch(/newly (read|consumed) field.{0,200}(explicit|deliberate)/);
    expect(text).not.toContain("the call typed from the client (`query: typeof queryTasks`), never as a type of your own");
  });

  it("explains truthful date boundaries separately from client-derived fields", async () => {
    const text = await prose("deck-kit/skills/build-a-key/SKILL.md");
    expect(text).toMatch(/@macts\/omnifocus.{0,100}0\.2\.0.{0,150}Date.{0,150}(string|JSON)/);
    expect(text).toMatch(/Pick.{0,200}(unaffected|other) fields/);
    expect(text).toMatch(/date.{0,140}(comment|document)/);
    expect(text).toMatch(/parseDate.{0,120}before.{0,60}(logic|count|filter)/);
    expect(text).toMatch(/serving.{0,100}never runs the fetch/);
  });

  // These worked examples teach complete declarations and their context.
  // A matching fragment alone cannot teach how the pieces fit together.
  it.each([
    { skill: "build-a-key", example: "src/sources/omnifocus.ts", language: "ts", from: "/**\n * Only the task fields", until: "/** The lists without one task" },
    { skill: "build-a-key", example: "test/rings.test.tsx", language: "tsx" },
    { skill: "build-a-key", example: "test/cascade.test.ts", language: "ts" },
    { skill: "draw-a-key", example: "src/style.ts", language: "ts" },
    { skill: "draw-a-key", example: "src/roles.ts", language: "ts" },
    { skill: "draw-a-key", example: "test/night.test.tsx", language: "tsx" },
    { skill: "the-model", example: "src/keys/rings.tsx", language: "tsx", from: "const RINGS" },
    { skill: "the-model", example: "src/keys/ops.tsx", language: "tsx", from: "/** Which key is armed" },
    { skill: "the-model", example: "src/keys/grid.ts", language: "ts" },
    { skill: "the-model", example: "src/sources/omnifocus.ts", language: "ts", from: "/** The lists without one task" },
  ])("keeps $example whole in $skill, with its From line and current code", async ({ skill, example, language, from, until }) => {
    const markdown = await readFile(new URL(`../../deck-kit/skills/${skill}/SKILL.md`, import.meta.url), "utf8");
    const source = await readFile(new URL(`../../deck-kit/examples/${example}`, import.meta.url), "utf8");
    const start = from === undefined ? 0 : source.indexOf(from);
    const end = until === undefined ? source.length : source.indexOf(until, start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const excerpt = source.slice(start, end).trim();
    expect(markdown).toContain(`From [\`${example}\`](../../examples/${example}):\n\n\`\`\`${language}\n${excerpt}\n\`\`\``);
  });
});
