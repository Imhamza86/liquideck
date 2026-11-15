/**
 * Tests for the decision to build before testing: a package needs building
 * when its output is missing or older than an input, and not otherwise.
 */
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { needsBuild } from "./needs-build.ts";

import { TemporaryDirectories } from "./temp-dirs.ts";

/** Roots made by this test file and removed at teardown. */
const temporary = new TemporaryDirectories();
afterEach(async () => { await temporary.removeAll(); });

/** A fixed instant; every file is given a time relative to it, never the real clock. */
const T0 = new Date("2024-01-15T10:00:00.000Z").getTime() / 1000;

let packages: string;

/** Write `file` under `dir` with modification time `T0 + offset` seconds. */
function write(dir: string, file: string, offset: number): void {
  const path = join(dir, file);
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "x");
  utimesSync(path, T0 + offset, T0 + offset);
}

/** A package whose inputs are at `T0` and whose output is at `T0 + outputOffset`; `undefined` leaves it unbuilt. */
function pkg(name: string, outputOffset: number | undefined): string {
  const dir = join(packages, name);
  write(dir, "package.json", 0);
  write(dir, "tsconfig.build.json", 0);
  write(dir, "api-extractor.json", 0);
  write(dir, "src/index.ts", 0);
  if (outputOffset !== undefined) write(dir, "dist/index.js", outputOffset);
  return dir;
}

beforeEach(() => {
  packages = temporary.makeSync(join(tmpdir(), "liquideck-needs-build-"));
});

describe("needsBuild", () => {
  it("builds when a package has no dist", () => {
    pkg("a", 10);
    pkg("b", undefined);
    expect(needsBuild(packages)).toBe(true);
  });

  it("builds when output is older than a source file", () => {
    const dir = pkg("a", 10);
    write(dir, "src/deep/new.ts", 20);
    expect(needsBuild(packages)).toBe(true);
  });

  it.each(["package.json", "tsconfig.build.json", "api-extractor.json"])(
    "builds when output is older than %s",
    (file) => {
      const dir = pkg("a", 10);
      write(dir, file, 20);
      expect(needsBuild(packages)).toBe(true);
    },
  );

  it("builds when output is older than a shared input such as the base tsconfig", () => {
    pkg("a", 10);
    const base = join(packages, "tsconfig.base.json");
    writeFileSync(base, "{}");
    utimesSync(base, T0 + 20, T0 + 20);
    expect(needsBuild(packages, [base])).toBe(true);
    expect(needsBuild(packages)).toBe(false);
  });

  it("does not build when every package's output is newer than its inputs", () => {
    pkg("a", 10);
    pkg("b", 10);
    expect(needsBuild(packages)).toBe(false);
  });

  it("does not build for an input whose time equals the output's", () => {
    pkg("a", 0);
    expect(needsBuild(packages)).toBe(false);
  });
});
