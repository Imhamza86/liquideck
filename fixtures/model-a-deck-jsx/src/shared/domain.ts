/**
 * Logic the ask names that reads the same in every model, today's included:
 * how a Claude session is classified, which look applies at which time, how
 * a white temperature is drawn, the palette. It is counted once in the
 * report (section 3, "Shared lines"), not per model, so that the model
 * comparison counts only what the models make an author write differently.
 *
 * Second pass: the Claude states are a closed list the source's shape uses
 * (`oneOf`), so tables keyed by them need no cast; a hue can be drawn as a
 * colour, for the Govee dial's expected change.
 */
import type { Color } from "@liquideck/core/next";

/** The palette from the ask ("Palette and type"). */
export const PALETTE = {
  white: "#ffffff",
  warmWhite: "#ffd9a0",
  red: "#ff453a",
  orange: "#ff9f0a",
  yellow: "#ffd60a",
  green: "#30d158",
  blue: "#0a84ff",
  indigo: "#5e5ce6",
  purple: "#bf5af2",
  grey: "#8e8e93",
  darkGrey: "#3a3a3c",
  evenGrey: "#636366",
  nightRed: "#a00000",
  claude: "#d97757",
} as const satisfies Readonly<Record<string, Color>>;

/** What a Claude session can be doing, from what its hook last reported, in the order sessions take the keys. */
export const CLAUDE_STATES = ["allow", "asks", "failed", "done", "working"] as const;

export type ClaudeState = (typeof CLAUDE_STATES)[number];

/** The states that need Mike, in the order they take the keys. */
export const NEEDS_ME: readonly ClaudeState[] = ["allow", "asks", "failed"];

/** Classify a hook record by the ask's rules: never by a model. */
export function classify(event: string, message: string): ClaudeState {
  if (event === "permission") return "allow";
  if (event === "stop_failure") return "failed";
  if (event === "stop") return message.trimEnd().endsWith("?") ? "asks" : "done";
  return "working";
}

/** Sort sessions for the keys: by state, then the one waiting longest first. */
export function byNeed<S extends { readonly state: ClaudeState; readonly since: Date }>(sessions: readonly S[]): readonly S[] {
  const rank = (state: ClaudeState) => CLAUDE_STATES.indexOf(state);
  return [...sessions].sort((a, b) => rank(a.state) - rank(b.state) || a.since.getTime() - b.since.getTime());
}

/** `4m`, or `1h` from 60 minutes, rounded down. */
export function waited(since: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - since.getTime()) / 60_000);
  return minutes >= 60 ? `${String(Math.floor(minutes / 60))}h` : `${String(minutes)}m`;
}

/** `18:42` for a span of milliseconds. */
export function mmss(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The three looks of the day. */
export type DayLook = "work" | "evening" | "night";

/** The ask's table: Night 22:00 to 08:00 or in Night mode; Work weekdays 08:00 to 18:00; Evening otherwise. */
export function dayLook(now: Date, nightMode: boolean): DayLook {
  const hour = now.getHours();
  const weekend = now.getDay() === 0 || now.getDay() === 6;
  if (nightMode || hour >= 22 || hour < 8) return "night";
  return !weekend && hour < 18 ? "work" : "evening";
}

/** Saturday and Sunday start on Home. */
export function isWeekend(now: Date): boolean {
  return now.getDay() === 0 || now.getDay() === 6;
}

/** The next 08:00 after a moment, when Night mode turns itself off. */
export function nextMorning(after: Date): Date {
  const morning = new Date(after);
  morning.setHours(8, 0, 0, 0);
  if (morning <= after) morning.setDate(morning.getDate() + 1);
  return morning;
}

/** A white temperature drawn as its colour, the nearest of the ask's five. */
export function kelvinColor(kelvin: number): Color {
  const table: readonly (readonly [number, Color])[] = [[2700, "#ffb46b"], [4000, "#ffd6aa"], [5000, "#ffe4ce"], [5600, "#fff0e0"], [6500, "#ffffff"]];
  return table.reduce((best, entry) => (Math.abs(entry[0] - kelvin) < Math.abs(best[0] - kelvin) ? entry : best))[1];
}

/** A light's current colour: its hex, else its temperature, else white. */
export function lightColor(light: { readonly hex: string | undefined; readonly kelvin: number | undefined }): Color {
  if (light.hex !== undefined) return light.hex as Color;
  return light.kelvin === undefined ? "#ffffff" : kelvinColor(light.kelvin);
}

/** Cut a title to about ten characters a line, two lines, with `…`. */
export function cut(title: string, lines = 2, width = 10): string {
  const max = lines * width;
  return title.length <= max ? title : `${title.slice(0, max - 1)}…`;
}

/** `10:40`, 24-hour. */
export function clockText(now: Date): string {
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** `Mon 2 Nov`. */
export function dateText(now: Date): string {
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][now.getDay()] ?? "";
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()] ?? "";
  return `${day} ${String(now.getDate())} ${month}`;
}

/** A hex colour's hue in degrees, for the Govee dial's colour mode. */
export function hueOf(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  if (span === 0) return 0;
  const sector = max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return Math.round((sector * 60 + 360) % 360);
}

/** A hue drawn as a fully saturated colour, as Govee shows it. */
export function hueHex(hue: number): Color {
  const channel = (offset: number) => {
    const k = (offset + hue / 60) % 6;
    const value = 1 - Math.max(0, Math.min(k, 4 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}
