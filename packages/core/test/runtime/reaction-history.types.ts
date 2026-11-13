/** Compile-time author boundary: hosts carry history without interpreting it. */
import type { ReactionHistory } from "../../src/index.js";

/** Author code cannot access runtime-owned observation or storage records. */
export function author(history: ReactionHistory): unknown {
  return {
    // @ts-expect-error Points are hidden inside the opaque transfer token.
    readings: String(history.readings),
    // @ts-expect-error Revision and lineage records belong to the runtime.
    kept: String(history.kept),
  };
}
