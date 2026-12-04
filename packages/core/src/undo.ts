/** Authoring for a single saved undo. The runtime alone can open the slot, issue its start, and accept completion. */
import { actionGroup, makeActionDo, type ActionTarget, type RunContext } from "./actions.js";
import { isPlainRecord } from "./plain-record.js";
import type { DataOf, DataShape } from "./shape.js";
import { undoSource } from "./source.js";
import type { ActionDo, Source } from "./types.js";

/** The saved identity, deadline and data shared by both callbacks of an undo. @public */
export interface UndoRecord<Data> {
  /** The unique identity assigned by the deck, for addressing this effect at the service. */
  readonly id: string;
  /** When the effect is due to end, supplied to the service callbacks. */
  readonly at: Date;
  /** The target and any other data the undo needs, in the author's saved shape. */
  readonly data: Data;
}

/** Read the record identity and data from an already validated kept slot. */
export function pendingUndo(value: unknown): UndoRecord<unknown> | undefined {
  const pending = isPlainRecord(value) ? value["pending"] : undefined;
  if (!isPlainRecord(pending)) return undefined;
  const { id, at, data } = pending;
  return typeof id === "string" && at instanceof Date ? { id, at, data } : undefined;
}

/** One protected slot and the only commands that can change it. @public */
export interface Undo<Data> {
  /**
   * Read with `view.data`. `pending` holds the last confirmed record and
   * `stale` reports a storage failure. `expected` marks a pending save, so a
   * missing save reply can leave the key showing saving indefinitely.
   */
  readonly source: Source<{ readonly pending?: UndoRecord<Data> | undefined }> & { readonly patch: never };
  /** Ask to save a new record in an empty slot, then call the author's start with that record once the save is confirmed. */
  start(data: Data, at: Date): ActionDo;
  /** Ask to reverse the matching record and save an empty slot after the author's undo succeeds. */
  undo(id: string): ActionDo;
}

/**
 * Define the saved slot for an action with an undo. A press supplies the data
 * and deadline. The world must confirm a durable save before it runs the
 * start. An explicit undo reverses only the effect identified by that ID.
 * Use a service that can reject a late start for the same ID after undo succeeds.
 *
 * Do not copy saved undo files between profiles or change which account a saved name means
 * while an undo may be owed. Protected hand-over covers builds within one
 * plugin process. A protected slot may stay unreadable while an earlier
 * writer's release is unconfirmed.
 *
 * @param spec - The stable source name, the record's data shape and the service callbacks.
 * @returns The slot's reading source and its start and undo commands.
 * @public
 */
export function defineUndo<const Shape extends DataShape, const Secret extends string = never>(spec: {
  /** Stable kept-source name, unique within the deck. */
  readonly name: string;
  /** The durable shape of the data needed by both service callbacks. */
  readonly shape: Shape;
  /** Secrets made available to both callbacks. */
  readonly secrets?: readonly Secret[];
  /** Begin the effect under the saved ID. The service must reject a start for that ID after undo succeeds, even if the start callback is still running then. */
  readonly start: (record: UndoRecord<DataOf<Shape>>, context: RunContext<Secret>) => void | Promise<void>;
  /** Resolve only once the service has reversed the saved ID's effect or confirmed it absent, and will reject a later start for that ID. */
  readonly undo: (record: UndoRecord<DataOf<Shape>>, context: RunContext<Secret>) => void | Promise<void>;
}): Undo<DataOf<Shape>> {
  const source = undoSource(spec.name, spec.shape);
  const group = actionGroup({ secrets: spec.secrets ?? [] });
  /** Dispatch uses the validated saved record for either callback, independent of the command's input. */
  const target = (kind: "start" | "undo"): ActionTarget => {
    const run = spec[kind];
    return { kind: "action", name: `${source.name}.${kind}`, group, expect: undefined, undo: { source, kind },
      run: (record, context) => run(record as UndoRecord<DataOf<Shape>>, context) };
  };
  const start = target("start");
  const undo = target("undo");
  return Object.freeze({
    // Only the runtime holds the kept-write brand. At runtime patch always refuses.
    source: source as unknown as Undo<DataOf<Shape>>["source"],
    start: (data: DataOf<Shape>, at: Date) => makeActionDo(start, { data, at }, true),
    undo: (id: string) => makeActionDo(undo, id, true),
  });
}
