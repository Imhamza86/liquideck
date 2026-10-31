/**
 * The LiquiDeck core runtime and authoring API.
 *
 * A user project authors buttons with `defineButton`: a button receives
 * `InputEvent`s and emits `RenderDescription`s, and all of its
 * state lives inside it. Surfaces (headless, simulator, the real deck) mount a
 * definition with `createButton` and drive it through those two
 * channels. A user project lays out its deck with `defineLayout`: the device
 * and which button sits at which `KeySlot`, as plain data every surface and
 * tool reads. A surface lays itself out from `deviceFacts`, and one that
 * paints pixels renders descriptions with `renderKeyImage`. Nothing here
 * knows how to talk to a device, and this package never imports the Elgato
 * SDK.
 *
 * @packageDocumentation
 */

export { createButton, defineButton } from "./button.js";
export type { Button, ButtonDefinition } from "./button.js";
export { STREAM_DECK_MOBILE, STREAM_DECK_PLUS_XL, deviceFacts, isDeviceType } from "./device.js";
export type { DeviceFacts, DeviceType } from "./device.js";
export type { InputEvent, TapEvent } from "./input.js";
export { renderKeyImage } from "./key-image.js";
export { defineLayout } from "./layout.js";
export type { DeckLayout, KeyPlacement } from "./layout.js";
export type { RenderDescription, TextDescription } from "./render.js";
export type { KeySlot } from "./slot.js";
