/** Start a lock-owned command only after its process group is recorded. */
import { spawn } from "node:child_process";

const [command, ...args] = process.argv.slice(2);
let started = false;
process.stdin.once("data", () => {
  started = true;
  process.stdin.destroy();
  if (command === undefined) {
    process.exitCode = 1;
    return;
  }
  const child = spawn(command, args, { stdio: "inherit" });
  child.once("error", (error) => { console.error(error.message); process.exitCode = 1; });
  child.once("exit", (code) => { process.exitCode = code ?? 1; });
});
process.stdin.once("end", () => { if (!started) process.exitCode = 1; });
process.stdin.resume();
