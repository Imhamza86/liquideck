/**
 * The browser bootstrap: the code the simulator's page runs.
 *
 * It imports the user project's deck through the `liquideck:deck` alias the
 * dev server set up, mounts it in the live world, so the deck shows the
 * user's real data and its presses reach the user's real apps, and draws it
 * into the page. The live world and the mount's log protection read declared
 * secrets through one store, which asks the dev server using the tab's launch
 * credential. The live world is given no
 * kept-data storage, so the deck's kept sources are held in memory for the
 * page's life and a reload starts each from its `initial`: a preview never
 * shares, or overwrites, what the plugin keeps. A deck the runtime refuses at
 * mount is shown as its refusal, where an author looking at the page reads
 * it. A user project contributes only the deck; everything on this page
 * belongs to the simulator.
 */

import deck from "liquideck:deck";
import { liveWorld } from "@liquideck/core";

import { mountDeckViewer } from "../deck-viewer.js";
import { devServerSecrets, previewCredential } from "./secrets.js";

const root = document.getElementById("deck");
if (root === null) {
  throw new Error("The simulator page has no #deck element to draw into.");
}
try {
  const { credential, storageAvailable } = previewCredential(new URL(location.href), () => sessionStorage, (url) => { history.replaceState(null, "", url); });
  if (!storageAvailable) {
    const status = document.getElementById("preview-status");
    if (status !== null) {
      status.textContent = credential === undefined
        ? "The browser has blocked preview storage. If you need stored secrets, restart the simulator to open a new preview."
        : "The simulator can use stored secrets until this page reloads. Restart the simulator to open a preview with stored secrets again.";
      status.hidden = false;
    }
  }
  const secrets = devServerSecrets(credential);
  mountDeckViewer(root, deck, { world: liveWorld({ secrets }) });
} catch (error: unknown) {
  const refusal = document.createElement("pre");
  refusal.style.color = "#f2f2f7";
  refusal.style.whiteSpace = "pre-wrap";
  refusal.textContent = error instanceof Error ? error.message : String(error);
  root.replaceChildren(refusal);
  throw error;
}
