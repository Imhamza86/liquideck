/**
 * The toggle: a key that is either on or off, and each tap flips it.
 *
 * Whether it is on is the button's whole state. It starts off and is shown
 * as plain text, so the key reads `off`, then `on` after the first tap, then
 * `off` again after the second.
 */
import { defineButton } from "@liquideck/core";

/**
 * A button that flips between on and off on each tap.
 */
export const toggle = defineButton({
  initialState: false,
  onInput: (on) => !on,
  render: (on) => ({ type: "text", text: on ? "on" : "off" }),
});
