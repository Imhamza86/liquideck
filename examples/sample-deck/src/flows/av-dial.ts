/**
 * The AV dial: one dial that adjusts the volume until it is pressed, then
 * the brightness, and back again on the next press.
 *
 * This is a flow: a mode that changes what an input does. Which level the
 * dial turns is the flow's state; each level is a child reducer the runtime
 * holds, and a turn goes to whichever the mode names. The levels tell their
 * sinks when they change; the layout binds those sinks to the audio and
 * display controls, so this file names neither. The strip slice above the
 * dial shows the mode and its value.
 */
import { defineFlow, level } from "@liquideck/core";

/** Which level the dial turns. */
type Mode = "volume" | "brightness";

/** The mode the dial starts on, widened so the flow's state is either mode. */
const startMode = "volume" as Mode;

/**
 * The dial: volume until pressed, then brightness, then volume again.
 */
export const avDial = defineFlow({
  children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
  initialState: startMode,
  onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
  route: (mode) => mode,
  surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
});
