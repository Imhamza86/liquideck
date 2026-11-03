/**
 * The plugin's entry point: what the Stream Deck app runs.
 *
 * The app starts this script on its own Node 24 with the installed
 * `.sdPlugin` folder as the working directory, the bare system `PATH`, and
 * the connection details on the command line, which the SDK reads itself.
 * This script loads the user project's deck from `deck.js` beside it, hosts
 * it on the real deck through the Elgato SDK with the live world reading
 * the user's own secret store, and connects. Everything the deck has to say
 * goes to the SDK's logger, which writes the plugin's log files. It shells
 * out to nothing.
 */

import streamDeck from "@elgato/streamdeck";
import { liveWorld } from "@liquideck/core/next";
import { userSecrets } from "@liquideck/secrets";

import { loadDeckModule } from "./deck-module.js";
import { connectElgatoSdk } from "./elgato.js";
import { KEY_ACTION_UUID } from "./manifest.js";
import { hostDeck } from "./surface.js";

const deck = await loadDeckModule(new URL("./deck.js", import.meta.url));

const log = (line: string, cause?: unknown) => {
  if (cause === undefined) streamDeck.logger.warn(line);
  else streamDeck.logger.error(line, cause);
};

hostDeck(connectElgatoSdk(streamDeck, KEY_ACTION_UUID), deck, { world: liveWorld({ secrets: userSecrets, log }), log });

await streamDeck.connect();
