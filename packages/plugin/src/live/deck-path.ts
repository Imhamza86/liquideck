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
import { join } from "node:path";

/** The directories the app itself provides. They come first, so a system binary wins over a same-named user one. */
const SYSTEM_DIRECTORIES: readonly string[] = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];

/**
 * The user tool directories for a home directory, in search order: Homebrew,
 * the traditional local prefix, then the user's own `~/.local/bin` and
 * `~/.cargo/bin`.
 *
 * @internal
 */
export function userToolDirectories(home: string): readonly string[] {
  return ["/opt/homebrew/bin", "/usr/local/bin", join(home, ".local/bin"), join(home, ".cargo/bin")];
}

/**
 * The `PATH` value a deck receives.
 *
 * @param home - The user's home directory, already resolved.
 * @param toolDirectories - Replaces the user tool directories; only tests pass it.
 * @internal
 */
export function deckPath(home: string, toolDirectories: readonly string[] = userToolDirectories(home)): string {
  return [...SYSTEM_DIRECTORIES, ...toolDirectories].join(":");
}

/**
 * The environment for a deck worker: the given environment (the app's own
 * when absent) with `PATH` replaced by the deck's, and `HOME` resolved at
 * runtime.
 *
 * @internal
 */
export function deckEnvironment(base: NodeJS.ProcessEnv | undefined, toolDirectories?: readonly string[]): NodeJS.ProcessEnv {
  const env = base ?? process.env;
  return { ...env, PATH: deckPath(env["HOME"] ?? homedir(), toolDirectories) };
}
