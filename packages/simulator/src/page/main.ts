/**
 * The browser bootstrap: the code the simulator's page runs.
 *
 * It imports the user project's layout through the `liquideck:layout` alias
 * the dev server set up, builds the simulated deck from it, and draws the
 * deck into the page. The viewer runs the clock from there. A user project
 * contributes only the layout; everything on this page belongs to the
 * simulator.
 */

import layout from "liquideck:layout";

import { createSimulator } from "../simulator.js";
import { mountViewer } from "../viewer.js";

const root = document.getElementById("deck");
if (root === null) {
  throw new Error("The simulator page has no #deck element to draw into.");
}
mountViewer(root, createSimulator({ layout }));
