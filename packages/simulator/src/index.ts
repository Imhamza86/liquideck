/**
 * The LiquiDeck simulator: a Stream Deck in the browser.
 *
 * It is not a library. User projects reach it through the
 * `liquideck-simulator` command only: the command serves the package's own
 * page for a project's deck module, in the live world, with the deck's
 * sources reading the user's secrets through the dev server, or, given
 * `--no-secrets`, an empty store that leaves the user's own unopened, so
 * the deck shows what it shows when a secret is missing. The page draws
 * the deck and runs it there: keys, strip slices, knobs and page buttons
 * wired to the running deck through the same surface contract the plugin
 * drives on the device, and each control showing the very image the plugin
 * would send. The viewer is a runtime surface, not a test tool: it depends
 * on `@liquideck/core` only and never on `@liquideck/testing`, which is
 * where a test gets its recording world.
 *
 * The package therefore exports nothing: its modules are internal, and its
 * public API report is empty on purpose, as the plugin's is.
 *
 * @packageDocumentation
 */

export {};
