/**
 * Store a secret as the user does, for the plugin's tests: the value piped
 * to the `liquideck-secrets set` command, which the package's API does not
 * offer in any other form. The command runs with the bare `PATH` and the
 * home folder it is given, which a test makes a temporary one, so nothing
 * it stores reaches the user's own store. Needs `@liquideck/secrets` built.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The command as this package depends on it. */
const CLI = fileURLToPath(new URL("../node_modules/@liquideck/secrets/dist/cli.js", import.meta.url));

/**
 * Pipe `value` to `liquideck-secrets set <name>` with `home` as the home folder.
 *
 * @param home - The temporary home folder the store is under.
 * @param name - The secret's name.
 * @param value - The value to store.
 * @returns Resolves once stored; rejects with what the command printed when it fails.
 */
export function storeSecret(home: string, name: string, value: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, "set", name], { env: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", HOME: home }, cwd: home });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`liquideck-secrets set ${name} exited ${String(code)}: ${stderr}`));
      }
    });
    child.stdin.end(value);
  });
}
