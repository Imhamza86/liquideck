/**
 * Array positions for data validation. Dense lists can be visited without
 * building a key inventory. A sparse list contributes its first missing
 * position once, then only its remaining own items, so a large empty list
 * costs one diagnostic rather than work for its declared length.
 */

/**
 * Visit own positions and the first missing position in index order.
 * An inherited item never fills a hole. After the first hole, enumerate
 * present names once instead of walking any further absent positions.
 *
 * @param value - A list being checked, before item validation.
 * @returns Positions to check, including at most one absent position.
 * @internal
 */
export function* listSlots(value: readonly unknown[]): Generator<number, void, undefined> {
  const length = value.length;
  for (let index = 0; index < length; index += 1) {
    const present = Object.hasOwn(value, index);
    yield index;
    if (!present) {
      for (const field of Object.getOwnPropertyNames(value)) {
        const ownIndex = Number(field);
        if (Number.isInteger(ownIndex) && ownIndex > index && ownIndex < length && String(ownIndex) === field) yield ownIndex;
      }
      return;
    }
  }
}
