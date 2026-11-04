/**
 * Opening a URL: the action the framework ships ready-made, because a key
 * that opens something is one of the commonest things a deck does. It is
 * an action like any other, made by `defineActions` in a group of its own,
 * so calling it makes a `Do` a press returns, a test deck records it by
 * name and payload without running it, and a failed run reaches the deck's
 * log.
 *
 * It is for macOS, as the deck is. A run asks `/usr/bin/open` (Launch
 * Services) to open the URL; it starts no shell, and the URL is checked
 * first and handed over as one argument, so a value that came from data can
 * never become a command or an option.
 *
 * `node:child_process` is imported when a run starts, not when the module
 * loads, so the package still loads where there is no Node, such as the
 * simulator's page; a run there opens nothing and fails, and the failure is
 * logged.
 */
import { action, defineActions, type Action } from "./actions.js";

/** The program that opens: macOS's `open`, by absolute path, since the plugin's PATH is minimal. */
const OPEN = "/usr/bin/open";

/** Why a run opened nothing where there is no process to run `open` with. */
const NO_PROCESS = "there is no process to open it with here (the simulator's page runs no process), so nothing was opened";

/** `execFile` from `node:child_process`, or `undefined` where the module has none, as in a browser. */
async function loadExecFile(): Promise<typeof import("node:child_process").execFile | undefined> {
  try {
    const loaded: Partial<typeof import("node:child_process")> = await import("node:child_process");
    return typeof loaded.execFile === "function" ? loaded.execFile : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Run `/usr/bin/open` with these arguments, with no shell.
 *
 * @param args - The arguments, each already checked.
 * @param signal - Aborts the run when it is superseded or the deck stops.
 * @param what - What is being opened, as the failure names it.
 * @returns Resolves when `open` exits 0; rejects with what it said
 * otherwise, and at once where there is no process to run it with.
 */
async function runOpen(args: readonly string[], signal: AbortSignal, what: string): Promise<void> {
  const execFile = await loadExecFile();
  if (execFile === undefined) throw new Error(`could not open ${what}: ${NO_PROCESS}.`);
  await new Promise<void>((resolve, reject) => {
    execFile(OPEN, args, { signal }, (error, _stdout, stderr) => {
      if (error === null) {
        resolve();
        return;
      }
      const said = stderr.trim();
      reject(new Error(`macOS could not open ${what}: ${said === "" ? error.message : said}`));
    });
  });
}

/** The URL as `open` is handed it: parsed, never a file, never something `open` could read as an option. */
function checkedUrl(url: string): string {
  // `new URL`, not `URL.parse`: the run must refuse the same way in every runtime core loads in, older browsers too.
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new TypeError(`${JSON.stringify(url)} is not a URL with a scheme, such as "omnifocus:///forecast".`);
  }
  if (parsed.protocol === "file:") throw new TypeError(`${JSON.stringify(url)} is a file URL; opening a file could run it, so openUrl opens no file.`);
  return parsed.href;
}

const opening = defineActions({
  openUrl: action(async (url: string, { signal }) => {
    const href = checkedUrl(url);
    await runOpen([href], signal, href);
  }),
});

/**
 * An action that opens a URL on the Mac, in the app that handles its
 * scheme: a web page in the browser, `omnifocus:///forecast` in OmniFocus.
 * `openUrl(url)` returns a `Do`, which a press returns, as with any other
 * action; it is fired as `{ action: "openUrl", payload: url }`.
 *
 * The run hands the URL to `/usr/bin/open` as one argument, with no shell,
 * after parsing it: it must be an absolute URL with a scheme, and not a
 * `file:` URL, since opening a file can run it. It opens the URL as
 * parsed, so a space in the path is sent as `%20`. The run fails, and the
 * deck logs `openUrl failed: …`, when the URL is refused or macOS cannot
 * open it, such as when no app handles its scheme. Build a URL from data
 * with `encodeURIComponent` around each value.
 *
 * macOS only, as the deck is. In the simulator nothing opens: the run
 * fails and the deck logs `openUrl failed: …`, in the browser's console.
 * On the test deck nothing runs: the press is recorded in `fired`.
 *
 * Actions are told apart by name, so a deck that defines its own action
 * named `openUrl` gets two actions a test cannot tell apart: `fired` names
 * both `openUrl`, `failRun(openUrl, …)` fails the oldest open run of
 * either, and the deck's log names both `openUrl`. Each still runs as it
 * was written. Give a deck's own action another name.
 *
 * @example
 * ```ts
 * // A ring's hold: OmniFocus's Forecast.
 * hold: openUrl("omnifocus:///forecast"),
 * // A task's Open key: the task, by the id in the data.
 * tap: openUrl(`omnifocus:///task/${encodeURIComponent(task.id)}`),
 * ```
 *
 * @public
 */
export const openUrl: Action<string> = opening.openUrl;
