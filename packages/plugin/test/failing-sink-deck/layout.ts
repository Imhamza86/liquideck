/**
 * A deck whose one key counts its taps and fires a sink that always fails,
 * for checking by hand that the installed plugin logs a failed sink and
 * keeps going. The sink rejects on purpose and reaches nothing outside the
 * plugin. The adapter test mounts this layout on the fake deck too.
 */
import { STREAM_DECK_PLUS_XL, defineButton, defineLayout } from "@liquideck/core";

/** A key that counts its taps and fires `open` on each. */
const counter = defineButton({
  actions: { open: "none" },
  initialState: 0,
  onInput: (count, event, act) => {
    act.open();
    return event.type === "tap" ? count + 1 : count;
  },
  render: (count) => ({ type: "text", text: String(count) }),
});

/** The sink the key's `open` reaches: it fails every time, as a missing app would. */
export const failOnPurpose = (): Promise<void> => Promise.reject(new Error("this sink fails on purpose"));

export default defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button: counter, actions: { open: failOnPurpose } }] });
