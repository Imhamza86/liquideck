/**
 * The browser bootstrap: the code the simulator's page runs.
 *
 * It imports the user project's layout through the `liquideck:layout` alias
 * the dev server set up, builds the simulated deck from it with the
 * layout's own sources and sinks, so the deck shows the user's real data
 * and its keys reach the user's real apps, and draws the deck into the
 * page. The sources read the secrets they declare by asking the dev
 * server, which reads the user's store. The viewer runs the clock from
 * there. A user project
 * contributes only the layout; everything on this page belongs to the
 * simulator.
 */

import layout from "liquideck:layout";

import { devServerSecrets } from "../dev-secrets.js";
import { createDevSimulator } from "../simulator.js";
import { mountViewer } from "../viewer.js";

const root = document.getElementById("deck");
if (root === null) {
  throw new Error("The simulator page has no #deck element to draw into.");
}
mountViewer(root, createDevSimulator({ layout }, devServerSecrets()));
