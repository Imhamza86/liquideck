/**
 * The LiquiDeck simulator: a Stream Deck in the browser.
 *
 * `createSimulator` builds a deck in memory from a user project's layout:
 * slots that host buttons, presses measured on its clock that become taps
 * or holds, dials whose turns and presses reach the flows on them, strip
 * slices that show those flows'
 * surfaces, and the same image FIFO the real Stream Deck app pushes images
 * through. `mountViewer` draws that deck into a page and wires the mouse
 * and the wheel to it. The `liquideck-simulator`
 * command serves the package's own page for a project's layout module, and
 * that dev run alone mounts the layout's own sources and sinks:
 * `createSimulator` connects only what it is given. The model is a runtime
 * surface, not a test tool: it depends on `@liquideck/core` only and never
 * on `@liquideck/testing`, which is where a test gets its mocks.
 *
 * @packageDocumentation
 */

export { createSimulator } from "./simulator.js";
export type { Simulator, SimulatorOptions } from "./simulator.js";
export { mountViewer } from "./viewer.js";
