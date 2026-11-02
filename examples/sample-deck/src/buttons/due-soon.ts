/**
 * The due-soon key: a yellow ring with the due-soon count inside, lit while
 * there is anything due soon.
 *
 * The key is fed from a source at the layout; here it only says what it
 * reads, the `dueSoon` count, and how that reads on the key: a yellow ring
 * labelled "due soon" with the count inside. Before the first count arrives
 * it shows `…`, dim. A count of zero sits dim; a count lights the ring up.
 * While the source has stopped delivering, the deck keeps the last count and
 * the label reads "due soon (stale)", never a zero the source never
 * delivered. A tap does nothing; a hold
 * fires `open` on "due soon", for the layout to send to OmniFocus.
 */
import { defineDataButton } from "@liquideck/core";

/**
 * A button that shows the due-soon count it was last fed in a yellow ring,
 * lit while the count is above zero, labelled stale while the count is no
 * longer current.
 */
export const dueSoon = defineDataButton({
  accepts: { dueSoon: "integer" },
  actions: { open: "string" },
  onPress: (press, act) => { if (press.type === "hold") act.open("due soon"); },
  render: (counts, { stale }) => ({
    type: "ring",
    color: "#ffcc00",
    text: counts ? String(counts.dueSoon) : "…",
    label: stale ? "due soon (stale)" : "due soon",
    glow: counts?.dueSoon ? 1 : 0,
  }),
});
