/**
 * The LiquiDeck test library for user projects.
 *
 * A user project depends on this package as a dev dependency and proves its
 * buttons with {@link createHeadlessSurface}: mount a button definition, feed
 * input events in, and assert on the render descriptions that come out, all
 * in memory. It proves the source layer the same way: {@link mockSource} stands in
 * for a client built on core's source base, serving data generated from the
 * client's published schema, deterministically from a seed, and failing when
 * told to. The two meet in {@link createHeadlessDeck}, which mounts a whole layout
 * with a quiet mock for every source it names and a recorder for every sink
 * it binds, so a key that shows data is proven from layout to description
 * without a client in sight, and no test reaches a real app unless it asks
 * for one by name. {@link startHeadlessDeck} mounts and starts a layout with
 * the data each source serves, paired with the source by {@link serving},
 * and a key's {@link HeadlessSurface.rendered} reads what it last rendered
 * as the kind the test names. A test makes a source's or a sink's stand-in
 * fail by naming it in {@link StandInsOptions.failing}, and reads a sink's
 * reported failure from `failed` on the key or flow that fired it
 * ({@link HeadlessSurface.failed}, {@link HeadlessFlow.failed}).
 * {@link createStandIns} makes the same stand-ins for the simulator, which
 * mounts nothing it is not given. A flow is proven the same
 * way: {@link createHeadlessFlow} mounts one alone with recorders for its
 * actions, and a headless deck's {@link HeadlessDeck.dial} drives the flow
 * the layout placed there. It
 * depends on `@liquideck/core`; nothing in core may depend on it.
 *
 * @packageDocumentation
 */

export { createHeadlessDeck, createHeadlessFlow, createHeadlessSurface, startHeadlessDeck } from "./headless.js";
export type { HeadlessDeck, HeadlessDeckOptions, HeadlessFlow, HeadlessSurface } from "./headless.js";
export { mockSource } from "./mock-source.js";
export type { MockSource, MockSourceOptions } from "./mock-source.js";
export { createStandIns, serving } from "./stand-ins.js";
export type { FailedAction, FiredAction, Serving, StandIns, StandInsOptions } from "./stand-ins.js";
