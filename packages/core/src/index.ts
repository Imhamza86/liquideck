/**
 * The LiquiDeck core runtime and authoring API.
 *
 * A user project authors buttons with `defineButton`: a button receives
 * `InputEvent`s and emits `RenderDescription`s, and all of its
 * state lives inside it. Surfaces (headless, simulator, the real deck) mount a
 * definition with `createButton` and drive it through those two
 * channels. A surface that has a physical layout hosts a button at a
 * `KeySlot` and lays itself out from `deviceFacts`. Nothing here knows how to
 * talk to a device, and this package never imports the Elgato SDK.
 *
 * @packageDocumentation
 */

export { createButton, defineButton } from "./button.js";
export type { Button, ButtonDefinition } from "./button.js";
export { STREAM_DECK_PLUS_XL, deviceFacts } from "./device.js";
export type { DeviceFacts, DeviceType } from "./device.js";
export type { InputEvent, TapEvent } from "./input.js";
export type { RenderDescription, TextDescription } from "./render.js";
export type { KeySlot } from "./slot.js";
