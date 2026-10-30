/**
 * Tests for the "no 1.0" rule.
 *
 * @see https://github.com/changesets/changesets/blob/main/docs/adding-a-changeset.md
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findMajorReleases, readChangesets } from "./no-major-changeset.ts";

const MINOR = `---
"@liquideck/core": minor
---

Adds a thing.
`;

const PATCH = `---
"@liquideck/testing": patch
---

Fixes a thing.
`;

const MAJOR = `---
"@liquideck/core": major
"@liquideck/plugin": patch
---

Breaks a thing.
`;

describe("findMajorReleases", () => {
  it("passes when every changeset is minor or patch", () => {
    const changesets = new Map([
      ["a.md", MINOR],
      ["b.md", PATCH],
    ]);
    expect(findMajorReleases(changesets)).toEqual([]);
  });

  it("passes when there are no changesets", () => {
    expect(findMajorReleases(new Map())).toEqual([]);
  });

  it("fails on a major changeset, naming the file and package", () => {
    const changesets = new Map([
      ["ok.md", MINOR],
      ["breaking.md", MAJOR],
    ]);
    expect(findMajorReleases(changesets)).toEqual([{ file: "breaking.md", packageName: "@liquideck/core" }]);
  });

  it("reports every major release across files, in file-name order", () => {
    const changesets = new Map([
      ["z.md", MAJOR],
      ["a.md", MAJOR.replace("@liquideck/core", "@liquideck/testing")],
    ]);
    expect(findMajorReleases(changesets).map((release) => release.file)).toEqual(["a.md", "z.md"]);
  });
});

describe("readChangesets", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "liquideck-changesets-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads changeset markdown files and skips README.md and non-markdown files", async () => {
    await writeFile(join(dir, "one.md"), MINOR);
    await writeFile(join(dir, "README.md"), "# Changesets\n");
    await writeFile(join(dir, "config.json"), "{}");

    const changesets = await readChangesets(dir);

    expect([...changesets.keys()]).toEqual(["one.md"]);
    expect(changesets.get("one.md")).toBe(MINOR);
  });
});
