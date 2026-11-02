/**
 * The due-today key: an orange ring with the due-today count inside, lit
 * while there is anything due today.
 *
 * The key is fed from a source at the layout; here it only says what it
 * reads, the `dueToday` count, and how that reads on the key: an orange ring
 * labelled "due today" with the count inside. Before the first count arrives
 * it shows `…`, dim. A count of zero sits dim; a count lights the ring up.
 * While the source has stopped delivering, the deck keeps the last count and
 * the label reads "due today (stale)", never a zero the source never
 * delivered. A tap does nothing; a hold
 * fires `open` on "due today", for the layout to send to OmniFocus.
 */
import { defineButton } from "@liquideck/core";

/**
 * A button that shows the due-today count it was last fed in an orange ring,
 * lit while the count is above zero, labelled stale while the count is no
 * longer current.
 */
export const dueToday = defineButton({
  accepts: { dueToday: "integer" },
  actions: { open: "string" },
  initialState: undefined as number | undefined,
  onInput: (count, event, act) => {
    if (event.type === "hold") act.open("due today");
    return event.type === "data" ? event.data.dueToday : count;
  },
  render: (count, { stale }) => ({
    type: "ring",
    color: "#ff9500",
    text: count === undefined ? "…" : String(count),
    label: stale ? "due today (stale)" : "due today",
    glow: count ? 1 : 0,
  }),
});
