/**
 * The plugin's entry point: what the Stream Deck app runs.
 *
 * The app starts this script on its own Node 24 with the installed
 * `.sdPlugin` folder as the working directory, the bare system `PATH`, and
 * the connection details on the command line, which the SDK reads itself.
 * This script loads the user project's layout from `layout.js` beside it,
 * mounts the layout on the real deck through the Elgato SDK, and connects.
 * Everything the adapter, the sources and a failed sink have to say goes
 * to the SDK's logger, which writes the plugin's log files. It shells out to nothing.
 */

import streamDeck from "@elgato/streamdeck";

import { describeSinkFailure, mountLayout } from "./adapter.js";
import { connectElgatoSdk } from "./elgato.js";
import { loadLayoutModule } from "./layout-module.js";
import { KEY_ACTION_UUID } from "./manifest.js";

const layout = await loadLayoutModule(new URL("./layout.js", import.meta.url));

mountLayout(connectElgatoSdk(streamDeck, KEY_ACTION_UUID), layout, {
  report: (error: unknown) => {
    streamDeck.logger.error("Failed to set a key or slice image", error);
  },
  log: (message: string) => {
    streamDeck.logger.warn(message);
  },
  inputLog: (message: string) => {
    streamDeck.logger.info(message);
  },
  sourceLog: (entry) => {
    if (entry.event.type === "failure") {
      streamDeck.logger.error(`Source ${entry.source} failed: ${entry.event.message}`, entry.cause);
    } else {
      streamDeck.logger.debug(`Source ${entry.source} delivered data`);
    }
  },
  sinkLog: (failure) => {
    streamDeck.logger.error(describeSinkFailure(failure), failure.cause);
  },
});

await streamDeck.connect();
