/**
 * The LiquiDeck Stream Deck plugin.
 *
 * This is the only package allowed to import the Elgato SDK. Its stable shell relays
 * frames and control inputs between the SDK and a worker per deck build.
 * The command packs the shell and profile once, and pushes rebuilt decks
 * from the project's live folder after that.
 *
 * It is not a library. User projects reach it through the `liquideck-plugin`
 * command only, and the Stream Deck app runs its bundled entry point. The
 * package therefore exports nothing: its modules are internal, and its
 * public API report is empty on purpose.
 *
 * @packageDocumentation
 */

export {};
