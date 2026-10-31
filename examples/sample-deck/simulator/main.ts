/**
 * The sample deck on the simulator: the browser entry `pnpm run dev` serves.
 *
 * It builds a simulated Stream Deck + XL, places the project's buttons on it
 * and draws it into the page. This is the layout a user's agent would edit to
 * move a button to another key.
 */
import { STREAM_DECK_PLUS_XL, deviceFacts } from "@liquideck/core";
import { createSimulator, mountViewer } from "@liquideck/simulator";

import { counter } from "../src/counter.js";

const simulator = createSimulator({ device: deviceFacts(STREAM_DECK_PLUS_XL) });
simulator.place({ row: 0, column: 0 }, counter);

const root = document.getElementById("deck");
if (root === null) {
  throw new Error("The page has no #deck element to draw the simulator into.");
}
mountViewer(root, simulator);
