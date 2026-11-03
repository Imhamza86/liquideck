/**
 * The arms of an eval: which programming model the user's agent builds with.
 *
 * The validation run compares today's model with the second draft of
 * "stores and views" (v2), and v2 in its two frame forms. One scenario is
 * run on each arm with the same sentences, persona and model; what differs
 * is what the agent starts from and is taught:
 *
 * - `today`: today's buttons, flows and layout, taught by `deck-kit/`, with
 *   frames as render descriptions.
 * - `v2-jsx`: v2 (`@liquideck/core/next`), taught by `deck-kit-next/jsx/`,
 *   with trees written as JSX.
 * - `v2-objects`: the same v2 API without the JSX runtime, taught by
 *   `deck-kit-next/objects/`, with trees written as object calls.
 *
 * An arm decides three things the harness needs: the deck-kit copied into a
 * run, how the finished deck is observed (render descriptions on today's
 * headless surface, or trees on v2's test deck), and so the form the
 * reader's prediction takes. The fixture a scenario starts from on each arm
 * is the scenario's to name (see `scenario.ts`).
 */

/** Every arm, in the order reports list them. */
export const ARMS = ["today", "v2-jsx", "v2-objects"] as const;

/** One arm of the validation run. */
export type Arm = (typeof ARMS)[number];

/**
 * How an arm's finished deck is observed: `frames` for today's render
 * descriptions on the headless surface and the simulator, `trees` for v2's
 * drawing trees on the test deck, compared through their projection.
 */
export type Surface = "frames" | "trees";

/** Whether a value names an arm. */
export function isArm(value: unknown): value is Arm {
  return typeof value === "string" && (ARMS as readonly string[]).includes(value);
}

/** How an arm's finished deck is observed. */
export function surfaceOf(arm: Arm): Surface {
  return arm === "today" ? "frames" : "trees";
}

/**
 * The deck-kit an arm's runs load, relative to the repository's root: a
 * complete plugin named `deck-kit`, so the reader is `deck-kit:reader` and
 * the isolation check holds on every arm.
 */
export function deckKitDir(arm: Arm): string {
  switch (arm) {
    case "today":
      return "deck-kit";
    case "v2-jsx":
      return "deck-kit-next/jsx";
    case "v2-objects":
      return "deck-kit-next/objects";
  }
}
