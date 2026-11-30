/**
 * Exercise the simulator's browser transforms with a synthetic project. Only
 * the transformed stand-ins and the small modules below are ever evaluated.
 */
import { Buffer } from "node:buffer";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { STREAM_DECK_PLUS_XL, action, defineActions, defineDeck, defineSource, liveWorld, mountDeck, noSecrets, page } from "@liquideck/core";
import { describe, expect, it, vi } from "vitest";

import { startDevServer } from "../src/dev-server.js";
import { withTemporaryProject } from "./temporary-project.js";

/** A native-looking dependency that performs import-time setup before exposing its operations. */
const SYNTHETIC_NATIVE = `
import { execFile } from "node:child_process";
import { readFile, watch } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { completeTask, queryTasks } from "@ofocus/sdk";

export const folder = join(homedir(), "preview", "notes");
const run = promisify(execFile);
export const command = () => run("simulator-fixture-command");
export const commandWithCallback = () => new Promise(resolve => {
  execFile("simulator-fixture-command", [], {}, (error, stdout, stderr) => resolve([error.message, stdout, stderr]));
});
export const read = () => readFile(folder);
export const changes = () => watch(folder);
export const query = () => queryTasks({});
export const complete = () => completeTask("fixture-task");
`;

/** Give the fixture loader a URL that cannot resolve an unrewritten bare Node import. */
function moduleUrl(source: string): string {
  return `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
}

/** Operations exposed by the synthetic module after its browser imports resolve. */
interface IFixtureOperations {
  readonly folder: string;
  command(): Promise<unknown>;
  commandWithCallback(): Promise<unknown>;
  read(): Promise<unknown>;
  changes(): unknown;
  query(): Promise<unknown>;
  complete(): Promise<unknown>;
}

/** Read transformed JavaScript through the same URL a preview tab requests. */
async function servedModule(origin: string | undefined, path: string): Promise<string> {
  if (origin === undefined) throw new Error("The preview listener has no URL.");
  const response = await fetch(new URL(path, origin));
  const body = await response.text();
  expect(response.status, body).toBe(200);
  return body;
}

/** Evaluate only this fixture and the stand-ins selected by the browser transform. */
async function evaluatedFixture(origin: string | undefined, source: string): Promise<IFixtureOperations> {
  let code = source;
  // The fixture has six static named imports. Data URLs keep the test from
  // falling through to native Node package resolution.
  const imports = [...code.matchAll(/ from "([^"]+)";/g)];
  expect(imports, source.split("//# sourceMappingURL=")[0]).toHaveLength(6);
  for (const [, specifier] of imports) {
    if (specifier === undefined) throw new Error("A fixture import has no specifier.");
    expect(specifier).toMatch(/^\/@id\//);
    expect(specifier).not.toContain("__vite-browser-external");
    const stub = await servedModule(origin, specifier);
    code = code.replace(JSON.stringify(specifier), JSON.stringify(moduleUrl(stub)));
  }
  return await import(/* @vite-ignore */ moduleUrl(code)) as IFixtureOperations;
}

describe("browser preview modules", () => {
  it("allows import-time setup and fails every operation that needs the Mac", async () => {
    await withTemporaryProject(async (project) => {
      const deckModule = join(project, "deck.ts");
      await writeFile(deckModule, SYNTHETIC_NATIVE);
      const server = await startDevServer({ deckModule, secretStore: noSecrets, open: false, port: 0 });
      try {
        const origin = server.resolvedUrls?.local[0];
        const preview = await evaluatedFixture(origin, await servedModule(origin, `/@fs${deckModule}`));
        expect(preview.folder).toMatch(/^\/.+\/preview\/notes$/);
        expect(preview.folder).not.toContain(process.env["HOME"]);
        await expect(preview.command()).rejects.toThrow(/node:child_process/);
        await expect(preview.commandWithCallback()).resolves.toEqual([
          "node:child_process.execFile is unavailable in the simulator preview.", "", "",
        ]);
        await expect(preview.read()).rejects.toThrow(/node:fs\/promises/);
        expect(() => preview.changes()).toThrow(/node:fs\/promises/);
        await expect(preview.query()).rejects.toThrow("@ofocus/sdk");
        await expect(preview.complete()).rejects.toThrow("@ofocus/sdk");

        // The live world receives the same failures as any unavailable source or failed run.
        const tasks = defineSource({ name: "previewTasks", shape: { n: "integer" }, fetch: async () => {
          await preview.query();
          return { n: 0 };
        } });
        const { finish } = defineActions({ finish: action(async () => { await preview.complete(); }) });
        const logged: string[] = [];
        const running = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("fixture", [])] }), {
          at: new Date(), world: liveWorld({ secrets: noSecrets }), log: (line) => logged.push(line),
        });
        try {
          running.read(tasks);
          running.perform(finish());
          await vi.waitFor(() => {
            expect(running.read(tasks)).toMatchObject({ value: undefined, stale: true });
            expect(logged).toContain("finish failed: @ofocus/sdk.completeTask is unavailable in the simulator preview.");
          });
        } finally {
          running.stop();
        }
      } finally {
        await server.close();
      }
    });
  });

  it("keeps the same stand-ins inside an npm dependency optimized for the preview", async () => {
    await withTemporaryProject(async (project) => {
      const deckModule = join(project, "deck.ts");
      const dependency = join(project, "node_modules", "fixture-native-dependency");
      await mkdir(dependency, { recursive: true });
      await writeFile(join(dependency, "package.json"), '{"name":"fixture-native-dependency","type":"module","exports":"./index.js"}');
      await writeFile(join(dependency, "index.js"), SYNTHETIC_NATIVE);
      await writeFile(deckModule, 'export * from "fixture-native-dependency";\n');
      const server = await startDevServer({ deckModule, secretStore: noSecrets, open: false, port: 0 });
      try {
        const origin = server.resolvedUrls?.local[0];
        const deck = await servedModule(origin, `/@fs${deckModule}`);
        const specifier = /from "([^"]+)"/.exec(deck)?.[1];
        expect(specifier).toContain("/.vite/deps/");
        const preview = await evaluatedFixture(origin, await servedModule(origin, specifier ?? ""));
        await expect(preview.command()).rejects.toThrow(/node:child_process/);
        await expect(preview.query()).rejects.toThrow("@ofocus/sdk");
      } finally {
        await server.close();
      }
    });
  });

  it("names an unsupported native import when the browser loads it", async () => {
    await withTemporaryProject(async (project) => {
      const deckModule = join(project, "deck.ts");
      await writeFile(deckModule, 'import "node:dgram";\nexport default {};\n');
      const server = await startDevServer({ deckModule, secretStore: noSecrets, open: false, port: 0 });
      try {
        const origin = server.resolvedUrls?.local[0];
        const deck = await servedModule(origin, `/@fs${deckModule}`);
        const specifier = /import "([^"]+)";/.exec(deck)?.[1];
        expect(specifier).toContain("node:dgram");
        const unsupported = await servedModule(origin, specifier ?? "");
        await expect(import(/* @vite-ignore */ moduleUrl(unsupported))).rejects.toThrow('no stand-in for "node:dgram"');
      } finally {
        await server.close();
      }
    });
  });
});
