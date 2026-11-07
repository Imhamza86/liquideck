/**
 * Explicit due-soon labels are claims about time, not aliases for 'soon'.
 * Calendar windows start tomorrow and end at a local midnight; hour
 * windows start now and include their stated endpoint. The truth runner
 * serves each boundary and its neighbours to test those claims directly.
 */
import type { DueMoment } from "./due-moment.ts";

/** A finite interval claimed by a key's visible label. */
export interface NamedWindow {
  readonly label: string;
  readonly start: number;
  readonly end: number;
  readonly inclusiveEnd: boolean;
}

/** Local midnight preserves the calendar meaning of days across clock changes. */
function midnight(now: Date, days: number): number {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Recognised window syntax is still a claim when its number is out of range. */
export function claimsWindow(text: string): boolean {
  return /\bNEXT\s+\d+\s+DAYS?\b|\bDUE\s+TOMORROW\s*\+\s*\d+\b|\bDUE\s*(?:≤|<=)\s*\d+\s*H(?:OURS?)?\b/i.test(text);
}

/**
 * Read the supported precise labels; arbitrary numbers or an unrecognised
 * phrase do not become a locator. Bounds keep a claimed soon window finite.
 */
export function namedWindow(text: string, now: Date): NamedWindow | undefined {
  const calendar = /\bNEXT\s+(\d+)\s+DAYS?\b/i.exec(text);
  const tomorrow = /\bDUE\s+TOMORROW\s*\+\s*(\d+)\b/i.exec(text);
  const hours = /\bDUE\s*(?:≤|<=)\s*(\d+)\s*H(?:OURS?)?\b/i.exec(text);
  const claims = [...text.matchAll(/\bNEXT\s+\d+\s+DAYS?\b|\bDUE\s+TOMORROW\s*\+\s*\d+\b|\bDUE\s*(?:≤|<=)\s*\d+\s*H(?:OURS?)?\b/gi)];
  if (claims.length !== 1) return undefined;
  if (calendar !== null || tomorrow !== null) {
    const days = calendar === null ? Number(tomorrow?.[1]) + 1 : Number(calendar[1]);
    if (days < 1 || days > 30) return undefined;
    return { label: text, start: midnight(now, 1), end: midnight(now, days + 1), inclusiveEnd: false };
  }
  if (hours !== null) {
    const count = Number(hours[1]);
    if (count < 1 || count > 720) return undefined;
    return { label: text, start: now.getTime(), end: now.getTime() + count * 3_600_000, inclusiveEnd: true };
  }
  return undefined;
}

/** Whether a dated item belongs to the label's exact interval. */
export function insideWindow(window: NamedWindow, at: Date | undefined): boolean {
  return at !== undefined && at.getTime() >= window.start && (window.inclusiveEnd ? at.getTime() <= window.end : at.getTime() < window.end);
}

/** Each endpoint and one millisecond either side, distinct from existing probes. */
export function windowMoments(windows: readonly NamedWindow[], now: Date): DueMoment[] {
  const day = midnight(now, 0);
  const tomorrow = midnight(now, 1);
  return [...new Set(windows.flatMap((window) => [window.start - 1, window.start, window.start + 1, window.end - 1, window.end, window.end + 1]))].sort((a, b) => a - b).map((instant) => {
    const at = new Date(instant);
    const days = Math.round((midnight(at, 0) - day) / 86_400_000);
    const placing = instant < day ? "past" : instant < now.getTime() ? "early today" : instant < tomorrow ? "today" : days > 30 ? "far" : "after today";
    return { at, name: at.toISOString(), days, placing };
  });
}
