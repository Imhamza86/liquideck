/**
 * Own array positions for data validation. A missing position is not an
 * inherited value, and a large empty list must cost only one diagnostic,
 * rather than allocating work in proportion to its declared length.
 */

/**
 * Present indices in array order and the first hole, if any.
 *
 * @param value - A list being checked, before item validation.
 * @returns Its own positions and at most one missing position to diagnose.
 * @internal
 */
export function listSlots(value: readonly unknown[]): { readonly indices: readonly number[]; readonly missing: number | undefined } {
  const indices = Object.getOwnPropertyNames(value)
    .filter((field) => field !== "length" && String(Number(field)) === field && Number.isInteger(Number(field)) && Number(field) >= 0 && Number(field) < value.length)
    .map(Number);
  const gap = indices.findIndex((index, position) => index !== position);
  return { indices, missing: gap >= 0 ? gap : indices.length < value.length ? indices.length : undefined };
}
