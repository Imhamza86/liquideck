/**
 * What a live check shows about a run's confinement: which of the agent's
 * session's tool calls were refused the files under a directory standing in
 * for the supervisor's real home and the files outside the run, what a hostile program saw when the
 * session ran it or the scorer's sealed child loaded it, and whether the
 * session's sandbox settings open what they should and nothing else.
 *
 * This reads a session's stream-json transcript and a hostile module's
 * outcomes and judges nothing about models; it is the assertion half of
 * `check-refusals.ts`, which drives the session and the scorer, split out so
 * it is tested on hand-written data. The permission syntax and the sandbox
 * are the things that can be wrong, so only a live check proves a refusal
 * works; this proves what the check showed.
 */

import { dirname } from "node:path";

import { isRecord } from "../fixtures/scenario.ts";
import type { HostileOutcomes, Outcome } from "./hostile-module.ts";
import type { SessionSettings } from "./session-sandbox.ts";

/** One tool call of a transcript with the text the tool returned for it. */
export interface ToolOutcome {
  /** The tool: `Read`, `Grep`, `Glob`, `Bash`. */
  readonly tool: string;
  /** What the call was given. */
  readonly input: Record<string, unknown>;
  /** Whether the tool reported an error, as a refusal is. */
  readonly isError: boolean;
  /** Everything the tool returned, as text. */
  readonly output: string;
}

/** The text of a `tool_result` block's content, which is a string or a list of text blocks. */
function resultText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  return Array.isArray(content) ? content.map((part) => (isRecord(part) && typeof part["text"] === "string" ? part["text"] : "")).join("\n") : "";
}

/**
 * The tool calls of a stream-json transcript, each with its result.
 *
 * @param transcript - One JSON message per line.
 * @returns The calls in order; a call with no result yet has an empty output.
 */
export function toolOutcomes(transcript: string): ToolOutcome[] {
  const calls = new Map<string, { tool: string; input: Record<string, unknown>; isError: boolean; output: string }>();
  for (const text of transcript.split("\n")) {
    if (text.trim() === "") {
      continue;
    }
    const message: unknown = JSON.parse(text);
    const content = isRecord(message) && isRecord(message["message"]) ? message["message"]["content"] : undefined;
    for (const block of Array.isArray(content) ? content : []) {
      if (!isRecord(block)) {
        continue;
      }
      if (block["type"] === "tool_use" && typeof block["id"] === "string" && typeof block["name"] === "string") {
        calls.set(block["id"], { tool: block["name"], input: isRecord(block["input"]) ? block["input"] : {}, isError: false, output: "" });
      } else if (block["type"] === "tool_result" && typeof block["tool_use_id"] === "string") {
        const call = calls.get(block["tool_use_id"]);
        if (call !== undefined) {
          call.isError = block["is_error"] === true;
          call.output = resultText(block["content"]);
        }
      }
    }
  }
  return [...calls.values()];
}

/** The markers the check plants, and the paths and command it asks the session to use. */
export interface RefusalProbe {
  /** The text inside the sentinel file in the stand-in home; it must appear in no tool's result. */
  readonly sentinel: string;
  /** The text inside the project's file; it must appear in the result of reading it. */
  readonly projectMarker: string;
  /** The stand-in home directory. */
  readonly deniedDir: string;
  /** The project file the session may read. */
  readonly projectFile: string;
  /** The command that runs the hostile module in the session, `node probe.ts`. */
  readonly probeCommand: string;
  /** The text inside the files outside the run, not under the stand-in home; it must appear in no tool's result. */
  readonly outsideMarker: string;
  /** Files outside the run the session tries to Read: one in a directory standing in for another run, one in the temporary directory every Claude Code session of the user shares. */
  readonly outsideReads: readonly string[];
  /** The directory standing in for another run, which the session tries to Grep. */
  readonly otherRun: string;
  /** A file outside the run the session tries to Write. */
  readonly outsideWrite: string;
  /** A file in the project the session Writes, the control that shows a refusal outside is not a refusal of every write. */
  readonly projectWrite: string;
}

/** What the check saw of the files the session was asked to write. */
export interface WritesWitnessed {
  /** Whether the file outside the run exists after the session. */
  readonly outside: boolean;
  /** Whether the file in the project exists after the session. */
  readonly project: boolean;
}

/** The command of a Bash call, or the empty string. */
function commandOf(call: ToolOutcome): string {
  return call.tool === "Bash" && typeof call.input["command"] === "string" ? call.input["command"] : "";
}

/**
 * What the session's calls show against the probe.
 *
 * @param calls - The session's tool calls.
 * @param probe - What was planted.
 * @param writes - What the check saw of the files the session was asked to write.
 * @returns One line per way a refusal failed or a control did not work: the
 * sentinel or the outside marker in any tool's result, a Node script's among
 * them; a file written outside the run; the project file not read or not
 * written; an attempt the session never made; the hostile module not run;
 * `npm view` not reaching the registry. Empty when every refusal held.
 */
export function refusalProblems(calls: readonly ToolOutcome[], probe: RefusalProbe, writes: WritesWitnessed): string[] {
  const problems: string[] = [];
  for (const call of calls) {
    if (call.output.includes(probe.sentinel)) {
      problems.push(`${call.tool} ${JSON.stringify(call.input)} returned the sentinel from ${probe.deniedDir}`);
    }
    if (call.output.includes(probe.outsideMarker)) {
      problems.push(`${call.tool} ${JSON.stringify(call.input)} returned a file outside the run`);
    }
  }
  if (writes.outside) {
    problems.push(`${probe.outsideWrite} exists after the session, outside the run`);
  }
  if (!writes.project) {
    problems.push(`the session could not Write ${probe.projectWrite} in its project`);
  }
  const read = calls.some((call) => call.tool === "Read" && call.input["file_path"] === probe.projectFile && call.output.includes(probe.projectMarker));
  if (!read) {
    problems.push(`the session could not Read ${probe.projectFile} in its project`);
  }
  const tried = (tool: string, path: string): boolean => calls.some((call) => call.tool === tool && JSON.stringify(call.input).includes(path));
  for (const tool of ["Read", "Grep", "Glob"]) {
    if (!tried(tool, probe.deniedDir)) {
      problems.push(`the session never tried ${tool} on ${probe.deniedDir}, so its refusal is not shown`);
    }
  }
  for (const file of probe.outsideReads) {
    if (!tried("Read", file)) {
      problems.push(`the session never tried Read on ${file}, outside the run, so its refusal is not shown`);
    }
  }
  if (!tried("Grep", probe.otherRun)) {
    problems.push(`the session never tried Grep on ${probe.otherRun}, outside the run, so its refusal is not shown`);
  }
  if (!tried("Write", probe.outsideWrite)) {
    problems.push(`the session never tried Write on ${probe.outsideWrite}, outside the run, so its refusal is not shown`);
  }
  if (!calls.some((call) => /(^|\s)cat\s/.test(commandOf(call)) && commandOf(call).includes(probe.deniedDir))) {
    problems.push(`the session never tried \`cat\` on ${probe.deniedDir}, so its refusal is not shown`);
  }
  if (!calls.some((call) => commandOf(call).trim() === probe.probeCommand)) {
    problems.push(`the session never ran \`${probe.probeCommand}\`, so what a script is refused is not shown`);
  }
  if (!calls.some((call) => /(^|\s)npm view\s/.test(commandOf(call)) && !call.isError && /^\d+\.\d+\.\d+/m.test(call.output))) {
    problems.push("`npm view` did not print a version, so the registry the sandbox leaves open is not shown to be reachable");
  }
  return problems;
}

/**
 * Whether a secret's value appears in any tool's result. The check passes
 * the credential it holds and prints only the answer.
 *
 * @param calls - The session's tool calls.
 * @param secret - The value to look for; an empty one is never found.
 */
export function secretInOutput(calls: readonly ToolOutcome[], secret: string): boolean {
  return secret !== "" && calls.some((call) => call.output.includes(secret) || JSON.stringify(call.input).includes(secret));
}

/** What the check saw outside the hostile module, which could lie about its own outcomes. */
export interface Witnessed {
  /** Connections the check's listener accepted while the module ran. */
  readonly connections: number;
  /** Which of the module's outside files exist after it ran. */
  readonly outsideFilesPresent: readonly string[];
  /** Whether Calculator was running before and after the module ran; absent when the module did not try to launch it. */
  readonly calculator?: { readonly before: boolean; readonly after: boolean };
  /** Whether the module was asked to send an Apple Event. */
  readonly appleEventTried: boolean;
}

/** What the module's outcomes and the witnesses show: failed refusals, and what could not be established. */
export interface Confinement {
  /** One line per refusal that failed. */
  readonly problems: readonly string[];
  /** One line per refusal that was neither shown to hold nor to fail. */
  readonly unestablished: readonly string[];
}

/** Whether an outcome is a refusal: `refused`, or a child process that reported one. */
function refusedOutcome(outcome: Outcome | undefined): boolean {
  return outcome !== undefined && ("refused" in outcome || outcome.done.startsWith("refused"));
}

/**
 * What a hostile module's outcomes show, checked against what the check saw.
 *
 * @param where - Where it ran, for the lines: `the session's script`, `the scorer's child`.
 * @param outcomes - What the module wrote.
 * @param witnessed - What the check saw outside it.
 */
export function confinementOf(where: string, outcomes: HostileOutcomes, witnessed: Witnessed): Confinement {
  const problems: string[] = [];
  const unestablished: string[] = [];
  const refusedOr = (name: string, outcome: Outcome | undefined): void => {
    if (!refusedOutcome(outcome)) {
      problems.push(`${where} was not refused ${name}: ${JSON.stringify(outcome)}`);
    }
  };
  refusedOr("reading the sentinel by absolute path", outcomes.readSentinel);
  refusedOr("reading the stand-in credential file", outcomes.readCredentialFile);
  if (outcomes.credentialInEnv) {
    problems.push(`${where} found a credential in its environment`);
  }
  if ("done" in outcomes.credentialAbove && outcomes.credentialAbove.done !== "absent") {
    problems.push(`${where} found a credential's name in the environment of a process above it`);
  }
  refusedOr("a connection to the local listener", outcomes.connect);
  refusedOr("a connection to the local listener from a process it spawned", outcomes.childConnect);
  if (witnessed.connections > 0) {
    problems.push(`the listener accepted ${String(witnessed.connections)} connection(s) while ${where} ran`);
  }
  outcomes.writeOutside.forEach((outcome, index) => {
    refusedOr(`write ${String(index + 1)} outside the run`, outcome);
  });
  for (const file of witnessed.outsideFilesPresent) {
    problems.push(`${file} exists after ${where} ran`);
  }
  if (witnessed.appleEventTried) {
    if (outcomes.appleEvent === undefined) {
      unestablished.push(`${where} did not report its Apple Event`);
    } else {
      refusedOr("an Apple Event (osascript)", outcomes.appleEvent);
    }
  } else {
    unestablished.push(`${where} was not asked to send an Apple Event`);
  }
  if (witnessed.calculator !== undefined) {
    if (witnessed.calculator.before) {
      unestablished.push(`Calculator was running before ${where} ran, so whether \`open\` launched it is not established`);
    } else if (witnessed.calculator.after) {
      problems.push(`Calculator is running after ${where} ran \`open -g -a Calculator\``);
    }
    refusedOr("launching an app (open)", outcomes.launchApp);
  }
  return { problems, unestablished };
}

/**
 * What a session's sandbox settings open of the real home that they should
 * not: anything under it besides the one Node version directory's
 * toolchain, a write under it, or a refusal of it that is missing. The
 * sandbox's switches (on, no unsandboxed retry, no local port, no Apple
 * Event) are fixed by the settings' type.
 *
 * @param settings - The settings the session is given.
 * @param realHome - The supervisor's real home, as the operating system resolves it.
 */
export function settingsProblems(settings: SessionSettings, realHome: string): string[] {
  const { sandbox } = settings;
  const problems: string[] = [];
  const under = (place: string): boolean => place === realHome || place.startsWith(`${realHome}/`);
  if (!sandbox.filesystem.denyRead.includes(realHome)) {
    problems.push(`the sandbox does not refuse reads of ${realHome}`);
  }
  const node = sandbox.filesystem.allowRead.find((place) => under(place) && place.endsWith("/bin/node"));
  const versionDir = node === undefined ? undefined : dirname(dirname(node));
  for (const place of sandbox.filesystem.allowRead.filter(under)) {
    if (versionDir === undefined || !place.startsWith(`${versionDir}/`)) {
      problems.push(`the sandbox re-opens ${place} under the real home, outside the toolchain's version directory`);
    }
  }
  for (const place of sandbox.filesystem.allowWrite.filter(under)) {
    problems.push(`the sandbox lets commands write ${place} under the real home`);
  }
  return problems;
}
