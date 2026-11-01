/**
 * The image renderer: a frame description turned into the image a key or a
 * touch-strip slice shows.
 *
 * Surfaces that paint real pixels (the plugin on the deck, and any viewer
 * that wants to show exactly what the deck shows) need one agreed picture for
 * each description. This module is that agreement. It is pure: the same
 * frame and size always produce the same image, so a test can compare images
 * byte for byte. A key is square and a slice is wide; the two entry points
 * differ only in the shape they draw into, and a frame reads the same on
 * either.
 *
 * The image is an SVG document, encoded as a base64 `data:` URL. Phase 1
 * (experiment 03) found that the Stream Deck app renders base64 SVG but not
 * inline SVG strings, on keys and in a slice's pixmap alike, so this is the
 * only form an image takes here. It needs no DOM and no canvas, which keeps
 * it inside core's dependency rules.
 */

import type { FrameDescription, IconDescription, IconName, RingDescription, TextDescription } from "./frame.js";

/** The background behind every key image. */
const BACKGROUND = "#000000";

/** The colour of text on a key. */
const FOREGROUND = "#ffffff";

/**
 * The icons, as SVG path data on a 24 by 24 canvas.
 *
 * Shape from Material Symbols (Apache 2.0): `notifications`. A placeholder
 * set for the examples; see `IconName`.
 */
const ICON_PATHS: Readonly<Record<IconName, string>> = {
  bell: "M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z",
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

/** The ring's radius to the middle of its stroke, as a fraction of the key's shorter side. */
const RING_RADIUS = 0.3;

/** The ring's stroke width, as a fraction of the key's shorter side. */
const RING_STROKE = 0.065;

/**
 * How far above the image's centre the ring's centre sits, as a fraction of
 * the key's shorter side, so the label fits beneath it.
 */
const RING_LIFT = 0.09;

/** The largest font size for the text inside the ring, as a fraction of the key's shorter side. */
const RING_TEXT_SIZE = 0.32;

/**
 * The widest the text inside the ring may be, as a fraction of the ring's
 * inner diameter, before its font shrinks to fit.
 */
const RING_TEXT_WIDTH = 0.8;

/** The largest font size for the label beneath the ring, as a fraction of the key's shorter side. */
const RING_LABEL_SIZE = 0.115;

/** The gap between the ring's outer edge and the middle of the label, as a fraction of the key's shorter side. */
const RING_LABEL_GAP = 0.1;

/**
 * How bright a ring is drawn at rest, as the opacity of the ring, its text
 * and its label at a glow of `0`. At a glow of `1` they are drawn in full;
 * between, the opacity rises with the glow, so a ring that breathes dims and
 * brightens as a whole and a ring at rest reads as dim beside a lit one.
 */
const RING_REST_OPACITY = 0.45;

/**
 * Typefaces for text on a key, in order of preference.
 *
 * The Stream Deck app rasterises the SVG with its own font stack, so the
 * list ends in a generic family that is always present.
 */
const FONT_FAMILY = "Helvetica, Arial, sans-serif";

/**
 * The widest a line of text may be, as a fraction of the image's width,
 * before its font shrinks to fit. Leaves a margin so glyphs never touch the
 * bezel.
 */
const MAX_TEXT_WIDTH = 0.84;

/**
 * The tallest the block of text may be, as a fraction of the image's height.
 * One line of text on a key is this tall; several lines share it.
 */
const MAX_TEXT_HEIGHT = 0.6;

/** The distance between two lines' baselines, as a multiple of the font size. */
const LINE_HEIGHT = 1.2;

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
 * Pick a font size at which the lines of text fit the image.
 *
 * Short text gets the largest size at which the block of lines fits the
 * image's height; longer text shrinks so its longest line's estimated width
 * stays inside the margin.
 *
 * @param lines - The lines of text to size.
 * @param width - The image's width, in pixels.
 * @param height - The image's height, in pixels.
 * @returns The font size, in pixels.
 */
function fontSizeFor(lines: readonly string[], width: number, height: number): number {
  const blockLines = 1 + (lines.length - 1) * LINE_HEIGHT;
  const byHeight = (height * MAX_TEXT_HEIGHT) / blockLines;
  const widest = Math.max(...lines.map(glyphs));
  const byWidth = (width * MAX_TEXT_WIDTH) / (widest * GLYPH_WIDTH_RATIO);
  return Math.floor(Math.min(byHeight, byWidth));
}

/**
 * How many glyphs a line of text shows, counting each user-perceived
 * character once however many code units it takes; never fewer than one,
 * so an empty line still gets a size.
 *
 * @param line - One line of text.
 * @returns The number of glyphs to make room for.
 */
function glyphs(line: string): number {
  return Math.max(1, Array.from(new Intl.Segmenter().segment(line)).length);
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
 * The SVG body for a text frame: the text centred, sized to fit, one line
 * per newline in the description.
 *
 * @param description - The text to show.
 * @param width - The image's width, in pixels.
 * @param height - The image's height, in pixels.
 * @returns SVG elements to place over the background.
 */
function textBody(description: TextDescription, width: number, height: number): string {
  const lines = description.text.split("\n");
  const fontSize = fontSizeFor(lines, width, height);
  const centreX = width / 2;
  const lineGap = fontSize * LINE_HEIGHT;
  const firstY = height / 2 - ((lines.length - 1) * lineGap) / 2;
  const spans = lines
    .map((line, index) => `<tspan x="${String(centreX)}" y="${String(firstY + index * lineGap)}">${escapeXml(line)}</tspan>`)
    .join("");
  return `<text font-family="${FONT_FAMILY}" font-size="${String(fontSize)}" font-weight="bold" fill="${FOREGROUND}" text-anchor="middle" dominant-baseline="central">${spans}</text>`;
}

/**
 * The halo behind a glowing frame: a radial gradient of the colour, centred
 * where the frame is, whose opacity at the centre is the glow and which
 * fades to nothing past the key's edge. Icons and rings share it, so a glow
 * of `0.5` lights a bell and a ring alike.
 *
 * @param colour - The halo's colour, already escaped.
 * @param glow - The glow, already clamped to 0–1.
 * @param centreX - The halo's centre, in pixels from the left.
 * @param centreY - The halo's centre, in pixels from the top.
 * @param side - The image's shorter side, in pixels.
 * @returns The gradient definition and the circle that uses it.
 */
function halo(colour: string, glow: number, centreX: number, centreY: number, side: number): string {
  return (
    `<defs><radialGradient id="glow"><stop offset="0" stop-color="${colour}" stop-opacity="${String(glow)}"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient></defs>` +
    `<circle cx="${String(centreX)}" cy="${String(centreY)}" r="${String(side * GLOW_RADIUS)}" fill="url(#glow)"/>`
  );
}

/**
 * The SVG body for an icon frame: a radial halo whose opacity is the glow,
 * then the icon in its colour, centred. The icon is sized by the image's
 * shorter side, so it reads the same on a key and in a slice.
 *
 * @param description - The icon, colour and glow to show.
 * @param width - The image's width, in pixels.
 * @param height - The image's height, in pixels.
 * @returns SVG elements to place over the background.
 */
function iconBody(description: IconDescription, width: number, height: number): string {
  const colour = escapeXml(description.color);
  const glow = Math.min(1, Math.max(0, description.glow));
  const side = Math.min(width, height);
  const centreX = width / 2;
  const centreY = height / 2;
  const scale = (side * ICON_SCALE) / ICON_CANVAS;
  const offsetX = centreX - (ICON_CANVAS * scale) / 2;
  const offsetY = centreY - (ICON_CANVAS * scale) / 2;
  return (
    halo(colour, glow, centreX, centreY, side) +
    `<path transform="translate(${String(offsetX)} ${String(offsetY)}) scale(${String(scale)})" d="${ICON_PATHS[description.icon]}" fill="${colour}"/>`
  );
}

/**
 * The SVG body for a ring frame: the halo whose opacity is the glow, then
 * the ring stroked in its colour above the image's centre, the text inside
 * it in white, sized to stay inside the ring, and the label beneath it in
 * white small caps, sized to fit the width. The whole drawing is dimmed at
 * rest and brightens with the glow. The ring is sized by the image's shorter
 * side, so it reads the same on a key and in a slice.
 *
 * @param description - The ring's colour, text, label and glow.
 * @param width - The image's width, in pixels.
 * @param height - The image's height, in pixels.
 * @returns SVG elements to place over the background.
 */
function ringBody(description: RingDescription, width: number, height: number): string {
  const colour = escapeXml(description.color);
  const glow = Math.min(1, Math.max(0, description.glow));
  const side = Math.min(width, height);
  const centreX = width / 2;
  const centreY = height / 2 - side * RING_LIFT;
  const radius = side * RING_RADIUS;
  const stroke = side * RING_STROKE;
  const innerWidth = (2 * radius - stroke) * RING_TEXT_WIDTH;
  const textSize = Math.floor(Math.min(side * RING_TEXT_SIZE, innerWidth / (glyphs(description.text) * GLYPH_WIDTH_RATIO)));
  const labelSize = Math.floor(Math.min(side * RING_LABEL_SIZE, (width * MAX_TEXT_WIDTH) / (glyphs(description.label) * GLYPH_WIDTH_RATIO)));
  const labelY = centreY + radius + stroke / 2 + side * RING_LABEL_GAP;
  const opacity = RING_REST_OPACITY + (1 - RING_REST_OPACITY) * glow;
  return (
    halo(colour, glow, centreX, centreY, side) +
    `<g opacity="${String(opacity)}">` +
    `<circle cx="${String(centreX)}" cy="${String(centreY)}" r="${String(radius)}" stroke="${colour}" stroke-width="${String(stroke)}" fill="none"/>` +
    `<text x="${String(centreX)}" y="${String(centreY)}" font-family="${FONT_FAMILY}" font-size="${String(textSize)}" font-weight="bold" fill="${FOREGROUND}" text-anchor="middle" dominant-baseline="central">${escapeXml(description.text)}</text>` +
    `<text x="${String(centreX)}" y="${String(labelY)}" font-family="${FONT_FAMILY}" font-size="${String(labelSize)}" font-weight="bold" font-variant="small-caps" letter-spacing="${String(labelSize * 0.06)}" fill="${FOREGROUND}" text-anchor="middle" dominant-baseline="central">${escapeXml(description.label)}</text>` +
    `</g>`
  );
}

/**
 * The SVG document for a frame.
 *
 * @param frame - What the image should show.
 * @param width - The image's width, in pixels.
 * @param height - The image's height, in pixels.
 * @returns A complete SVG document.
 */
function svgFor(frame: FrameDescription, width: number, height: number): string {
  const body =
    frame.type === "text" ? textBody(frame, width, height) : frame.type === "icon" ? iconBody(frame, width, height) : ringBody(frame, width, height);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}">` +
    `<rect width="${String(width)}" height="${String(height)}" fill="${BACKGROUND}"/>` +
    body +
    `</svg>`
  );
}

/**
 * Render a frame to the image a key should show.
 *
 * The result is a `data:image/svg+xml;base64,…` URL: a square SVG of the
 * given size with the frame drawn on a black background. Text is centred in
 * white and sized to fit, one line per newline; an icon is drawn in its
 * colour over a halo of the same colour whose opacity is the frame's glow; a
 * ring is stroked in its colour over the same halo, its text inside and its
 * label beneath in white small caps, the whole dimmed at rest.
 * The same frame and size always give the same string. An effect
 * description has no single image; the render scheduler turns it into
 * frames first.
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
  return `data:image/svg+xml;base64,${base64(svgFor(frame, size, size))}`;
}

/**
 * Render a frame to the image a touch-strip slice should show.
 *
 * The same drawing as {@link renderKeyImage} in the slice's wide shape: the
 * result is a `data:image/svg+xml;base64,…` URL of the given width and
 * height, text centred and sized to fit the slice, an icon sized by the
 * slice's height. Device facts give the slice's size; the deck takes the
 * image as the one pixmap item of the slice's layout.
 *
 * @example
 * ```ts
 * const { sliceWidth, sliceHeight } = deviceFacts(STREAM_DECK_PLUS_XL).strip;
 * const image = renderSliceImage({ type: "text", text: "volume\n55" }, sliceWidth, sliceHeight);
 * ```
 *
 * @param frame - What the slice should show.
 * @param width - The slice image's width, in pixels.
 * @param height - The slice image's height, in pixels.
 * @returns The image as a base64 SVG data URL.
 *
 * @public
 */
export function renderSliceImage(frame: FrameDescription, width: number, height: number): string {
  return `data:image/svg+xml;base64,${base64(svgFor(frame, width, height))}`;
}
