/**
 * The attention key: a bell that pulses red until someone taps it.
 *
 * Whether the key is asking for attention is the button's whole state. It
 * starts asking, shown as the pulse effect on a bell icon; a tap acknowledges
 * it, and the key settles to a still bell; the next tap asks again. The pulse
 * is parameterized here, in the user's project: change the colour or the
 * period to change how the key breathes, without touching any framework code.
 */
import { defineButton, pulse } from "@liquideck/core";

/**
 * How the attention key pulses: the icon it shows, the colour of its glow,
 * and how long one breath takes, in milliseconds.
 */
export const attentionPulse = {
  icon: "bell",
  color: "#ff3b30",
  periodMs: 1200,
} as const;

/**
 * A button that pulses for attention until tapped, then asks again on the
 * next tap.
 */
export const attention = defineButton({
  initialState: true,
  onInput: (asking) => !asking,
  render: (asking) =>
    asking
      ? { type: "effect", effect: pulse, params: attentionPulse }
      : { type: "icon", icon: attentionPulse.icon, color: attentionPulse.color, glow: 0 },
});
