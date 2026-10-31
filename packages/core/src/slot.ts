/**
 * Slots: the positions on a deck where a surface can host a button.
 *
 * A slot is a place, not a thing in it. A surface (the simulator, the real
 * deck) mounts a button definition at a slot and from then on routes that
 * slot's input to the button and draws the button's descriptions there.
 * Buttons never see their slot: the same definition can be hosted anywhere.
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
