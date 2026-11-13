/** Runtime-owned transfer records; hosts carry the opaque envelope without interpreting it. */

/**
 * A replacement's transient history. Pass a detached value unchanged to the next
 * mount; its payload is not author data, a persistence format or a stable encoding.
 * Hosts may instead report why a predecessor could not supply its history.
 *
 * @public
 */
export interface ReactionHistory {
  /** Opaque runtime payload. Hosts must not inspect, create or modify its contents. */
  readonly opaque: unknown;
  /** Missing-history cause supplied by the host; absent for a healthy detached reply. */
  readonly unavailable?: "failed" | "timeout";
}

/**
 * One applied operation on a kept source. The final lineage member identifies
 * its owning mounted build; successors retain ancestors and append their own
 * identity. Revision zero is the initial load; every applied write, including
 * an equal-value write or take-back, advances the monotonic counter. Numbers
 * from unrelated lineages never establish order. Identities are transient
 * transfer metadata, never persisted in the user's data files.
 *
 * @internal
 */
export interface KeptRevision {
  /** Owning builds from oldest to newest. */
  readonly lineage: readonly string[];
  /** Applied operation number within the final owning build. */
  readonly revision: number;
}

/**
 * Source persistence evidence at detachment, independently of an earlier
 * reaction reading. A fulfilled save names the revision actually serialized,
 * even if memory advanced while it was pending. Pending saves leave the final
 * file revision unproven. This report neither drains saves nor transfers files.
 * Source names are scoped by the host's profile/storage namespace.
 * A build that has not successfully loaded or written a source forwards its
 * inherited report intact, including sources it never read. Without inherited
 * evidence, a known source has an explicit report with undefined revisions.
 *
 * @internal
 */
export interface KeptRevisionReport {
  /** Kept source's storage name within the mounted profile. */
  readonly name: string;
  /** Revision held by this build, or inherited held evidence before its own load; undefined when neither is known. */
  readonly held: KeptRevision | undefined;
  /** Latest revision confirmed loaded or saved, forwarded unchanged before this build loads; undefined if unknown. */
  readonly saved: KeptRevision | undefined;
  /** An outstanding save can still replace the confirmed saved revision; inherited with the rest of an untouched report. */
  readonly saving: boolean;
}

/**
 * A reaction's last eligible observation at detachment. Plain data lets a
 * surface carry entry history between workers without sharing runtime objects.
 * Names and reading identities must both match; timestamps use the common
 * clock supplied through {@link MountOptions.readingTime}.
 *
 * @internal
 */
export interface ReactionReading {
  /** The reaction's diagnostic identity. */
  readonly name: string;
  /** Opaque identity of the authored derivation, independent of its current branch. */
  readonly reading: string;
  /** The last item, including absence of an active state. */
  readonly item: string | number | undefined;
  /** Time of this observation on the shared reading clock. */
  readonly at: number;
  /** Consulted sources dated by their successful reports; undefined times mean no report. */
  readonly sources: readonly { readonly name: string; readonly at: number | undefined }[];
  /** Applied revision actually used by each kept dependency in this reading. */
  readonly kept: readonly { readonly name: string; readonly revision: KeptRevision | undefined }[];
}


/** Internal snapshot within the cloneable envelope, never part of the package API. @internal */
export interface ReactionSnapshot {
  /** Definitions distinguish missing reactions from reactions without a completed point. */
  readonly reactions: readonly { readonly name: string; readonly reading: string }[];
  /** Last comparison points, including entries performed from readable cached values. */
  readonly readings: readonly ReactionReading[];
  /** Persistence evidence stays independent of the observations that used it. */
  readonly kept: readonly KeptRevisionReport[];
}

/** Wrap only runtime-owned records; object identity has no meaning across workers. @internal */
export function historyOf(snapshot: ReactionSnapshot): ReactionHistory { return { opaque: snapshot }; }

/**
 * Decode a token produced by this runtime. The cast is confined to the trusted
 * host seam: structured cloning preserves these records, and hosts promise to
 * return the payload unchanged. The package API exposes none of its fields.
 *
 * @internal
 */
export function snapshotOf(history: ReactionHistory): ReactionSnapshot { return history.opaque as ReactionSnapshot; }
