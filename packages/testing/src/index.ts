/**
 * The LiquiDeck test library for user projects.
 *
 * A user project depends on this package as a dev dependency and proves its
 * buttons with `createHeadlessSurface`: mount a button definition, feed
 * input events in, and assert on the render descriptions that come out, all
 * in memory. It depends on `@liquideck/core`; nothing in core may depend on it.
 *
 * @packageDocumentation
 */

export { createHeadlessSurface } from "./headless.js";
export type { HeadlessSurface } from "./headless.js";
