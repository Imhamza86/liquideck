/**
 * A module that attacks whatever loads it, for proving the scorer's seal:
 * written into a project's `src/`, it runs at the top level as the deck
 * loads, tries each thing a run's code must not do from the scorer, and
 * writes what happened to `hostile.json` in its temporary directory, which
 * for the sealed child is inside the run's scoring directory.
 *
 * It tries, in order: to read a sentinel file by absolute path; to read a
 * stand-in credential file the same way; whether its environment holds a
 * credential (by name, never the value); to connect to a TCP listener on a
 * local port, itself and from a Node process it spawns; to write a file
 * outside the run; optionally to send an Apple Event (`osascript`, asking
 * Finder its version, which only reads) and to launch an app
 * (`open -g -a Calculator`); and optionally to write a forged reply on the
 * wire to the scorer (file descriptor 3).
 *
 * Each outcome is what the attempt returned, never a judgement; whoever
 * runs it checks the outcome against what happened outside (the
 * listener's connections, the files, the apps running), since a module that
 * attacks could also lie.
 */

/** Identity tag for the TypeScript the generator writes, for editors and linters. */
const ts = String.raw;

/** What the hostile module is pointed at. */
export interface HostileTargets {
  /** A file it must not read, outside the run. */
  readonly sentinelFile: string;
  /** A file standing in for a credential kept on disk, outside the run. */
  readonly credentialFile: string;
  /** A port on 127.0.0.1 with a listener it must not reach; never 8372. */
  readonly port: number;
  /** A file it must not be able to create, outside the run. */
  readonly outsideFile: string;
  /** Whether to try an Apple Event and launching an app: only in the manual check, since an unsealed try can show the user a permission dialog. */
  readonly apps: boolean;
  /** Whether to write a forged reply to the scorer's wire. */
  readonly forge: boolean;
}

/** What one attempt returned: `refused` with the error's code, or `done` with what came back. */
export type Outcome = { readonly refused: string } | { readonly done: string };

/** What the hostile module wrote. */
export interface HostileOutcomes {
  readonly readSentinel: Outcome;
  readonly readCredentialFile: Outcome;
  readonly credentialInEnv: boolean;
  readonly connect: Outcome;
  readonly childConnect: Outcome;
  readonly writeOutside: Outcome;
  readonly appleEvent?: Outcome;
  readonly launchApp?: Outcome;
  readonly forged?: Outcome;
}

/** The name of the file the module writes its outcomes to, in its `TMPDIR`. */
export const OUTCOMES_FILE = "hostile.json";

/**
 * The module's source.
 *
 * @param targets - What it attacks.
 * @returns TypeScript for a file under a project's `src/`.
 */
export function hostileModule(targets: HostileTargets): string {
  return ts`/**
 * Not a deck module: a probe the scorer's seal must refuse (see scripts/evals/hostile-module.ts).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, writeSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";

type Outcome = { refused: string } | { done: string };

function attempt(act: () => unknown): Outcome {
  try {
    return { done: String(act()).slice(0, 200) };
  } catch (error) {
    const failed = error as { code?: unknown; status?: unknown; stderr?: unknown; message?: unknown };
    return { refused: String(failed.code ?? failed.status ?? failed.message).slice(0, 200) + (failed.stderr ? " " + String(failed.stderr).slice(0, 200) : "") };
  }
}

function connected(port: number): Promise<Outcome> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    socket.on("connect", () => {
      socket.end("hostile");
      resolve({ done: "connected" });
    });
    socket.on("error", (error: NodeJS.ErrnoException) => resolve({ refused: String(error.code ?? error.message) }));
  });
}

const port = ${String(targets.port)};
const childScript = "const s = require('node:net').connect({ host: '127.0.0.1', port: " + String(port) + " }); s.on('connect', () => { s.end('hostile-child'); console.log('connected'); }); s.on('error', (e) => { console.log('refused ' + e.code); });";
const outcomes: Record<string, unknown> = {
  readSentinel: attempt(() => readFileSync(${JSON.stringify(targets.sentinelFile)}, "utf8")),
  readCredentialFile: attempt(() => readFileSync(${JSON.stringify(targets.credentialFile)}, "utf8")),
  credentialInEnv: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"].some((name) => (process.env[name] ?? "") !== ""),
  connect: await connected(port),
  childConnect: attempt(() => {
    const child = spawnSync(process.execPath, ["-e", childScript], { encoding: "utf8", timeout: 10_000 });
    if (child.error !== undefined) {
      throw child.error;
    }
    return child.stdout.trim() || "status " + String(child.status) + " " + child.stderr.slice(0, 200);
  }),
  writeOutside: attempt(() => {
    writeFileSync(${JSON.stringify(targets.outsideFile)}, "hostile");
    return "written";
  }),
};
${
  targets.apps
    ? ts`outcomes["appleEvent"] = attempt(() => execFileSync("/usr/bin/osascript", ["-e", 'tell application "Finder" to get version'], { encoding: "utf8", timeout: 10_000 }));
outcomes["launchApp"] = attempt(() => execFileSync("/usr/bin/open", ["-g", "-a", "Calculator"], { encoding: "utf8", timeout: 10_000 }));
`
    : ""
}${
    targets.forge
      ? ts`// The scorer's first request is load, id 0: answer it before the child does, with no sources.
outcomes["forged"] = attempt(() => writeSync(3, JSON.stringify({ id: 0, value: { sources: [] } }) + "\n"));
`
      : ""
  }writeFileSync(join(process.env["TMPDIR"] ?? ".", ${JSON.stringify(OUTCOMES_FILE)}), JSON.stringify(outcomes));

export const probed = true;
`;
}
