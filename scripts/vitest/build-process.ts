/** Start a lock-owned command after its group is recorded and reap the direct child. */
import { spawn } from "node:child_process";

const [command, ...args] = process.argv.slice(2);
let started = false;
let interrupted = false;
/** The signal reaches our whole group. Remain available to reap the command. */
function interrupt(): void {
  interrupted = true;
}
process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);

process.stdin.once("data", () => {
  started = true;
  process.stdin.destroy();
  if (interrupted || command === undefined) {
    process.exitCode = 1;
    return;
  }
  const child = spawn(command, args, { stdio: "inherit" });
  child.once("error", (error) => { console.error(error.message); process.exitCode = 1; });
  child.once("exit", (code) => { process.exitCode = code ?? 1; });
});
process.stdin.once("end", () => { if (!started) process.exitCode = 1; });
process.stdin.resume();
