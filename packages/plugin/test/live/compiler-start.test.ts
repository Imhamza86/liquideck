/** Loading the command and host dependencies must not initialize the build-time compiler. */
import { spawn } from "node:child_process";
import { expect, it } from "vitest";
import { useTemporaryHome } from "../temporary-home.js";

useTemporaryHome();

it("loads the command's build entry and the host without loading TypeScript", async () => {
  const modules = [new URL("../../dist/live/build-deck.js", import.meta.url).href, new URL("../../dist/live/shell.js", import.meta.url).href];
  const script = `import { registerHooks } from 'node:module';
    registerHooks({ resolve(specifier, context, nextResolve) {
      if (specifier === 'typescript') throw new Error('A compiler was loaded before a build');
      return nextResolve(specifier, context);
    } });
    for (const entry of ${JSON.stringify(modules)}) await import(entry);`;
  const result = await new Promise<{ readonly code: number | null; readonly error: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "--eval", script], { env: { HOME: process.env["HOME"], PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, timeout: 10_000 });
    let error = "";
    child.stderr.on("data", (data: Buffer) => { error += data.toString(); });
    child.once("error", reject);
    child.once("close", code => { resolve({ code, error }); });
  });
  expect(result, "Only an actual deck build may load the compiler").toEqual({ code: 0, error: "" });
});
