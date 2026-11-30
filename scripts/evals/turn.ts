/**
 * Command-line entry point for one turn of the user's agent.
 *
 * Usage: `node scripts/evals/turn.ts <run-dir> "<what the user says>"`, or
 * `node scripts/evals/turn.ts <run-dir> --sentence <n>` to send the
 * scenario's `n`th sentence (from 1) word for word, which is how a sentence
 * kept in a file, such as the whole-deck ask, is sent.
 *
 * Sends the line to the agent's session in the run's project (starting the
 * session on the first turn, resuming it after), appends every message to
 * the run's `transcript.jsonl`, records the session's cost so far and the
 * turn's duration in `run.json`, and prints the agent's reply for the
 * supervisor to answer as the persona. The session runs under the run's own configuration
 * directory, on the model the scenario names, so the shell must hold a
 * credential (see `claude.ts`). On the first message the session is checked
 * for anything loaded besides deck-kit and Claude Code's own, and for a model
 * other than the scenario's; if either is found, the turn is stopped before
 * the agent does any work. Its shell commands run in Claude Code's sandbox
 * (see `session-sandbox.ts`); a session whose sandbox cannot start exits
 * before the turn. A successful reply requires a clean child exit, and a
 * reported failure remains the outcome even if later results update its
 * accounting. A result must cover all work in the stream and preserve the
 * session's accumulated cost. Stdout remains in the transcript for diagnosis. A turn starts
 * from the prepared project or a snapshot from the last clean recorded turn.
 * Once a child starts, only clean evidence publication releases its claim on the run.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { isRecord } from "../fixtures/scenario.ts";
import { agentArgs, agentSessionEnv, runClaude, sessionProblems } from "./claude.ts";
import { readRunRecord, runPaths, writeRunRecord } from "./run-dir.ts";
import type { RunPaths, TurnRecord } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";
import { agentSettings, sandboxPlaces } from "./session-sandbox.ts";
import { assertPreparedSubject, assertRecordedSubject, freezeSubject, TURN_RECOVERY, withTurnClaim } from "./subject-end.ts";
import type { TurnClaim } from "./subject-end.ts";

/** The fields of a record that hold a value, so an unknown fact stays absent rather than `undefined`. */
function definedOnly(fields: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

/** Report the command's required arguments with its usage exit status. */
function reportUsage(): void {
  console.error('usage: node scripts/evals/turn.ts <run-dir> "<what the user says>" | --sentence <n, from 1>');
  process.exitCode = 2;
}

/** An admitted turn spends the run on any failure, even when its project appears unchanged. */
function reportFailedTurn(diagnostic: string): void {
  console.error(`${diagnostic}\n${TURN_RECOVERY}`);
  process.exitCode = 1;
}

/** The human-readable result, with the full frame as a fallback diagnostic. */
function resultReply(result: Record<string, unknown>): string {
  return typeof result["result"] === "string" ? result["result"] : JSON.stringify(result);
}

/** Admit against the record read under the claim and release it after clean publication. */
async function runTurn(paths: RunPaths, said: string | undefined, sentence: string | undefined, claim: TurnClaim): Promise<void> {
  const root = new URL("../../", import.meta.url).pathname;
  const record = await readRunRecord(paths);
  const scenario = await readAgentScenario(join(root, "scenarios", record.scenario));
  const line = sentence === undefined ? said : scenario.sentences[Number(sentence) - 1];
  if (line === undefined || line === "") {
    reportUsage();
    return;
  }
  if (record.turns.length === 0 && record.subjectEnd === undefined) {
    await assertPreparedSubject(paths, record);
  } else {
    await assertRecordedSubject(paths, record);
  }
  const { model } = scenario;
  const startedAt = new Date();
  const facts: { sessionId?: string; version?: string; model?: string; problems: string[]; result?: Record<string, unknown>; failure?: Record<string, unknown> } = { problems: [] };
  const env = agentSessionEnv(paths);
  // The temporary root is under /tmp, which the system may have emptied since the run was prepared.
  await mkdir(paths.agentTmp, { recursive: true, mode: 0o700 });
  const settings = agentSettings(await sandboxPlaces(paths));
  const args = agentArgs(paths, model, record.sessionId, settings);
  const output = await runClaude(args, {
    cwd: paths.project,
    env,
    input: line,
    onSpawn: claim.markSpawned,
    onLine: (text) => {
      const message: unknown = text.trim() === "" ? undefined : JSON.parse(text);
      if (!isRecord(message)) {
        return true;
      }
      const type = message["type"];
      const subtype = message["subtype"];
      if (type === "system" && subtype === "init") {
        facts.sessionId = String(message["session_id"]);
        facts.version = String(message["claude_code_version"]);
        facts.model = String(message["model"]);
        facts.problems = sessionProblems(message, model);
        return facts.problems.length === 0;
      }
      if (type === "result") {
        // The latest result carries the final accounting. Only an explicit error can update the failure diagnostic.
        facts.result = message;
        if (message["is_error"] === true) {
          facts.failure = message;
        }
      } else if (type !== "rate_limit_event" && !(type === "system" && subtype === "status")) {
        // Passive status can follow accounting. Further work, including tool and task events,
        // needs a fresh result before the stream can establish a clean turn.
        delete facts.result;
      }
      return true;
    },
  });
  const endedMs = Date.now();
  await appendFile(paths.transcript, output.stdout.endsWith("\n") || output.stdout === "" ? output.stdout : `${output.stdout}\n`);
  const refusal = facts.problems.length === 0 ? undefined : `stopped: the session is not the one the scenario measures:\n${facts.problems.map((problem) => `  ${problem}`).join("\n")}`;
  if (output.streamError !== undefined) {
    const { lineNumber, cause } = output.streamError;
    reportFailedTurn(`the turn failed reading stdout line ${String(lineNumber)}: ${String(cause)}\n${output.stderr}`);
    return;
  }
  if (output.inputError !== undefined) {
    // An incomplete prompt can still have a startup diagnostic on stdout.
    reportFailedTurn([`the turn failed writing its prompt (exit ${String(output.code)}): ${output.inputError}`, refusal ?? output.stdout.trim(), output.stderr].filter(Boolean).join("\n"));
    return;
  }
  if (refusal !== undefined || output.stopRequested === true) {
    reportFailedTurn(refusal ?? `the turn was stopped (exit ${String(output.code)}):\n${output.stderr}`);
    return;
  }
  const { failure, result } = facts;
  const failureDiagnostic = failure === undefined ? undefined : `the turn reported a failure (exit ${String(output.code)}):\n${resultReply(failure)}\n${output.stderr}`;
  // A reported success is provisional until a normal zero exit. An explicit failure can still carry diagnostic accounting.
  if (result === undefined || (failure === undefined && (output.code !== 0 || result["is_error"] !== false))) {
    reportFailedTurn(`the turn ended without a successful result (exit ${String(output.code)}):\n${failureDiagnostic ?? output.stderr}`);
    return;
  }
  const costUsd = result["total_cost_usd"];
  const modelTurns = result["num_turns"];
  if (typeof costUsd !== "number" || !Number.isFinite(costUsd) || costUsd < 0 || typeof modelTurns !== "number" || !Number.isSafeInteger(modelTurns) || modelTurns < 0) {
    const accounting = "the terminal result lacks valid total_cost_usd or num_turns";
    reportFailedTurn(failureDiagnostic === undefined ? `${accounting}:\n${output.stderr}` : `${failureDiagnostic}\n${accounting}`);
    return;
  }
  // The session cannot undo recorded spend, even if an older runner let a later total regress.
  const before = record.turns.reduce((highest, turn) => Math.max(highest, turn.costUsd), 0);
  if (costUsd < before) {
    const accounting = `the terminal result reports cumulative cost US$${String(costUsd)} below the recorded US$${String(before)}`;
    reportFailedTurn(failureDiagnostic === undefined ? `${accounting}:\n${output.stderr}` : `${failureDiagnostic}\n${accounting}`);
    return;
  }
  const turn: TurnRecord = { line, startedAt: startedAt.toISOString(), durationMs: endedMs - startedAt.getTime(), costUsd, modelTurns, isError: failure !== undefined };
  const next = {
    ...record,
    ...definedOnly({ sessionId: record.sessionId ?? facts.sessionId, claudeCodeVersion: record.claudeCodeVersion ?? facts.version, model: record.model ?? facts.model }),
    turns: [...record.turns, turn],
  };
  if (failureDiagnostic !== undefined) {
    await writeRunRecord(paths, next);
    reportFailedTurn(failureDiagnostic);
    return;
  }
  const subjectEnd = await freezeSubject(paths, new Date(endedMs).toISOString());
  const turnNumber = next.turns.length;
  await writeRunRecord(paths, { ...next, subjectEnd: { ...subjectEnd, turnNumber } });
  await claim.release();
  console.log(resultReply(result));
  console.error(
    `turn ${String(turnNumber)}: ${String(turn.modelTurns)} model turns, ${(turn.durationMs / 60_000).toFixed(1)} min, US$${(turn.costUsd - before).toFixed(2)} (US$${turn.costUsd.toFixed(2)} so far)`,
  );
}

const { values, positionals } = parseArgs({ allowPositionals: true, options: { sentence: { type: "string" } } });
const [dir, said] = positionals;
if (dir === undefined || (values.sentence !== undefined && said !== undefined)) {
  reportUsage();
} else {
  const paths = runPaths(dir);
  await withTurnClaim(paths, (claim) => runTurn(paths, said, values.sentence, claim));
}
