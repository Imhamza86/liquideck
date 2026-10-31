/**
 * The LiquiDeck Stream Deck plugin.
 *
 * This is the only package allowed to import the Elgato SDK. It adapts core's
 * render descriptions and input events to the real device, and it packs a
 * user project's layout into the plugin and profile the Stream Deck app
 * installs.
 *
 * It is not a library. User projects reach it through the `liquideck-plugin`
 * command only, and the Stream Deck app runs its bundled entry point. The
 * package therefore exports nothing: its modules are internal, and its
 * public API report is empty on purpose.
 *
 * @packageDocumentation
 */

export {};
