/**
 * The key renderer: a render description turned into the image a key shows.
 *
 * Surfaces that paint real pixels (the plugin on the deck, and any viewer
 * that wants to show exactly what the deck shows) need one agreed picture for
 * each description. This module is that agreement. It is pure: the same
 * frame and size always produce the same image, so a test can compare images
 * byte for byte.
 *
 * The image is an SVG document, encoded as a base64 `data:` URL. Phase 1
 * (experiment 03) found that the Stream Deck app renders base64 SVG but not
 * inline SVG strings, so this is the only form a key image takes here. It
 * needs no DOM and no canvas, which keeps it inside core's dependency rules.
 */

import type { FrameDescription, IconDescription, IconName, TextDescription } from "./frame.js";

/** The background behind every key image. */
const BACKGROUND = "#000000";

/** The colour of text on a key. */
const FOREGROUND = "#ffffff";

/**
 * The icons, as SVG path data on a 24 by 24 canvas.
 *
 * Shapes from Material Symbols (Apache 2.0): `notifications` and `warning`.
 * A placeholder set for the examples; see `IconName`.
 */
const ICON_PATHS: Readonly<Record<IconName, string>> = {
  bell: "M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z",
  warning: "M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z",
};

/** The side of the icon's 24-unit canvas. */
const ICON_CANVAS = 24;

/** How much of the key an icon spans, as a fraction of the key's side. */
const ICON_SCALE = 0.5;

/**
 * How far the glow's halo reaches from the key's centre, as a fraction of
 * the key's side. Past the key's edge, so the halo fills the corners at full
 * glow rather than showing as a disc.
 */
const GLOW_RADIUS = 0.7;

/**
 * Typefaces for text on a key, in order of preference.
 *
 * The Stream Deck app rasterises the SVG with its own font stack, so the
 * list ends in a generic family that is always present.
 */
const FONT_FAMILY = "Helvetica, Arial, sans-serif";

/**
 * The widest a text run may be, as a fraction of the key, before its font
 * shrinks to fit. Leaves a margin so glyphs never touch the bezel.
 */
const MAX_TEXT_WIDTH = 0.84;

/** The tallest a text run may be, as a fraction of the key. */
const MAX_TEXT_HEIGHT = 0.6;

/**
 * The average width of a glyph relative to the font size, for the typefaces
 * above. Used to pick a font size that fits the text, without measuring it.
 */
const GLYPH_WIDTH_RATIO = 0.6;

/**
 * Escape text for use as SVG character data.
 *
 * @param text - Arbitrary text from a description.
 * @returns The text with every XML-significant character escaped.
 */
function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * Pick a font size at which the text fits the key.
 *
 * Short text gets the largest size that fits the key's height; longer text
 * shrinks so its estimated width stays inside the margin.
 *
 * @param text - The text to size.
 * @param size - The key image's width and height, in pixels.
 * @returns The font size, in pixels.
 */
function fontSizeFor(text: string, size: number): number {
  const byHeight = size * MAX_TEXT_HEIGHT;
  const glyphs = Math.max(1, Array.from(new Intl.Segmenter().segment(text)).length);
  const byWidth = (size * MAX_TEXT_WIDTH) / (glyphs * GLYPH_WIDTH_RATIO);
  return Math.floor(Math.min(byHeight, byWidth));
}

/**
 * Encode a string as base64, byte by byte over its UTF-8 form.
 *
 * `btoa` alone handles only Latin-1 text, so the string is encoded to UTF-8
 * first and each byte becomes one character for it. Works in Node and in a
 * browser alike.
 *
 * @param text - The text to encode.
 * @returns The base64 encoding of the text's UTF-8 bytes.
 */
function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/**
 * The SVG body for a text frame: the text centred, sized to fit.
 *
 * @param description - The text to show.
 * @param size - The key image's width and height, in pixels.
 * @returns SVG elements to place over the background.
 */
function textBody(description: TextDescription, size: number): string {
  const fontSize = fontSizeFor(description.text, size);
  const centre = size / 2;
  return (
    `<text x="${String(centre)}" y="${String(centre)}" font-family="${FONT_FAMILY}" font-size="${String(fontSize)}" font-weight="bold" fill="${FOREGROUND}" text-anchor="middle" dominant-baseline="central">` +
    escapeXml(description.text) +
    `</text>`
  );
}

/**
 * The SVG body for an icon frame: a radial halo whose opacity is the glow,
 * then the icon in its colour, centred.
 *
 * @param description - The icon, colour and glow to show.
 * @param size - The key image's width and height, in pixels.
 * @returns SVG elements to place over the background.
 */
function iconBody(description: IconDescription, size: number): string {
  const colour = escapeXml(description.color);
  const glow = Math.min(1, Math.max(0, description.glow));
  const centre = size / 2;
  const scale = (size * ICON_SCALE) / ICON_CANVAS;
  const offset = centre - (ICON_CANVAS * scale) / 2;
  return (
    `<defs><radialGradient id="glow"><stop offset="0" stop-color="${colour}" stop-opacity="${String(glow)}"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient></defs>` +
    `<circle cx="${String(centre)}" cy="${String(centre)}" r="${String(size * GLOW_RADIUS)}" fill="url(#glow)"/>` +
    `<path transform="translate(${String(offset)} ${String(offset)}) scale(${String(scale)})" d="${ICON_PATHS[description.icon]}" fill="${colour}"/>`
  );
}

/**
 * The SVG document for a frame.
 *
 * @param frame - What the key should show.
 * @param size - The key image's width and height, in pixels.
 * @returns A complete SVG document.
 */
function svgFor(frame: FrameDescription, size: number): string {
  const body = frame.type === "text" ? textBody(frame, size) : iconBody(frame, size);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 ${String(size)} ${String(size)}">` +
    `<rect width="${String(size)}" height="${String(size)}" fill="${BACKGROUND}"/>` +
    body +
    `</svg>`
  );
}

/**
 * Render a frame to the image a key should show.
 *
 * The result is a `data:image/svg+xml;base64,…` URL: a square SVG of the
 * given size with the frame drawn on a black background. Text is centred in
 * white and sized to fit; an icon is drawn in its colour over a halo of the
 * same colour whose opacity is the frame's glow. The same frame and size
 * always give the same string. An effect description has no single image;
 * the render scheduler turns it into frames first.
 *
 * @example
 * ```ts
 * const image = renderKeyImage({ type: "text", text: "1" }, deviceFacts(STREAM_DECK_PLUS_XL).keyImageSize);
 * // image starts with "data:image/svg+xml;base64,"
 * ```
 *
 * @param frame - What the key should show.
 * @param size - The key image's width and height, in pixels; keys are square.
 * @returns The image as a base64 SVG data URL.
 *
 * @public
 */
export function renderKeyImage(frame: FrameDescription, size: number): string {
  return `data:image/svg+xml;base64,${base64(svgFor(frame, size))}`;
}
