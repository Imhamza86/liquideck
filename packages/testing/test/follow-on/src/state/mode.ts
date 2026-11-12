/**
 * The deck's meeting mode: UI state the deck remembers, which ends when the
 * user has left the call.
 */
import { state } from "@liquideck/core";

/** What the meeting key shows: the meeting, or that it has ended. */
export type Mode = "meeting" | "ended";

/** The deck's meeting mode, in a meeting until `end`. */
export const mode = state({ initial: "meeting" as Mode, on: { end: (): Mode => "ended" } });
