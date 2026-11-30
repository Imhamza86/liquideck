/**
 * The browser bootstrap: the code the simulator's page runs.
 *
 * It loads the user project's deck through the dev server's browser module
 * graph and mounts it in the live world, where native operations are
 * unavailable. The live world and the mount's log protection read declared
 * secrets through one store, which asks the dev server using the tab's launch
 * credential. The live world is given no
 * kept-data storage, so the deck's kept sources are held in memory for the
 * page's life and a reload starts each from its `initial`: a preview never
 * shares, or overwrites, what the plugin keeps. An import or mount refusal
 * is shown on the page. A user project contributes only the deck.
 */

import { liveWorld } from "@liquideck/core";

import { mountDeckViewer } from "../deck-viewer.js";
import { devServerSecrets, previewCredential } from "./secrets.js";

/** A thrown value can lack a readable message or even refuse string conversion. */
function startupMessage(error: unknown): string {
  try {
    const message = error instanceof Error ? error.message : String(error);
    if (error != null && typeof message === "string" && message.trim() !== "" && message !== "[object Object]") {
      return message;
    }
  } catch {
    // Failure to describe a refusal must leave the page able to show it.
  }
  return "The deck could not start.";
}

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
  const { default: deck } = await import("./user-deck.js");
  mountDeckViewer(root, deck, { world: liveWorld({ secrets }) });
} catch (error: unknown) {
  const refusal = document.createElement("pre");
  refusal.style.color = "#f2f2f7";
  refusal.style.whiteSpace = "pre-wrap";
  refusal.textContent = startupMessage(error);
  root.replaceChildren(refusal);
  throw error;
}
