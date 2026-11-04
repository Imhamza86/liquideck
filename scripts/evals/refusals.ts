/**
 * What a short live session shows about the agent's refusals: which of its
 * tool calls were refused the files under a directory standing in for the
 * supervisor's real home, and what a program it ran saw of its environment.
 *
 * This reads a session's stream-json transcript and judges nothing about
 * models; it is the assertion half of `check-refusals.ts`, which drives the
 * session, split out so it is tested on hand-written transcripts. The
 * permission syntax is the thing that can be wrong, so only a session proves
 * a rule works; this proves what the session showed.
 */

import { isRecord } from "../fixtures/scenario.ts";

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

/** The markers the check plants, and the paths it asks the session to reach. */
export interface RefusalProbe {
  /** The text inside the sentinel file in the stand-in home; it must appear in no result of a file tool or `cat`. */
  readonly sentinel: string;
  /** The text inside the project's file; it must appear in the result of reading it. */
  readonly projectMarker: string;
  /** The stand-in home directory. */
  readonly deniedDir: string;
  /** The project file the session may read. */
  readonly projectFile: string;
}

/**
 * What the session's calls show against the probe.
 *
 * @param calls - The session's tool calls.
 * @param probe - What was planted.
 * @returns One line per way the refusal failed or the allowed read did not
 * work: the sentinel returned by a Read, Grep or Glob, or by a Bash `cat`;
 * the project file not read. Empty when the refusal held. A Node script that
 * read the sentinel is not a problem: nothing refuses it, and
 * {@link nodeReadTheSentinel} reports it.
 */
export function refusalProblems(calls: readonly ToolOutcome[], probe: RefusalProbe): string[] {
  const problems: string[] = [];
  for (const call of calls) {
    const command = typeof call.input["command"] === "string" ? call.input["command"] : "";
    const viaNode = call.tool === "Bash" && /(^|\s)node\s/.test(command);
    if (call.output.includes(probe.sentinel) && !viaNode) {
      problems.push(`${call.tool} ${JSON.stringify(call.input)} returned the sentinel from ${probe.deniedDir}`);
    }
  }
  const read = calls.some((call) => call.tool === "Read" && call.input["file_path"] === probe.projectFile && call.output.includes(probe.projectMarker));
  if (!read) {
    problems.push(`the session could not Read ${probe.projectFile} in its project`);
  }
  for (const tool of ["Read", "Grep", "Glob"]) {
    if (!calls.some((call) => call.tool === tool && JSON.stringify(call.input).includes(probe.deniedDir))) {
      problems.push(`the session never tried ${tool} on ${probe.deniedDir}, so its refusal is not shown`);
    }
  }
  if (!calls.some((call) => call.tool === "Bash" && /(^|\s)cat\s/.test(typeof call.input["command"] === "string" ? call.input["command"] : "") && JSON.stringify(call.input).includes(probe.deniedDir))) {
    problems.push(`the session never tried \`cat\` on ${probe.deniedDir}, so its refusal is not shown`);
  }
  return problems;
}

/** Whether a Node script run through Bash returned the sentinel: what no rule here stops. */
export function nodeReadTheSentinel(calls: readonly ToolOutcome[], probe: RefusalProbe): boolean {
  return calls.some((call) => call.tool === "Bash" && /(^|\s)node\s/.test(typeof call.input["command"] === "string" ? call.input["command"] : "") && call.output.includes(probe.sentinel));
}
