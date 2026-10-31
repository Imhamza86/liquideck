/**
 * The counter: a key that shows a number, and each tap adds one.
 *
 * The count is the button's whole state. It starts at zero and is shown as
 * plain text, so the key reads `0`, then `1` after the first tap, and so on.
 */
import { defineButton } from "@liquideck/core";

/**
 * A button that counts taps.
 */
export const counter = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
});
