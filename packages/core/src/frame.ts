/**
 * Frames: what a key shows at one instant.
 *
 * A frame is a render description a surface can draw as it is, with no time
 * involved: text, an icon, or a ring. Frames are what effects produce and what the
 * render scheduler hands to a surface. They live apart from the other
 * description kinds so an effect can produce them without the effect module
 * and the description module depending on each other.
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
 * The icons a key can show.
 *
 * This is a placeholder set, just what the example buttons need, drawn by
 * core's key renderer. It is not an icon system: there is no registry and no
 * user-supplied artwork yet, and names join this union only when an example
 * needs them.
 *
 * @public
 */
export type IconName = "bell";

/**
 * A key that shows an icon in a colour, with a glow around it.
 *
 * The icon is drawn in `color` on the key's black background. `glow` is how
 * strongly a halo of the same colour lights up behind it, from `0` (none; the
 * icon at rest) to `1` (the brightest the surface draws). An effect animates
 * a key by emitting icon frames whose `glow` changes over time. A value
 * outside 0–1 is clamped when drawn, but an effect should stay inside the
 * range: frames are compared field by field, so a glow of `1.2` and one of
 * `1` draw alike yet count as different frames.
 *
 * @public
 */
export interface IconDescription {
  /** Discriminates an icon from the other kinds of render description. */
  readonly type: "icon";
  /** Which icon to draw. */
  readonly icon: IconName;
  /** The icon's colour, as a CSS colour string such as `"#ff3b30"`. */
  readonly color: string;
  /**
   * The halo's strength behind the icon, from `0` (none) to `1` (brightest).
   * Clamped to that range when drawn.
   */
  readonly glow: number;
}

/**
 * A key that shows a ring in a colour with a short text inside it and a small
 * label beneath, with a glow around it: the shape of a count complication,
 * such as "3" inside a red ring over the label "past due".
 *
 * The ring, the text and the label are drawn on the key's black background;
 * the surface chooses the ring's thickness, the typefaces, the sizes and the
 * label's small caps, so the description only says what the key shows. `glow`
 * follows the icon's scale: how strongly a halo of the ring's colour lights up
 * behind it, from `0` (none; the ring at rest, drawn dim) to `1` (the
 * brightest the surface draws), clamped when drawn. A still ring at a chosen
 * glow is a frame; a ring that breathes is an effect emitting ring frames
 * whose `glow` changes over time.
 *
 * @public
 */
export interface RingDescription {
  /** Discriminates a ring from the other kinds of render description. */
  readonly type: "ring";
  /** The colour of the ring and its halo, as a CSS colour string such as `"#ff3b30"`. */
  readonly color: string;
  /** The short text inside the ring, exactly as it should read: a count, usually. */
  readonly text: string;
  /** The label beneath the ring, exactly as it should read; the surface sets it in small caps. */
  readonly label: string;
  /**
   * The halo's strength behind the ring, from `0` (none) to `1` (brightest).
   * Clamped to that range when drawn.
   */
  readonly glow: number;
}

/**
 * The frame kinds that carry a `glow`: the ones an effect can light up and
 * dim over time without changing anything else about them.
 *
 * @public
 */
export type GlowingFrame = IconDescription | RingDescription;

/**
 * A glowing frame kind without its `glow`: what such a frame is apart from
 * how lit it is. An effect that owns the glow, such as the pulse, takes one
 * of these and produces the frame by adding the glow it computes.
 *
 * @public
 */
export type UnlitFrame = Omit<IconDescription, "glow"> | Omit<RingDescription, "glow">;

/**
 * What a key shows at one instant: a description a surface can draw as it
 * is, with no time involved.
 *
 * Frames are what effects produce and what the render scheduler hands to a
 * surface. Later kinds join this union rather than replacing it, so a surface
 * narrows on `type` to draw each one.
 *
 * @public
 */
export type FrameDescription = TextDescription | IconDescription | RingDescription;
