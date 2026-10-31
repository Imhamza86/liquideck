/**
 * The LiquiDeck core runtime and authoring API.
 *
 * A user project authors buttons with `defineButton`: a button receives
 * `InputEvent`s and emits `RenderDescription`s, and all of its
 * state lives inside it. Surfaces (headless, simulator, the real deck) mount a
 * definition with `createButton` and drive it through those two
 * channels. Nothing here knows about a device, and this package never imports
 * the Elgato SDK.
 *
 * @packageDocumentation
 */

export { createButton, defineButton } from "./button.js";
export type { Button, ButtonDefinition } from "./button.js";
export type { InputEvent, TapEvent } from "./input.js";
export type { RenderDescription, TextDescription } from "./render.js";
