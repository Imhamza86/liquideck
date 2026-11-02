/**
 * The LiquiDeck core runtime and authoring API.
 *
 * A user project authors buttons with `defineButton`: a button receives
 * `InputEvent`s (a `tap` or a `hold`, told apart by every surface on its
 * own clock against `LONG_PRESS_MS`) and emits `RenderDescription`s, and
 * all of its state lives inside it; a button that must reach the outside
 * world fires `actions` it declares, through a recorded `act`, exactly as a
 * flow does. A button that shows its source's data and keeps nothing else is
 * written with `defineDataButton`: what it accepts, what a press fires, and
 * how the last data looks, with no state of its own. Several such buttons
 * that differ only in the field each shows and in what each carries of its
 * own, such as a colour and a label, are written with `defineDataButtonSet`:
 * the look they share once, and one entry per button. Surfaces (headless, simulator, the real deck) mount a
 * definition with `createButton` and drive it through those two channels.
 * A user project lays out its deck with `defineLayout`: the device, which
 * button sits at which `KeySlot`, and which source feeds which button, as
 * plain data every surface and tool reads. A key that changes over time
 * emits an `EffectDescription`: an `Effect` (core ships `pulse`, which
 * breathes any `GlowingFrame`; a project writes its own with `defineEffect`)
 * plus its parameters. Every surface
 * routes descriptions through one `createRenderScheduler`, which holds the
 * deck's frame budget and turns effects into `FrameDescription`s at a pace
 * the deck can take. A surface lays itself out from `deviceFacts`, and one
 * that paints pixels renders frames with `renderKeyImage`. A user project
 * reaches the outside world only through a source built on `defineSource`:
 * the client names its data's shape, how to fetch it and the secrets the
 * fetch needs, and the base gives it a published JSON Schema, logging, one
 * failure shape, the secrets read from the surface's `SecretStore`, and a
 * mock-shaped `Source` that `createSource` mounts. A source's events reach a button as
 * input beside taps: the button declares the shape it `accepts`, the layout
 * binds the button to a source definition, and the surface that mounts the
 * layout supplies the live source through `bindSources`, so no button ever
 * names a client. On the deck nobody calls `refresh`: the surface hands its
 * live sources to a `createSourcePoller` ticked on the scheduler's clock,
 * which refreshes each on its client's cadence (`DEFAULT_CADENCE_MS` unless
 * the client names one), and the live button turns a failure into the
 * `Freshness` its `render` is handed, so a key keeps its last data marked
 * stale and no button writes how. State that changes what an input does
 * lives in a flow, authored with `defineFlow`: a reducer over `FlowEvent`s
 * (the dial's `rotate`, `press` and `hold`, and data for a flow that
 * accepts it)
 * with a pure `surface` for the dial's strip slice, firing `actions` it
 * declares by name through a recorded `act`, and composing child reducers
 * (`defineReducer`; core ships `level`) whose state the runtime holds. The
 * layout places a flow on a dial, or on a home key with a `KeyRegion` it may
 * borrow, and binds a sink to each action, a button's or a flow's, checked
 * at compile time like sources; the surface supplies the sinks through
 * `bindActions` and mounts the flow with `createFlow`; a strip slice is rendered with
 * `renderSliceImage`. A flow on keys hears a `tap` by the name it gave the
 * key (`HOME_KEY` for its home), and shows `FlowKey`s over its region; every
 * surface resolves those to slots through one `createOverlay`, which keeps
 * the covered buttons mounted and gives their slots back exactly as they
 * were. Nothing here knows how to talk to a device, and this package never
 * imports the Elgato SDK.
 *
 * @packageDocumentation
 */

export { KEY_IMAGE_MS, MAX_BACKLOG_MS } from "./budget.js";
export { createButton, defineButton } from "./button.js";
export type { Button, ButtonDefinition, Freshness } from "./button.js";
export { defineDataButton } from "./data-button.js";
export type { DataButtonDefinition } from "./data-button.js";
export { defineDataButtonSet } from "./data-button-set.js";
export type { DataButtonSetDefinition } from "./data-button-set.js";
export { STREAM_DECK_MOBILE, STREAM_DECK_PLUS_XL, deviceFacts, isDeviceType } from "./device.js";
export type { DeviceFacts, DeviceType } from "./device.js";
export { defineEffect } from "./effect.js";
export type { Act, ActionShape, ActionSink, ActionSinks, NoEntries, PayloadOf, SinksOf } from "./actions.js";
export type { Effect } from "./effect.js";
export { pulse } from "./effects/pulse.js";
export type { PulseParams } from "./effects/pulse.js";
export { HOME_KEY, createFlow, defineFlow, defineReducer } from "./flow.js";
export type {
  ChildStates,
  Children,
  ControlEvent,
  DialEvent,
  Flow,
  FlowDefinition,
  FlowEvent,
  FlowInput,
  FlowKey,
  FlowSinks,
  FlowSurface,
  KeyTapEvent,
  PressEvent,
  Reducer,
  RotateEvent,
} from "./flow.js";
export { level } from "./flows/level.js";
export type { LevelOptions } from "./flows/level.js";
export type { HoldEvent, InputEvent, KeyInput, TapEvent } from "./input.js";
export { renderKeyImage, renderSliceImage } from "./key-image.js";
export { defineLayout, placedSlots } from "./layout.js";
export type {
  BoundFlowSource,
  BoundFlows,
  BoundKeyActions,
  BoundKeySource,
  BoundKeys,
  BoundSinks,
  DeckLayout,
  DialPlacement,
  FlowPlacement,
  FlowPlacementBase,
  KeyPlacement,
  Placement,
  RegionPlacement,
} from "./layout.js";
export { BLANK_KEY, createOverlay } from "./overlay.js";
export type { HeldSlot, Overlay, OverlayChange } from "./overlay.js";
export type { FrameDescription, GlowingFrame, IconDescription, IconName, RingDescription, TextDescription, UnlitFrame } from "./frame.js";
export type { EffectDescription, RenderDescription } from "./render.js";
export { createSourcePoller } from "./polling.js";
export { LONG_PRESS_MS, isLongPress } from "./press.js";
export type { SourcePoller, SourcePollerOptions } from "./polling.js";
export { createRenderScheduler } from "./scheduler.js";
export type { RenderScheduler, RenderSchedulerOptions } from "./scheduler.js";
export { schemaViolations } from "./schema.js";
export type { ArraySchema, DataOf, DataSchema, DataShape, DateSchema, FieldKind, FieldValue, ListShape, ObjectSchema, ScalarKind, ScalarSchema } from "./schema.js";
export { regionSlots } from "./slot.js";
export type { KeyRegion, KeySlot } from "./slot.js";
export { DEFAULT_CADENCE_MS, createSource, defineSource } from "./source.js";
export type {
  DataEvent,
  FailureEvent,
  FetchContext,
  SecretStore,
  Source,
  SourceClient,
  SourceDefinition,
  SourceEvent,
  SourceLog,
  SourceLogEntry,
  SourceOptions,
} from "./source.js";
export { bindActions, bindSources } from "./wiring.js";
export type { ActionStandIn, DialStandIn, KeyStandIn, RegionStandIn, SinkFailure, SinkLog, SinkOptions } from "./wiring.js";
