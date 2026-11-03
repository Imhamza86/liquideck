/**
 * The browser bootstrap: the code the simulator's page runs.
 *
 * It imports the user project's deck through the `liquideck:deck` alias the
 * dev server set up, mounts it in the live world, so the deck shows the
 * user's real data and its presses reach the user's real apps, and draws it
 * into the page. The sources read the secrets they declare by asking the
 * dev server, which reads the user's store. A deck the runtime refuses at
 * mount is shown as its refusal, where an author looking at the page reads
 * it. A user project contributes only the deck; everything on this page
 * belongs to the simulator.
 */

import deck from "liquideck:deck";
import { liveWorld } from "@liquideck/core/next";

import { mountDeckViewer } from "../deck-viewer.js";
import { devServerSecrets } from "../dev-secrets.js";

const root = document.getElementById("deck");
if (root === null) {
  throw new Error("The simulator page has no #deck element to draw into.");
}
try {
  mountDeckViewer(root, deck, { world: liveWorld({ secrets: devServerSecrets() }) });
} catch (error: unknown) {
  const refusal = document.createElement("pre");
  refusal.style.color = "#f2f2f7";
  refusal.style.whiteSpace = "pre-wrap";
  refusal.textContent = error instanceof Error ? error.message : String(error);
  root.replaceChildren(refusal);
  throw error;
}
