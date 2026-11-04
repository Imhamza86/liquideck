/**
 * Opening: the two actions the framework ships ready-made, because a key
 * that opens a URL or an app is one of the commonest things a deck does.
 * They are actions like any other, made by `defineActions` in a group of
 * their own, so a press returns them, a test deck records them by name and
 * payload without running them, and a failed run reaches the deck's log.
 *
 * They are for macOS, as the deck is. A run asks `/usr/bin/open` (Launch
 * Services) to open the URL or the app; it starts no shell, and the URL or
 * bundle id is checked first and handed over as one argument, so a value
 * that came from data can never become a command or an option.
 *
 * `node:child_process` is imported when a run starts, not when the module
 * loads, so the package still loads where there is no Node, such as the
 * simulator's page; a run there fails, and the failure is logged.
 */
import { action, defineActions, type Action } from "./actions.js";

/** The program that opens: macOS's `open`, by absolute path, since the plugin's PATH is minimal. */
const OPEN = "/usr/bin/open";

/**
 * A bundle identifier: reverse-DNS labels of letters, digits and hyphens,
 * each starting with a letter or digit, at least two of them.
 */
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/;

/**
 * Run `/usr/bin/open` with these arguments, with no shell.
 *
 * @param args - The arguments, each already checked.
 * @param signal - Aborts the run when it is superseded or the deck stops.
 * @param what - What is being opened, as the failure names it.
 * @returns Resolves when `open` exits 0; rejects with what it said otherwise.
 */
async function runOpen(args: readonly string[], signal: AbortSignal, what: string): Promise<void> {
  const { execFile } = await import("node:child_process");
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
  openApp: action(async (bundleId: string, { signal }) => {
    if (!BUNDLE_ID.test(bundleId)) throw new TypeError(`${JSON.stringify(bundleId)} is not a bundle id, such as "com.omnigroup.OmniFocus4".`);
    await runOpen(["-b", bundleId], signal, bundleId);
  }),
});

/**
 * Open a URL on the Mac, in the app that handles its scheme: a web page in
 * the browser, `omnifocus:///forecast` in OmniFocus. An action like any
 * other, fired as `{ action: "openUrl", payload: url }`; a press returns it.
 *
 * The run hands the URL to `/usr/bin/open` as one argument, with no shell,
 * after parsing it: it must be an absolute URL with a scheme, and not a
 * `file:` URL, since opening a file can run it. It opens the URL as
 * parsed, so a space in the path is sent as `%20`. The run fails, and the
 * deck logs `openUrl failed: …`, when the URL is refused or macOS cannot
 * open it, such as when no app handles its scheme. Build a URL from data
 * with `encodeURIComponent` around each value.
 *
 * macOS only, as the deck is.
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

/**
 * Open an app on the Mac by its bundle id, starting it if it is not
 * running and bringing it to the front: `open -b`. An action like any
 * other, fired as `{ action: "openApp", payload: bundleId }`; a press
 * returns it.
 *
 * A bundle id is letters, digits and hyphens in dot-separated labels, such
 * as `com.omnigroup.OmniFocus4`; anything else is refused before `open`
 * runs, and nothing passes through a shell. The run fails, and the deck
 * logs `openApp failed: …`, when the id is refused or no installed app has
 * it. To open an app on a particular place in it, use {@link openUrl} with
 * the app's URL scheme.
 *
 * macOS only, as the deck is.
 *
 * @example
 * ```ts
 * // A launcher's tap.
 * tap: openApp("com.mitchellh.ghostty"),
 * ```
 *
 * @public
 */
export const openApp: Action<string> = opening.openApp;
