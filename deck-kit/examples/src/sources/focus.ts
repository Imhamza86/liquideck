/**
 * The focus timer, as data. A running timer is something in the world that
 * must later end, so it lives in the world: starting writes the end time to
 * the timer's record, a file the deck owns, and the source reads the record
 * back. A replug finds the timer where it was, and the key and the dial
 * that show it read the same record, so they cannot disagree.
 *
 * The three actions are one exclusive group: a pause or a reset aborts the
 * start's wait for the end, so the chime comes only from a timer that ran
 * out.
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { action, defineActions, defineSource, type DataOf } from "@liquideck/core";

const run = promisify(execFile);

const RECORD = join(homedir(), ".liquideck", "focus.json");

const record = { "endsAt?": "date", "pausedLeftMs?": "integer" } as const;

/** The timer's record: when a running timer ends, or how long a paused one has left. Neither is a stopped timer. */
export type FocusRecord = DataOf<typeof record>;

async function readRecord(): Promise<FocusRecord> {
  const text = await readFile(RECORD, "utf8").catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return "{}";
    throw error;
  });
  const saved = JSON.parse(text) as { readonly endsAt?: string; readonly pausedLeftMs?: number };
  return { endsAt: saved.endsAt === undefined ? undefined : new Date(saved.endsAt), pausedLeftMs: saved.pausedLeftMs };
}

async function writeRecord(next: FocusRecord): Promise<void> {
  await mkdir(join(homedir(), ".liquideck"), { recursive: true });
  await writeFile(RECORD, JSON.stringify(next));
}

/** How often the deck reads the record: every five seconds, so a pause or reset made from another key shows on the countdown within a few ticks. The one place the number lives. */
export const FOCUS_CADENCE_MS = 5_000;

export const focus = defineSource({ name: "focus", cadenceMs: FOCUS_CADENCE_MS, shape: record, fetch: readRecord });

/** What the timer is doing at a moment. Done lasts 30 s after the end. */
export type FocusStatus = "stopped" | "running" | "paused" | "done";

export function focusStatus({ endsAt, pausedLeftMs }: FocusRecord, now: Date): FocusStatus {
  if (pausedLeftMs !== undefined) return "paused";
  if (endsAt === undefined) return "stopped";
  const since = now.getTime() - endsAt.getTime();
  return since < 0 ? "running" : since < 30_000 ? "done" : "stopped";
}

/** Time left: counting down while running, held while paused, otherwise the length the user set. */
export function leftMs(timer: FocusRecord, minutes: number, now: Date): number {
  const status = focusStatus(timer, now);
  if (status === "running" && timer.endsAt !== undefined) return timer.endsAt.getTime() - now.getTime();
  return status === "paused" && timer.pausedLeftMs !== undefined ? timer.pausedLeftMs : minutes * 60_000;
}

const expectRecord = (next: FocusRecord) => focus.patch(() => next);

/** The chime, in a group of its own, so the timer's group can chain it. */
export const { chime } = defineActions({
  chime: action(async () => {
    await run("afplay", ["/System/Library/Sounds/Glass.aiff"]);
  }),
});

export const { startFocus, pauseFocus, resetFocus } = defineActions(
  { exclusive: true },
  {
    /** Start, or resume, until `endsAt`; at the end, chime. */
    startFocus: action(
      async ({ endsAt }: { readonly endsAt: Date }, { now, after }) => {
        await writeRecord({ endsAt, pausedLeftMs: undefined });
        await after(endsAt.getTime() - now.getTime());
        return chime();
      },
      { expect: ({ endsAt }) => expectRecord({ endsAt, pausedLeftMs: undefined }) },
    ),
    pauseFocus: action((left: number) => writeRecord({ endsAt: undefined, pausedLeftMs: left }), {
      expect: (left) => expectRecord({ endsAt: undefined, pausedLeftMs: left }),
    }),
    resetFocus: action(() => writeRecord({ endsAt: undefined, pausedLeftMs: undefined }), {
      expect: () => expectRecord({ endsAt: undefined, pausedLeftMs: undefined }),
    }),
  },
);
