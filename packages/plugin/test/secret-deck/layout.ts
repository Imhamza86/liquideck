/**
 * A deck whose one source declares a secret, for the pack test: the pack
 * step bundles this layout, and the test proves the stored secret's value
 * reaches no file the pack writes. The fetch never runs in the test.
 */
import { STREAM_DECK_PLUS_XL, defineDataButton, defineLayout, defineSource } from "@liquideck/core";

/** A client that needs the macts key and serves a fixed count. */
const tasks = defineSource({
  name: "tasks",
  shape: { pastDue: "integer" },
  secrets: ["mactsApiKey"],
  fetch: ({ secrets }) => Promise.resolve({ pastDue: secrets.mactsApiKey.length }),
});

/** The past-due count, `…` before any. */
const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  render: (data) => ({ type: "text", text: data === undefined ? "…" : String(data.pastDue) }),
});

export default defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button: pastDue, source: tasks }] });
