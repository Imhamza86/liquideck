/**
 * The plugin's entry point: what the Stream Deck app runs.
 *
 * The app starts this script on its own Node 24 with the installed
 * `.sdPlugin` folder as the working directory, the bare system `PATH`, and
 * the connection details on the command line, which the SDK reads itself.
 * This script loads the user project's deck from `deck.js` beside it and
 * the deck's profile from the folder's `manifest.json`, hosts the deck on
 * the real deck through the Elgato SDK with the live world reading the
 * user's own secret store, and connects. Everything the deck has to say
 * goes to the SDK's logger, which writes the plugin's log files: the
 * deck's own log, and whatever the deck's code writes to the console,
 * which the app shows nowhere else. It shells out to nothing.
 */

import { readFile } from "node:fs/promises";

import streamDeck, { type Manifest } from "@elgato/streamdeck";
import { liveWorld } from "@liquideck/core";
import { userSecrets } from "@liquideck/secrets";
import { hostDeck } from "@liquideck/stream-deck-app";

import { deckLog, routeConsole } from "./deck-console.js";
import { loadDeckModule } from "./deck-module.js";
import { connectElgatoSdk } from "./elgato.js";
import { KEY_ACTION_UUID, declaredProfilePath } from "./manifest.js";

const { log, write } = deckLog(streamDeck.logger);
routeConsole(console, write);

const deck = await loadDeckModule(new URL("./deck.js", import.meta.url));
const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8")) as Manifest;

hostDeck(connectElgatoSdk(streamDeck, KEY_ACTION_UUID, declaredProfilePath(manifest)), deck, { world: liveWorld({ secrets: userSecrets }), log });

await streamDeck.connect();
