/**
 * The key renderer: a render description turned into the image a key shows.
 *
 * Surfaces that paint real pixels (the plugin on the deck, and any viewer
 * that wants to show exactly what the deck shows) need one agreed picture for
 * each description. This module is that agreement. It is pure: the same
 * description and size always produce the same image, so a test can compare
 * images byte for byte and a scheduler can coalesce identical frames.
 *
 * The image is an SVG document, encoded as a base64 `data:` URL. Phase 1
 * (experiment 03) found that the Stream Deck app renders base64 SVG but not
 * inline SVG strings, so this is the only form a key image takes here. It
 * needs no DOM and no canvas, which keeps it inside core's dependency rules.
 */

import type { RenderDescription } from "./render.js";

/** The background behind every key image. */
const BACKGROUND = "#000000";

/** The colour of text on a key. */
const FOREGROUND = "#ffffff";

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
 * The SVG document for a description.
 *
 * @param description - What the key should show.
 * @param size - The key image's width and height, in pixels.
 * @returns A complete SVG document.
 */
function svgFor(description: RenderDescription, size: number): string {
  const fontSize = fontSizeFor(description.text, size);
  const centre = size / 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(size)}" height="${String(size)}" viewBox="0 0 ${String(size)} ${String(size)}">` +
    `<rect width="${String(size)}" height="${String(size)}" fill="${BACKGROUND}"/>` +
    `<text x="${String(centre)}" y="${String(centre)}" font-family="${FONT_FAMILY}" font-size="${String(fontSize)}" font-weight="bold" fill="${FOREGROUND}" text-anchor="middle" dominant-baseline="central">` +
    escapeXml(description.text) +
    `</text>` +
    `</svg>`
  );
}

/**
 * Render a description to the image a key should show.
 *
 * The result is a `data:image/svg+xml;base64,…` URL: a square SVG of the
 * given size with the description drawn on a black background. Text is
 * centred in white and sized to fit. The same description and size always
 * give the same string.
 *
 * @example
 * ```ts
 * const image = renderKeyImage({ type: "text", text: "1" }, deviceFacts(STREAM_DECK_PLUS_XL).keyImageSize);
 * // image starts with "data:image/svg+xml;base64,"
 * ```
 *
 * @param description - What the key should show.
 * @param size - The key image's width and height, in pixels; keys are square.
 * @returns The image as a base64 SVG data URL.
 *
 * @public
 */
export function renderKeyImage(description: RenderDescription, size: number): string {
  return `data:image/svg+xml;base64,${base64(svgFor(description, size))}`;
}
