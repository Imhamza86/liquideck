/**
 * Flows: the UI state layer.
 *
 * A flow is a reducer in the Elm sense (an event in, a new state out) that
 * also decides what the deck shows for it. The rule for when something is a
 * flow rather than a button: state that only changes a value stays in a
 * button; state that changes what an input does goes in a flow. A dial that
 * adjusts the volume until pressed, then the brightness, is the smallest
 * flow: its state is which level the dial turns, and that state changes
 * what a turn does.
 *
 * Three things make a flow more than a button:
 *
 * - **Actions.** A reducer has no output but its state, yet a level has to
 *   reach a real volume. A flow declares the actions it fires by name and
 *   payload kind (`actions: { set: "number" }`), the layout binds each name
 *   to a sink, and `onEvent` fires them through `act`. Calls on `act` are
 *   recorded while the reducer runs and performed after it returns, so
 *   `onEvent` stays a function of its arguments and a test or a replay runs
 *   with a recorder in place of the sinks.
 * - **Children.** A flow composes other reducers ({@link Reducer}) without
 *   holding their state: the runtime holds it, `route` says which child an
 *   event goes to, and the children's states are handed to `onEvent` and
 *   `surface` to read. A child's sinks are bound under the child's name, so
 *   a level says `act.set(next)` and never knows it is the volume.
 * - **A surface.** `surface(state, children, freshness)` is the pure
 *   function from the flow's state to what it shows: for a flow on a dial,
 *   the frame on the dial's touch-strip slice; for a flow on keys, the frame
 *   on its home key and the keys it lays over the region it borrows.
 *
 * Event locality, decided for the dial and holding for the cascade: an
 * event the flow routes to a child reaches the child first and then the
 * flow's own `onEvent`, the same event, with the child's new state already
 * in `children`. A parent therefore hears a child's change by reading the
 * child's state, never as a separate event; a child cannot emit upward; and
 * a child cannot be shielded from an event the parent routes to it, so a
 * reducer returns its state unchanged for an event that is not its own.
 *
 * A flow on keys hears a tap as the name it gave the key, never as a slot:
 * where its keys lie on the deck is the layout's region, and the flow reads
 * the same whether the layout puts it on the top row or the bottom. The
 * home key, the one the flow always has, is named {@link HOME_KEY}.
 *
 * Sources stay outside this layer: data arrives as an event like a turn
 * does, and as with a button the runtime, not the flow, keeps whether that
 * data is still fresh and hands the mark to `surface`. Time stays outside
 * too: nothing here owns a timer, and a sink that cannot take the device's
 * rate (one event per 50 ms at most, with the ticks of a fast turn batched
 * into it) bounds itself where it is bound.
 */

import type { Freshness } from "./button.js";
import type { FrameDescription } from "./frame.js";
import type { DataOf, DataShape, ScalarKind } from "./schema.js";
import type { KeySlot } from "./slot.js";
import type { DataEvent, SourceEvent } from "./source.js";

/**
 * The dial turned.
 *
 * `ticks` is signed: positive clockwise, negative counter-clockwise. The
 * device reports input on a 50 ms grid, so a fast turn arrives as one event
 * with several ticks rather than as several events; a flow that moves a
 * value by `ticks` therefore moves it by the whole turn at once.
 *
 * @public
 */
export interface RotateEvent {
  /** Discriminates a turn from the other kinds of flow event. */
  readonly type: "rotate";
  /** How far the dial turned: clockwise positive, counter-clockwise negative, never zero. */
  readonly ticks: number;
}

/**
 * The dial was pressed and released.
 *
 * One event for the whole press, as a tap is for a key: the device delivers
 * the dial going down and coming up, and the surface turns the pair into
 * this. Short and long presses as distinct events are a later ticket.
 *
 * @public
 */
export interface PressEvent {
  /** Discriminates a press from the other kinds of flow event. */
  readonly type: "press";
}

/**
 * What a dial can do: turn, or be pressed.
 *
 * @public
 */
export type DialEvent = RotateEvent | PressEvent;

/**
 * One of a flow's keys was tapped.
 *
 * A flow on keys names each key it shows ({@link FlowKey.key}), and a tap
 * comes back as that name: the task's id for a key that stands for a task,
 * {@link HOME_KEY} for the flow's home key. The flow never learns the slot,
 * because where its keys lie is the layout's business, and a flow that read
 * slots would stop reading the same on another deck.
 *
 * @public
 */
export interface KeyTapEvent {
  /** Discriminates a tap from the other kinds of flow event. */
  readonly type: "tap";
  /** The name the flow gave the key that was tapped. */
  readonly key: string;
}

/**
 * What the deck's controls do to a flow: a dial turns or is pressed, or a
 * key is tapped. Everything a flow hears that is not data; what `route` may
 * hand to a child.
 *
 * @public
 */
export type ControlEvent = DialEvent | KeyTapEvent;

/**
 * Every kind of event a flow's `onEvent` can receive: the controls' events,
 * or new data from a source for a flow that accepts data.
 *
 * `Data` is the shape of data the flow accepts, declared by its `accepts`
 * shape. A flow that declares none receives the controls' events alone:
 * `FlowEvent` with no type argument is {@link ControlEvent}.
 *
 * @typeParam Data - The data the flow accepts; `never` for a flow that
 * accepts none.
 *
 * @public
 */
export type FlowEvent<Data = never> = ControlEvent | ([Data] extends [never] ? never : DataEvent<Data>);

/**
 * Everything a surface can hand a live flow: a control's event, or an event
 * of the source the layout feeds it from, data or failure, exactly as the
 * source emitted it. The live flow decides what the definition sees of it:
 * a control's event and new data reach `onEvent`; a failure reaches it not
 * at all and instead marks the data the flow already shows as stale.
 *
 * @public
 */
export type FlowInput = ControlEvent | SourceEvent<unknown>;

/**
 * The name of a flow's home key, as a tap on it reaches `onEvent`.
 *
 * A flow on keys has one key that is always its own, the one the layout
 * names as `home`; it is where a cascade is opened and closed from, and
 * what shows that the cascade is open. The flow's other keys are named by
 * its surface; the home key is named here, once, so a flow writes
 * `event.key === "home"` and nothing else. A key the surface names `"home"`
 * is refused when the surface is placed, so the name is never ambiguous.
 *
 * @public
 */
export const HOME_KEY = "home";

/**
 * The actions a reducer fires, by name, each with the kind of payload it
 * carries: a scalar kind as a source's shape names one (`"number"`), or a
 * record shape for a payload with several fields.
 *
 * The names are the reducer's side of a contract: the layout binds a sink
 * to each, and the sink takes the payload the kind describes. A level that
 * declares `{ set: "number" }` fires `act.set(55)` and is bound at the
 * layout as `{ set: setVolume }`, where `setVolume` takes a number.
 *
 * @public
 */
export type ActionShape = Readonly<Record<string, ScalarKind | DataShape>>;

/**
 * The TypeScript type of an action's payload, from the kind the reducer
 * declared.
 *
 * @typeParam Kind - A scalar kind or a record shape.
 *
 * @public
 */
export type PayloadOf<Kind> = Kind extends "integer" | "number"
  ? number
  : Kind extends "string"
    ? string
    : Kind extends "boolean"
      ? boolean
      : Kind extends DataShape
        ? DataOf<Kind>
        : never;

/**
 * The sinks for a set of actions: one function per action name, taking the
 * payload the action declared.
 *
 * This is both what `onEvent` fires through (`act`) and what the layout
 * binds to the names. Each sink is written as a method so that it is
 * compared bivariantly: a reducer typed for its own actions then stands
 * where a layout holds reducers with the action types erased, as a button
 * typed for its own state stands in a `KeyPlacement`. The layout's check
 * still rejects a sink whose payload type is unrelated to the action's.
 *
 * @typeParam Actions - The actions, as the reducer declared them.
 *
 * @public
 */
export type Act<Actions extends ActionShape> = [Actions] extends [never]
  ? NoEntries
  : {
      readonly [Name in keyof Actions]: { sink(payload: PayloadOf<Actions[Name]>): void }["sink"];
    };

/**
 * A record with nothing in it: the `act` of a reducer that declares no
 * actions, or the children's states of a flow that composes no children.
 * Written as an index signature of `never` rather than as `{}`, so that
 * firing an undeclared action or reading a missing child is a type error.
 *
 * @public
 */
export type NoEntries = Readonly<Record<string, never>>;

/**
 * A reducer: a piece of deck state with no surface of its own, written to be
 * composed as a child of a flow.
 *
 * The runtime holds its state; the flow that composes it routes events to
 * it and reads its state. It receives the controls' events, never data.
 *
 * @typeParam State - The data the reducer keeps between events.
 * @typeParam Actions - The actions it fires; none by default.
 *
 * @public
 */
export interface Reducer<State, Actions extends ActionShape = never> {
  /** The actions this reducer fires, by name and payload kind. Absent for a reducer that fires none. */
  readonly actions?: Actions;

  /** The state a freshly mounted reducer starts in. */
  readonly initialState: State;

  /**
   * How an event changes the state, and which actions to fire for it.
   *
   * Pure: given the same state and event it returns the same next state and
   * fires the same actions. Return `state` unchanged for an event that is
   * not this reducer's own; a flow that routes an event here cannot keep it
   * from arriving.
   *
   * @param state - The state before the event.
   * @param event - The control's event the flow routed here.
   * @param act - The actions, to fire by name. Calls are recorded and
   * performed once the reducer has returned.
   * @returns The state after the event.
   */
  onEvent(state: State, event: FlowEvent, act: Act<Actions>): State;
}

/**
 * Author a reducer.
 *
 * Returns the reducer unchanged; it exists so the state type is inferred
 * from `initialState` and the action names from `actions`, and so a file
 * reads as "this defines a reducer".
 *
 * @typeParam State - Inferred from `initialState`.
 * @typeParam Actions - Inferred from `actions`; `never` when there are none.
 * @param reducer - The reducer's initial state, event handling and actions.
 * @returns The same reducer, typed for composing.
 *
 * @public
 */
export function defineReducer<State, const Actions extends ActionShape = never>(
  reducer: Reducer<State, Actions>,
): Reducer<State, Actions> {
  return reducer;
}

/**
 * The reducers a flow composes, by the names the flow gives them.
 *
 * @public
 */
export type Children = Readonly<Record<string, Reducer<unknown, ActionShape>>>;

/**
 * The state of each of a flow's children, by name: what `onEvent` and
 * `surface` read of them.
 *
 * @typeParam C - The flow's children.
 *
 * @public
 */
export type ChildStates<C extends Children> = [C] extends [never]
  ? NoEntries
  : {
      readonly [Name in keyof C]: C[Name] extends Reducer<infer State, ActionShape> ? State : never;
    };

/**
 * One key a flow on keys shows inside the region it borrows.
 *
 * The position is relative to the region's top-left slot, so the flow is
 * written without knowing where on the deck the layout put it. The name is
 * what a tap on the key comes back as ({@link KeyTapEvent.key}); a flow that
 * shows one key per record of its data names each key by the record's id, so
 * the tap says which record was meant.
 *
 * @public
 */
export interface FlowKey {
  /** Where the key sits inside the region, from the region's top-left slot at row 0, column 0. */
  readonly at: KeySlot;
  /**
   * The key's name within the flow, unique among the keys the surface shows
   * and never {@link HOME_KEY}; what a tap on it carries.
   */
  readonly key: string;
  /** What the key shows. */
  readonly show: FrameDescription;
}

/**
 * What a flow shows at one step.
 *
 * For a flow on a dial: the frame on the dial's touch-strip slice, or no
 * frame to leave the slice as it is. For a flow on keys: the frame on its
 * home key, and the keys it lays over its region. A surface that lists no
 * keys has given the region back: the keys the layout placed under it show
 * themselves again, with the state they kept while covered.
 *
 * @public
 */
export interface FlowSurface {
  /** What the dial's strip slice shows. */
  readonly strip?: FrameDescription;
  /** What the flow's home key shows; a blank key when absent. */
  readonly home?: FrameDescription;
  /**
   * The keys the flow lays over its region, each at a position inside it.
   * While any are listed the whole region is the flow's, and a slot of it
   * no key is listed on is blank. None, or an empty list, gives the region
   * back.
   */
  readonly keys?: readonly FlowKey[];
}

/**
 * Everything that makes one kind of flow behave the way it does.
 *
 * Like a button definition it is plain data plus pure functions and holds no
 * state, so one definition can be mounted many times.
 *
 * @typeParam State - The flow's own state: for a mode-switching dial, which
 * child the dial turns.
 * @typeParam Data - The data the flow accepts from a source; `never` for a
 * flow that accepts none.
 * @typeParam Actions - The actions the flow itself fires.
 * @typeParam C - The children it composes.
 *
 * @public
 */
export interface FlowDefinition<State, Data = never, Actions extends ActionShape = never, C extends Children = never> {
  /**
   * The shape of data this flow accepts, as a button's `accepts` is written.
   * Absent for a flow that shows no data.
   */
  readonly accepts?: DataShape;

  /** The actions the flow itself fires, by name and payload kind. Absent for none. */
  readonly actions?: Actions;

  /**
   * The reducers the flow composes, by name. The runtime holds each one's
   * state; the flow reads it through the `children` argument of `onEvent`
   * and `surface`, and routes events to one through `route`.
   */
  readonly children?: C;

  /** The state a freshly mounted flow starts in. */
  readonly initialState: State;

  /**
   * Which child, if any, a control's event goes to before the flow's own
   * `onEvent` sees it. Data is the flow's own and is never routed, so a
   * child receives the controls' events alone.
   *
   * Pure. Absent for a flow with no children, or one that routes nothing.
   *
   * @param state - The flow's state before the event.
   * @param event - The event that arrived.
   * @param children - The children's states before the event.
   * @returns The name of the child to hand the event to first, or
   * `undefined` to keep it for the flow alone.
   */
  route?(state: State, event: ControlEvent, children: ChildStates<C>): (keyof C & string) | undefined;

  /**
   * How an event changes the flow's own state, and which of its own actions
   * to fire for it.
   *
   * Pure, as a reducer's `onEvent` is. Called after the routed child, if
   * any, has reduced the same event, so `children` already holds that
   * child's new state.
   *
   * @param state - The flow's state before the event.
   * @param event - The event that arrived.
   * @param act - The flow's own actions, to fire by name.
   * @param children - The children's states, the routed child's updated.
   * @returns The flow's state after the event.
   */
  onEvent(state: State, event: FlowEvent<Data>, act: Act<Actions>, children: ChildStates<C>): State;

  /**
   * What the flow shows for a state.
   *
   * Pure: the same states and freshness always give the same surface.
   *
   * @param state - The flow's state.
   * @param children - The children's states.
   * @param freshness - Whether the data the flow shows is current or stale,
   * as the runtime knows it. A flow that shows no data, or one with one
   * look for both, leaves it unread.
   * @returns What the surface should show for the flow.
   */
  surface(state: State, children: ChildStates<C>, freshness: Freshness): FlowSurface;
}

/**
 * Author a flow definition.
 *
 * Returns the definition unchanged; it exists so the state type is inferred
 * from `initialState`, the data type from `accepts`, the action names from
 * `actions` and the children's types from `children`, and so a file in
 * `src/flows/` reads as "this file defines a flow".
 *
 * @example
 * ```ts
 * export const avDial = defineFlow({
 *   children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
 *   initialState: "volume" as "volume" | "brightness",
 *   onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
 *   route: (mode) => mode,
 *   surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
 * });
 * ```
 *
 * @typeParam State - Inferred from `initialState`.
 * @typeParam Shape - Inferred from `accepts`; `never` when there is none.
 * @typeParam Actions - Inferred from `actions`; `never` when there are none.
 * @typeParam C - Inferred from `children`; `never` when there are none.
 * @param definition - The flow's state, routing, event handling and surface.
 * @returns The same definition, typed for placing on a layout.
 *
 * @public
 */
export function defineFlow<
  State,
  const Shape extends DataShape = never,
  const Actions extends ActionShape = never,
  const C extends Children = never,
>(
  definition: FlowDefinition<State, DataOf<Shape>, Actions, C> & { readonly accepts?: Shape },
): FlowDefinition<State, DataOf<Shape>, Actions, C> {
  return definition;
}

/**
 * A sink bound to one action: it takes the action's payload. The parameter
 * is `never` so that a sink of any payload type can stand here once the
 * layout's types have checked it against the action's kind.
 *
 * @public
 */
export type ActionSink = (payload: never) => void;

/**
 * The sinks bound to a flow's actions, by name, as a layout or a surface
 * holds them with the types erased: the flow's own actions at the top
 * level, and a child's under the child's name.
 *
 * @public
 */
export interface ActionSinks {
  /** The sink for an action, or the sinks for a child's actions. */
  readonly [name: string]: ActionSink | ActionSinks;
}

/**
 * The sinks a layout must bind for a flow: one per action the flow declares,
 * and under each child's name, one per action that child declares. A child
 * that declares no actions needs no entry.
 *
 * This is what `defineLayout` checks a placement's `actions` against.
 *
 * @typeParam Actions - The flow's own actions.
 * @typeParam C - The flow's children.
 *
 * @public
 */
export type FlowSinks<Actions extends ActionShape, C extends Children> = ([Actions] extends [never] ? unknown : Act<Actions>) &
  ([C] extends [never]
    ? unknown
    : {
        readonly [Name in keyof C as C[Name] extends Reducer<unknown, infer ChildActions>
          ? [ChildActions] extends [never]
            ? never
            : Name
          : never]: C[Name] extends Reducer<unknown, infer ChildActions> ? Act<ChildActions> : never;
      });

/**
 * A live flow: one mounted instance of a {@link FlowDefinition} with its own
 * state, its children's states, the sinks its actions reach, and the
 * freshness of the data it shows.
 *
 * Surfaces drive it through two calls, as they drive a button:
 * {@link Flow.surface} for the first draw, then {@link Flow.deliver} for each
 * event.
 *
 * @public
 */
export interface Flow {
  /**
   * Describe what the flow shows right now, without changing it.
   *
   * @returns The surface for the current state.
   */
  surface(): FlowSurface;

  /**
   * Apply an event and describe what the flow shows afterwards.
   *
   * A control's event goes to the child `route` names, if any, then to the
   * flow's own `onEvent`; the actions either fired are then performed, in
   * the order they were fired. If a reducer throws, nothing is fired and no
   * state changes. A source's data event reaches `onEvent` too, and marks
   * the data fresh. A source's failure reaches `onEvent` not at all: the
   * state is kept, and if data has arrived before, it is marked stale, so
   * the flow keeps showing its last data with the look its surface gives
   * stale data.
   *
   * @param event - What arrived: a control's event, or an event of the
   * source the layout feeds the flow from.
   * @returns The surface for the state afterwards.
   */
  deliver(event: FlowInput): FlowSurface;
}

/**
 * Every action a flow definition declares, as dotted names: the flow's own
 * actions by name, a child's as `child.action`.
 *
 * @param definition - The flow.
 * @returns The names, the flow's own first, then each child's in order.
 */
function declaredActions(definition: FlowDefinition<unknown, unknown, ActionShape, Children>): string[] {
  const names = Object.keys(definition.actions ?? {});
  for (const [child, reducer] of Object.entries(definition.children ?? {})) {
    names.push(...Object.keys(reducer.actions ?? {}).map((name) => `${child}.${name}`));
  }
  return names;
}

/**
 * Every sink a bound table holds, as dotted names, and the function under
 * each.
 */
function boundSinks(sinks: ActionSinks, prefix = ""): Map<string, ActionSink> {
  const found = new Map<string, ActionSink>();
  for (const [name, sink] of Object.entries(sinks)) {
    if (typeof sink === "function") {
      found.set(`${prefix}${name}`, sink);
    } else {
      for (const [inner, fn] of boundSinks(sink, `${prefix}${name}.`)) {
        found.set(inner, fn);
      }
    }
  }
  return found;
}

/**
 * Mount a flow definition as a live flow with fresh state, its actions
 * bound to sinks.
 *
 * Every action the definition declares, its own and its children's, must
 * have a sink, and nothing else may: the layout's types check this where
 * the layout is written, and this is where the erasure is checked again.
 *
 * @param definition - The flow to mount.
 * @param sinks - The sinks for its actions: its own by name, a child's under
 * the child's name.
 * @returns A live flow a surface can drive.
 * @throws RangeError when an action the flow declares has no sink, or a sink
 * is given for an action it does not declare.
 *
 * @public
 */
export function createFlow<State, Data, Actions extends ActionShape, C extends Children>(
  definition: FlowDefinition<State, Data, Actions, C>,
  sinks: ActionSinks = {},
): Flow {
  // The layout's types hold the definition's parameters; a live flow is
  // where that erasure is undone, so the runtime reads it as the erased shape.
  const erased = definition as FlowDefinition<unknown, unknown, ActionShape, Children>;
  const declared = declaredActions(erased);
  const bound = boundSinks(sinks);
  for (const name of declared) {
    if (!bound.has(name)) {
      throw new RangeError(`The flow fires the action ${JSON.stringify(name)}, but no sink is bound to it.`);
    }
  }
  for (const name of bound.keys()) {
    if (!declared.includes(name)) {
      throw new RangeError(`A sink is bound to ${JSON.stringify(name)}, but the flow declares no such action.`);
    }
  }

  let state: unknown = erased.initialState;
  /** Whether a source has delivered data to this flow yet. */
  let hasData = false;
  let stale = false;
  const children = erased.children ?? {};
  const childStates: Record<string, unknown> = Object.fromEntries(
    Object.entries(children).map(([name, child]) => [name, child.initialState]),
  );

  /**
   * An `act` for one table of sinks: each call is recorded as a function
   * that performs it, so nothing reaches a sink until the reduce is over.
   */
  function recorder(prefix: string, recorded: (() => void)[]): Act<ActionShape> {
    return new Proxy<Record<string, (payload: never) => void>>({}, {
      get: (_target, name) => (payload: never) => {
        const sink = bound.get(`${prefix}${String(name)}`);
        if (sink === undefined) {
          throw new RangeError(`The flow fired ${JSON.stringify(`${prefix}${String(name)}`)}, an action it does not declare.`);
        }
        recorded.push(() => {
          sink(payload);
        });
      },
    });
  }

  const look = (): FlowSurface => erased.surface(state, childStates, { stale });

  return {
    surface: look,
    deliver(event) {
      if (event.type === "failure") {
        // Nothing new to show: keep the last data, and mark it stale if
        // there is any. Before the first data there is nothing to mark.
        stale = hasData;
        return look();
      }
      if (event.type === "data") {
        hasData = true;
        stale = false;
      }
      const recorded: (() => void)[] = [];
      let nextChildStates = childStates;
      // A child reduces the controls' events alone; data is the flow's own.
      if (event.type !== "data") {
        const name = erased.route?.(state, event, childStates);
        if (name !== undefined) {
          const child = children[name];
          if (child === undefined) {
            throw new RangeError(`The flow routed an event to ${JSON.stringify(name)}, a child it does not have.`);
          }
          nextChildStates = { ...childStates, [name]: child.onEvent(childStates[name], event, recorder(`${name}.`, recorded)) };
        }
      }
      const next = erased.onEvent(state, event, recorder("", recorded), nextChildStates);
      state = next;
      Object.assign(childStates, nextChildStates);
      for (const fire of recorded) {
        fire();
      }
      return look();
    },
  };
}
