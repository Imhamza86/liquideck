/**
 * The OmniFocus keys: past due, due today and due soon, each a ring with its
 * count inside, in red, orange and yellow.
 *
 * The keys are fed from a source at the layout; here they only say which
 * count each reads and how it reads on the key: a ring in the key's colour,
 * labelled with the key's name, with the count inside. Before the first
 * count arrives a key shows `…`, dim. A count of zero sits dim and still. A
 * count lights the ring, and past due with a count breathes: core's pulse
 * over the same ring, so the glow is the pulse's and the count stays what it
 * was. While the source has stopped delivering, the deck keeps the last
 * counts and each label reads "(stale)" after its name, never a zero the
 * source never delivered. A tap does nothing; a hold fires `open` on the
 * key's name, for the layout to send to OmniFocus.
 */
import { defineDataButtonSet, pulse } from "@liquideck/core";

/**
 * The three count keys: past due in red, breathing while there is anything
 * past due; due today in orange and due soon in yellow, lit while there is
 * anything to count.
 */
export const { pastDue, dueToday, dueSoon } = defineDataButtonSet({
  kind: "integer",
  buttons: {
    pastDue: { color: "#ff3b30", label: "past due", breathes: true },
    dueToday: { color: "#ff9500", label: "due today", breathes: false },
    dueSoon: { color: "#ffcc00", label: "due soon", breathes: false },
  },
  actions: { open: "string" },
  onPress: (press, act, { label }) => { if (press.type === "hold") act.open(label); },
  render: (count, { stale }, { color, label, breathes }) => {
    const ring = { type: "ring", color, text: count === undefined ? "…" : String(count), label: stale ? `${label} (stale)` : label } as const;
    return count && breathes ? { type: "effect", effect: pulse, params: { frame: ring, periodMs: 1200 } } : { ...ring, glow: count ? 1 : 0 };
  },
});
