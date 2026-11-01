/**
 * Slots: the positions on a deck where a surface can host a button.
 *
 * A slot is a place, not a thing in it. A surface (the simulator, the real
 * deck) mounts a button definition at a slot and from then on routes that
 * slot's input to the button and draws the button's descriptions there.
 * Buttons never see their slot: the same definition can be hosted anywhere.
 * A region is a rectangle of slots a flow borrows for a while; the flow
 * never sees the region's place on the deck either, only positions inside it.
 */

/**
 * The position of one key on the deck's key grid.
 *
 * Rows and columns are zero-indexed from the top-left key, the way the Stream
 * Deck app reports coordinates. A valid slot lies inside the key grid of the
 * device it is used on; see `DeviceFacts.keys`.
 *
 * @public
 */
export interface KeySlot {
  /** The row, with `0` at the top. */
  readonly row: number;
  /** The column, with `0` at the left. */
  readonly column: number;
}

/**
 * A rectangle of key slots a flow may borrow: every slot from one corner to
 * the other, both included.
 *
 * `from` is the top-left slot and `to` the bottom-right: a single row from
 * column 4 to column 8 of row 1 has `from` at row 1, column 4 and `to` at
 * row 1, column 8. A flow places its keys relative to `from`, so the same
 * flow reads the same wherever the layout puts its region.
 *
 * @public
 */
export interface KeyRegion {
  /** The region's top-left slot. */
  readonly from: KeySlot;
  /** The region's bottom-right slot, inside the region. */
  readonly to: KeySlot;
}

/**
 * Whether two slots are the same position.
 *
 * @param a - One slot.
 * @param b - Another.
 * @returns `true` when both name the same row and column.
 */
export function sameSlot(a: KeySlot, b: KeySlot): boolean {
  return a.row === b.row && a.column === b.column;
}

/**
 * The map key for a slot, so slots compare by position rather than identity:
 * `"row,column"`.
 *
 * @param slot - The slot.
 * @returns Its key.
 */
export function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * Whether a slot lies inside a region.
 *
 * @param region - The region.
 * @param slot - The slot to test.
 * @returns `true` when the slot is between the region's corners, included.
 */
export function inRegion(region: KeyRegion, slot: KeySlot): boolean {
  return slot.row >= region.from.row && slot.row <= region.to.row && slot.column >= region.from.column && slot.column <= region.to.column;
}

/**
 * Every slot of a region, in reading order: row by row from the top, left
 * to right.
 *
 * @param region - The region.
 * @returns Its slots; empty when `to` lies above or left of `from`.
 *
 * @public
 */
export function regionSlots(region: KeyRegion): readonly KeySlot[] {
  const slots: KeySlot[] = [];
  for (let row = region.from.row; row <= region.to.row; row += 1) {
    for (let column = region.from.column; column <= region.to.column; column += 1) {
      slots.push({ row, column });
    }
  }
  return slots;
}
