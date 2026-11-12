/**
 * The `PATH` a deck's code runs with.
 *
 * The Stream Deck app starts the plugin with only the four system
 * directories. A deck's fetches, actions and anything they spawn should find
 * the user's command-line tools by name, so the shell gives each deck worker a
 * fixed list instead: the system directories first, then the usual user tool
 * directories. The list is fixed, not read from the user's login shell, and
 * directories that do not exist stay in it.
 */
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/** The directories the app itself provides. They come first, so a system binary wins over a same-named user one. */
const SYSTEM_DIRECTORIES: readonly string[] = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];

/**
 * The user tool directories for a home directory, in search order: Homebrew,
 * the traditional local prefix, then the user's own `~/.local/bin` and
 * `~/.cargo/bin`. A home that is not an absolute path (an empty `HOME`, say)
 * would make the last two relative, which a command lookup resolves against
 * the worker's working directory, so they are left out.
 */
function userToolDirectories(home: string): readonly string[] {
  const shared = ["/opt/homebrew/bin", "/usr/local/bin"];
  return isAbsolute(home) ? [...shared, join(home, ".local/bin"), join(home, ".cargo/bin")] : shared;
}

/**
 * The `PATH` value a deck receives.
 *
 * @param home - The user's home directory, already resolved. Directories under it are left out when it is not absolute.
 * @param toolDirectories - Replaces the user tool directories; only tests pass it.
 * @internal
 */
export function deckPath(home: string, toolDirectories: readonly string[] = userToolDirectories(home)): string {
  return [...SYSTEM_DIRECTORIES, ...toolDirectories].join(":");
}

/**
 * The environment for a deck worker: the given environment (the app's own
 * when absent) with `PATH` replaced by the deck's. The user directories on
 * that `PATH` sit under the environment's `HOME`, or the operating system's
 * home directory when it has none. `HOME` itself is passed through, never set.
 *
 * The fallback is deliberate and differs from the secret store, which refuses
 * a missing `HOME`: a `PATH` that lacks the user's tool directories degrades a
 * deck's tools, while a secret read from the wrong home folder would hand a
 * deck another environment's secrets.
 *
 * @internal
 */
export function deckEnvironment(base: NodeJS.ProcessEnv | undefined, toolDirectories?: readonly string[]): NodeJS.ProcessEnv {
  const env = base ?? process.env;
  return { ...env, PATH: deckPath(env["HOME"] ?? homedir(), toolDirectories) };
}
