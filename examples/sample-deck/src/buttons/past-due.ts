/**
 * The past-due key: a red ring with the past-due count inside, breathing
 * while there is anything past due.
 *
 * The key is fed from a source at the layout; here it only says what it
 * reads, the `pastDue` count, and how that reads on the key: a red ring
 * labelled "past due" with the count inside. Before the first count arrives
 * it shows `…`, dim. A count of zero sits dim and still. A count breathes:
 * core's pulse over the same ring, so the glow is the pulse's and the count
 * stays what it was. While the source has stopped delivering, the deck keeps
 * the last count and the label reads "past due (stale)", never a zero the
 * source never delivered. A tap does nothing; a hold
 * fires `open` on "past due", for the layout to send to OmniFocus.
 */
import { defineButton, pulse } from "@liquideck/core";

/**
 * A button that shows the past-due count it was last fed in a red ring,
 * breathing while the count is above zero, labelled stale while the count is
 * no longer current.
 */
export const pastDue = defineButton({
  accepts: { pastDue: "integer" },
  actions: { open: "string" },
  initialState: undefined as number | undefined,
  onInput: (count, event, act) => {
    if (event.type === "hold") act.open("past due");
    return event.type === "data" ? event.data.pastDue : count;
  },
  render: (count, { stale }) => {
    const ring = { type: "ring", color: "#ff3b30", text: count === undefined ? "…" : String(count), label: stale ? "past due (stale)" : "past due" } as const;
    return count ? { type: "effect", effect: pulse, params: { frame: ring, periodMs: 1200 } } : { ...ring, glow: 0 };
  },
});
