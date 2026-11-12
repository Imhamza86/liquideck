/**
 * The focus timer, as data. When a running timer ends is something only the
 * deck knows: no app holds it. So it is a kept source, which the deck keeps
 * across a replug, a plugin restart, a push and a reinstall. A press writes
 * the end time through the action's expected change, the key and the dial
 * that show it read the same data, so they cannot disagree, and a restart
 * finds the timer where it was.
 *
 * The three actions are one exclusive group: a pause or a reset aborts the
 * start's wait for the end, so the chime comes only from a timer that ran
 * out. The wait is the run that started the timer, and a restart ends it,
 * so a timer started before one still shows its end and counts down, but
 * does not chime.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { action, defineActions, defineKeptSource, type DataOf } from "@liquideck/core";

const run = promisify(execFile);

const record = { "endsAt?": "date", "pausedLeftMs?": "integer" } as const;

/** The timer's record: when a running timer ends, or how long a paused one has left. Neither is a stopped timer. */
export type FocusRecord = DataOf<typeof record>;

/** The timer's record, kept by the deck. A stopped timer is where it starts. */
export const focus = defineKeptSource({ name: "focus", shape: record, initial: { endsAt: undefined, pausedLeftMs: undefined } });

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
    /** Start, or resume, until `endsAt`; at the end, chime. The press keeps the end time; the run only waits for it. */
    startFocus: action(
      async ({ endsAt }: { readonly endsAt: Date }, { now, after }) => {
        await after(endsAt.getTime() - now.getTime());
        return chime();
      },
      { expect: ({ endsAt }) => expectRecord({ endsAt, pausedLeftMs: undefined }) },
    ),
    pauseFocus: action((_left: number) => undefined, {
      expect: (left) => expectRecord({ endsAt: undefined, pausedLeftMs: left }),
    }),
    resetFocus: action(() => undefined, {
      expect: () => expectRecord({ endsAt: undefined, pausedLeftMs: undefined }),
    }),
  },
);
