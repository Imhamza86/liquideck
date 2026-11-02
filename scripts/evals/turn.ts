/**
 * Command-line entry point for one turn of the user's agent.
 *
 * Usage: `node scripts/evals/turn.ts <run-dir> "<what the user says>"`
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
 * the agent does any work.
 */
import { appendFile } from "node:fs/promises";
import { join } from "node:path";

import { isRecord } from "../fixtures/scenario.ts";
import { agentArgs, runClaude, sessionEnv, sessionProblems } from "./claude.ts";
import { readRunRecord, runPaths, writeRunRecord } from "./run-dir.ts";
import type { TurnRecord } from "./run-dir.ts";
import { readAgentScenario } from "./scenario.ts";

/** The fields of a record that hold a value, so an unknown fact stays absent rather than `undefined`. */
function definedOnly(fields: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

const root = new URL("../../", import.meta.url).pathname;
const [dir, line] = process.argv.slice(2);

if (dir === undefined || line === undefined || line === "") {
  console.error('usage: node scripts/evals/turn.ts <run-dir> "<what the user says>"');
  process.exitCode = 2;
} else {
  const paths = runPaths(dir);
  const record = await readRunRecord(paths);
  const { model } = await readAgentScenario(join(root, "scenarios", record.scenario));
  const startedAt = new Date();
  const facts: { sessionId?: string; version?: string; model?: string; problems: string[]; result?: Record<string, unknown> } = { problems: [] };
  const output = await runClaude(agentArgs(paths, model, record.sessionId), {
    cwd: paths.project,
    env: sessionEnv(paths.agentConfig),
    input: line,
    onLine: (text) => {
      const message: unknown = text.trim() === "" ? undefined : JSON.parse(text);
      if (isRecord(message) && message["type"] === "system" && message["subtype"] === "init") {
        facts.sessionId = String(message["session_id"]);
        facts.version = String(message["claude_code_version"]);
        facts.model = String(message["model"]);
        facts.problems = sessionProblems(message, model);
        return facts.problems.length === 0;
      }
      if (isRecord(message) && message["type"] === "result") {
        facts.result = message;
      }
      return true;
    },
  });
  await appendFile(paths.transcript, output.stdout.endsWith("\n") || output.stdout === "" ? output.stdout : `${output.stdout}\n`);
  if (facts.problems.length > 0) {
    console.error(`stopped: the session is not the one the scenario measures:\n${facts.problems.map((problem) => `  ${problem}`).join("\n")}`);
    process.exitCode = 1;
  } else if (facts.result === undefined) {
    console.error(`the turn ended without a result (exit ${String(output.code)}):\n${output.stderr}`);
    process.exitCode = 1;
  } else {
    const { result } = facts;
    const turn: TurnRecord = {
      line,
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
      costUsd: typeof result["total_cost_usd"] === "number" ? result["total_cost_usd"] : 0,
      modelTurns: typeof result["num_turns"] === "number" ? result["num_turns"] : 0,
      isError: result["is_error"] === true,
    };
    await writeRunRecord(paths, {
      ...record,
      ...definedOnly({ sessionId: record.sessionId ?? facts.sessionId, claudeCodeVersion: record.claudeCodeVersion ?? facts.version, model: record.model ?? facts.model }),
      turns: [...record.turns, turn],
    });
    console.log(typeof result["result"] === "string" ? result["result"] : JSON.stringify(result));
    const before = record.turns.at(-1)?.costUsd ?? 0;
    console.error(
      `turn ${String(record.turns.length + 1)}: ${String(turn.modelTurns)} model turns, ${(turn.durationMs / 60_000).toFixed(1)} min, US$${(turn.costUsd - before).toFixed(2)} (US$${turn.costUsd.toFixed(2)} so far)`,
    );
  }
}
