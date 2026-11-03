/**
 * `@liquideck/stream-deck-app`: LiquiDeck's model of the Stream Deck app.
 *
 * It holds what LiquiDeck knows of how the app behaves, and none of the
 * Elgato SDK:
 *
 * - **the surface** ({@link hostDeck}): a running deck hosted on the slots
 *   the app reports, with the device's page kept in step with the deck's;
 * - **the seam** ({@link StreamDeckApp}): everything the surface needs from
 *   the app, which the plugin implements over the Elgato SDK;
 * - **the profile layout** ({@link profileLayout}): which slots each page of
 *   a deck's profile carries the plugin's action on;
 * - **the emulated app** ({@link emulateStreamDeckApp}): the app played in
 *   process, as hardware runs observed it, which tests and the simulator
 *   host the deck on.
 *
 * It runs in Node and in a browser alike, and depends on `@liquideck/core`
 * only. The plugin and the simulator depend on it, and never on each other.
 * User projects never import it: they test against `@liquideck/testing` and
 * run their deck through the plugin's and the simulator's commands.
 *
 * @packageDocumentation
 */

export type { AppListeners, SlotAppearance, SlotController, SlotCoordinates, StreamDeckApp } from "./app.js";
export {
  INSTALLED_MS,
  INSTALL_CONNECT_MS,
  INSTALL_SWITCH_MS,
  OBSERVED_DECLARATION,
  SWITCH_DELAY_MS,
  emulateStreamDeckApp,
  type EmulatedAppOptions,
  type EmulatedStreamDeckApp,
  type ImageCommand,
  type PageRequest,
  type ProfileDeclaration,
  type SwipeDirection,
} from "./emulator.js";
export { profileLayout, type ProfileLayout, type ProfilePage } from "./profile-layout.js";
export { hostDeck, type HostOptions, type HostedDeck } from "./surface.js";
export type { SetTimer } from "./timer.js";
