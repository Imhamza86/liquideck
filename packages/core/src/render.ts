/**
 * Render descriptions: what a button asks a surface to show.
 *
 * A render description is data, not pixels. It is the contract between a
 * button (the controller) and whichever surface draws it (the view), so tests
 * assert on descriptions and never on screenshots. Every surface, headless or
 * real, accepts the same descriptions.
 */

/**
 * A key that shows a single piece of text.
 *
 * The surface chooses the typeface, size and colours; the description only
 * says what to read. A number is shown by formatting it as text first, so a
 * counter showing `1` emits `{ type: "text", text: "1" }`.
 *
 * @public
 */
export interface TextDescription {
  /** Discriminates text from the other kinds of render description. */
  readonly type: "text";
  /** The text to show on the key, exactly as it should read. */
  readonly text: string;
}

/**
 * Every kind of render description a button can emit.
 *
 * Today the only kind is {@link TextDescription}. Later kinds join this union
 * rather than replacing it, so a surface narrows on `type` to draw each one.
 *
 * @public
 */
export type RenderDescription = TextDescription;
