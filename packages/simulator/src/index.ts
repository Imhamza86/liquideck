/**
 * The LiquiDeck simulator: a Stream Deck in the browser.
 *
 * `mountDeckViewer` draws a user project's deck into a page and runs it
 * there: keys, strip slices, knobs and page buttons wired to the running
 * deck through the same surface contract the plugin drives on the device,
 * and each control showing the very image the plugin would send. The
 * `liquideck-simulator` command serves the package's own page for a
 * project's deck module, in the live world, with the deck's sources reading
 * the user's secrets through the dev server. The viewer is a runtime
 * surface, not a test tool: it depends on `@liquideck/core` only and never
 * on `@liquideck/testing`, which is where a test gets its recording world.
 *
 * `createSimulator` is the retired model's deck in memory, kept for the
 * projects still written against it.
 *
 * @packageDocumentation
 */

export { mountDeckViewer } from "./deck-viewer.js";
export type { DeckViewer, DeckViewerOptions } from "./deck-viewer.js";
export { createSimulator } from "./simulator.js";
export type { Simulator, SimulatorOptions } from "./simulator.js";
