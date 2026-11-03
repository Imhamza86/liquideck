/**
 * The three rings: each list's count in its colour. Zero is dim and still;
 * a count lights it, and past due with a count breathes. A tap opens the
 * list in the cascade and the open ring stays lit; a hold opens Forecast.
 * The look by list is a table; the conditionals left are for values that
 * are not a list: no data yet, zero, stale, an expected change not yet
 * reported.
 */
import { Ring, key, type Color } from "@liquideck/core/next";
import { omnifocus, openForecast, type List } from "../sources/omnifocus.js";
import { roles } from "../roles.js";
import { cascade, openList } from "../state/cascade.js";

// #region ring
const RINGS: Readonly<Record<List, { readonly color: Color; readonly label: string; readonly breathe: number | undefined }>> = {
  pastDue: { color: "#ff3b30", label: "past due", breathe: 1200 },
  dueToday: { color: "#ff9500", label: "due today", breathe: undefined },
  dueSoon: { color: "#ffcc00", label: "due soon", breathe: undefined },
};

export function ring(list: List) {
  const { color, label, breathe } = RINGS[list];
  return key({
    read: (view) => ({ ...view.data(omnifocus), open: openList(view.get(cascade), view.now) === list }),
    role: roles.omnifocus,
    show: ({ value, stale, pending, open }) => {
      const count = value?.[list].length;
      return (
        <Ring
          color={color}
          text={count === undefined ? "…" : String(count)}
          label={stale ? `${label} (stale)` : pending ? `${label} …` : label}
          glow={count || open ? 1 : 0}
          breathe={count ? breathe : undefined}
        />
      );
    },
    tap: cascade.ring(list),
    hold: openForecast(),
  });
}
// #endregion ring
