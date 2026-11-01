/**
 * The LiquiDeck test library for user projects.
 *
 * A user project depends on this package as a dev dependency and proves its
 * buttons with `createHeadlessSurface`: mount a button definition, feed
 * input events in, and assert on the render descriptions that come out, all
 * in memory. It proves the source layer the same way: `mockSource` stands in
 * for a client built on core's source base, serving data generated from the
 * client's published schema, deterministically from a seed, and failing when
 * told to, so no test ever reaches a real app. The two meet in
 * `createHeadlessDeck`, which mounts a whole layout with mocks supplied in
 * place of the sources it names, so a key that shows data is proven from
 * layout to description without a client in sight. It depends on
 * `@liquideck/core`; nothing in core may depend on it.
 *
 * @packageDocumentation
 */

export { createHeadlessDeck, createHeadlessSurface } from "./headless.js";
export type { HeadlessDeck, HeadlessDeckOptions, HeadlessSurface } from "./headless.js";
export { mockSource } from "./mock-source.js";
export type { MockSource, MockSourceOptions } from "./mock-source.js";
