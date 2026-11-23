/**
 * Tests for a focused run's proof that its packages are built: the packages
 * it covers include their workspace dependencies, and a run whose record is
 * missing or out of date, or that selects other projects, is refused.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { assertPrebuilt, unready, withDependencies, workspacePackages, writeStamps } from "./prebuilt.ts";

import { TemporaryDirectories } from "./temp-dirs.ts";

/** Roots made by this test file and removed at teardown. */
const temporary = new TemporaryDirectories();
afterEach(async () => { await temporary.removeAll(); });

let root: string;
let packages: string;
let stamps: string;
let shared: string[];

/** Write `content` to `path`, making its directory. */
function write(path: string, content: string): void {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
}

/** A built package `dir` named `@t/<dir>` that depends on the workspace packages `deps`. */
function pkg(dir: string, deps: readonly string[] = []): void {
  const base = join(packages, dir);
  const dependencies = Object.fromEntries(deps.map((name) => [`@t/${name}`, "workspace:^"]));
  write(join(base, "package.json"), JSON.stringify({ name: `@t/${dir}`, dependencies: { ...dependencies, other: "1.0.0" } }));
  write(join(base, "tsconfig.build.json"), "{}");
  write(join(base, "api-extractor.json"), "{}");
  write(join(base, "src/index.ts"), "export {};");
  write(join(base, "dist/index.js"), "export {};");
}

beforeEach(() => {
  root = temporary.makeSync(join(tmpdir(), "liquideck-prebuilt-"));
  packages = join(root, "packages");
  stamps = join(root, "temp/prebuilt");
  shared = [join(root, "tsconfig.base.json")];
  write(shared[0] ?? "", "{}");
  pkg("core");
  pkg("secrets", ["core"]);
  pkg("plugin", ["core", "secrets"]);
  pkg("simulator", ["core"]);
});

describe("withDependencies", () => {
  it("adds every workspace package a named one depends on, and nothing else", () => {
    const names = withDependencies(["@t/plugin"], workspacePackages(packages)).map((each) => each.name);
    expect(names).toEqual(["@t/core", "@t/plugin", "@t/secrets"]);
  });

  it("refuses a name that is no package", () => {
    expect(() => withDependencies(["@t/nope"], workspacePackages(packages))).toThrow("@t/nope is not a package");
  });
});

describe("unready", () => {
  /** The plugin and its dependencies. */
  const plugin = (): ReturnType<typeof withDependencies> => withDependencies(["@t/plugin"], workspacePackages(packages));

  it("accepts packages as their recorded build left them", () => {
    writeStamps(stamps, plugin(), shared);
    expect(unready(stamps, plugin(), shared)).toEqual([]);
  });

  it("is untouched by packages outside the selection, built or not", () => {
    writeStamps(stamps, plugin(), shared);
    rmSync(join(packages, "simulator/dist"), { recursive: true });
    expect(unready(stamps, plugin(), shared)).toEqual([]);
  });

  it("refuses a package with no record", () => {
    writeStamps(stamps, withDependencies(["@t/core"], workspacePackages(packages)), shared);
    expect(unready(stamps, plugin(), shared)).toEqual([
      "@t/plugin: no record of a build by the focused entry point",
      "@t/secrets: no record of a build by the focused entry point",
    ]);
  });

  it.each(["src/index.ts", "src/new.ts", "package.json", "tsconfig.build.json", "api-extractor.json"])(
    "refuses a dependency whose %s changed after the build",
    (file) => {
      writeStamps(stamps, plugin(), shared);
      write(join(packages, "core", file), file === "package.json" ? '{"name":"@t/core","version":"2.0.0"}' : "changed");
      expect(unready(stamps, plugin(), shared)).toEqual(["@t/core: its sources or build configuration changed after it was built"]);
    },
  );

  it("refuses every package when a shared input changed", () => {
    writeStamps(stamps, plugin(), shared);
    write(shared[0] ?? "", '{"changed":true}');
    expect(unready(stamps, plugin(), shared)).toHaveLength(3);
  });

  it("refuses a package whose dist/ changed or went away", () => {
    writeStamps(stamps, plugin(), shared);
    write(join(packages, "secrets/dist/index.js"), "changed");
    rmSync(join(packages, "core/dist"), { recursive: true });
    expect(unready(stamps, plugin(), shared)).toEqual([
      "@t/core: its dist/ changed or was removed after it was built",
      "@t/secrets: its dist/ changed or was removed after it was built",
    ]);
  });

  it("does not depend on modification times, so a restored build with an older time is accepted", () => {
    writeStamps(stamps, plugin(), shared);
    write(join(packages, "core/src/index.ts"), "export {};");
    expect(unready(stamps, plugin(), shared)).toEqual([]);
  });

  it("refuses to record a package that has no build", () => {
    rmSync(join(packages, "core/dist"), { recursive: true });
    expect(() => { writeStamps(stamps, plugin(), shared); }).toThrow("@t/core has no dist/index.js");
  });
});

describe("assertPrebuilt", () => {
  it("passes a run that selects only the recorded packages", () => {
    writeStamps(stamps, withDependencies(["@t/plugin"], workspacePackages(packages)), shared);
    expect(() => { assertPrebuilt(["@t/plugin"], ["@t/plugin"], packages, stamps, shared); }).not.toThrow();
  });

  it("refuses a run that selects a project the variable does not name", () => {
    writeStamps(stamps, withDependencies(["@t/plugin"], workspacePackages(packages)), shared);
    expect(() => { assertPrebuilt(["@t/plugin"], ["@t/plugin", "workspace"], packages, stamps, shared); }).toThrow(
      "does not cover the selected Vitest project(s) workspace",
    );
  });

  it("refuses an empty variable", () => {
    expect(() => { assertPrebuilt([], ["@t/core"], packages, stamps, shared); }).toThrow("does not cover");
  });

  it("names every package that is not ready", () => {
    writeStamps(stamps, withDependencies(["@t/plugin"], workspacePackages(packages)), shared);
    write(join(packages, "core/src/index.ts"), "export const changed = 1;");
    expect(() => { assertPrebuilt(["@t/plugin"], ["@t/plugin"], packages, stamps, shared); }).toThrow(
      /says these packages are built, but they are not ready:\n {2}@t\/core: its sources/,
    );
  });
});
