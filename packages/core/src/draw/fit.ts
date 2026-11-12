/**
 * Text that fits its box: wrapped at spaces onto at most a few lines, sized
 * to the largest font that fits, and truncated with `…` when even the
 * smallest size does not. The parts use it, so a deck never hand-writes a
 * word wrap or a character cut for a key.
 *
 * There is no font to measure against in a headless deck, nor in the
 * plugin, so widths are estimated: every glyph is taken as
 * {@link GLYPH_WIDTH_RATIO} of the font size, which holds for the bold sans
 * faces the Stream Deck app draws with. A glyph is a user-perceived
 * character, so an emoji or a flag counts once.
 *
 * Words are never broken mid-word. A word too long for a line at the
 * smallest size is cut with `…`, so what a key shows is always the text as
 * written, or a prefix of it ending in `…`.
 */

/**
 * The average width of a glyph relative to the font size.
 */
export const GLYPH_WIDTH_RATIO = 0.6;

/**
 * The distance between two lines' baselines, as a multiple of the font size.
 */
export const LINE_HEIGHT = 1.2;

/** The mark a truncated text ends with. */
const ELLIPSIS = "…";

/**
 * Where text must fit, and the sizes it may take.
 */
export interface TextBox {
  /** The widest a line may be, in pixels. */
  readonly width: number;
  /** The tallest the block of lines may be, in pixels. */
  readonly height: number;
  /** The most lines the text may take. */
  readonly maxLines: number;
  /** The largest font size, in pixels. */
  readonly maxSize: number;
  /** The smallest font size, in pixels; below it the text is truncated instead. */
  readonly minSize: number;
}

/**
 * Text fitted to a box: its lines, in order, and the font size they share.
 */
export interface FittedText {
  readonly lines: readonly string[];
  readonly fontSize: number;
}

const segmenter = new Intl.Segmenter();

/**
 * A text's glyphs, as user-perceived characters.
 *
 * @param text - Any text.
 * @returns Its graphemes in order.
 */
function graphemes(text: string): readonly string[] {
  return Array.from(segmenter.segment(text), (segment) => segment.segment);
}

/**
 * How many glyphs fit on one line of a width at a font size.
 *
 * @param width - The line's width, in pixels.
 * @param fontSize - The font size, in pixels.
 * @returns The number of glyphs, at least one.
 */
function glyphsPerLine(width: number, fontSize: number): number {
  return Math.max(1, Math.floor(width / (fontSize * GLYPH_WIDTH_RATIO)));
}

/**
 * How many lines of a font size fit in a height.
 *
 * @param height - The block's height, in pixels.
 * @param fontSize - The font size, in pixels.
 * @returns The number of lines, at least one.
 */
function linesInHeight(height: number, fontSize: number): number {
  return Math.max(1, Math.floor((height - fontSize) / (fontSize * LINE_HEIGHT)) + 1);
}

/**
 * Cut a text to at most a number of glyphs, ending it in `…` when it was cut.
 *
 * @param text - One line of text.
 * @param glyphs - The most glyphs it may show, `…` included.
 * @returns The text, or its prefix and `…`.
 */
function truncate(text: string, glyphs: number): string {
  const all = graphemes(text);
  if (all.length <= glyphs) return text;
  return `${all.slice(0, Math.max(0, glyphs - 1)).join("").trimEnd()}${ELLIPSIS}`;
}

/**
 * The text without the whitespace after its last word. That whitespace
 * starts no line of its own: `"Foo\n"` is one line. The one rule
 * {@link fitText} and {@link breakLines} share, so a part sizing room for a
 * text's lines agrees with how the text is then drawn.
 *
 * @param text - The text.
 * @returns The text up to its last word.
 */
function withoutTrailingSpace(text: string): string {
  return text.trimEnd();
}

/**
 * How many lines the author's own line breaks (`\n`) give a text, counted
 * as {@link fitText} counts them, before any wrapping at spaces.
 *
 * @param text - The text.
 * @returns At least 1.
 */
export function breakLines(text: string): number {
  return withoutTrailingSpace(text).split("\n").length;
}

/**
 * Wrap text at spaces onto lines of at most a number of glyphs. A newline
 * in the text always starts a new line.
 *
 * @param text - The text to wrap.
 * @param perLine - The most glyphs a line may hold.
 * @returns The lines, and whether some word alone was too long for a line.
 */
function wrap(text: string, perLine: number): { readonly lines: readonly string[]; readonly overlong: boolean } {
  const lines: string[] = [];
  let overlong = false;
  for (const paragraph of text.split("\n")) {
    const words = paragraph.split(/\s+/u).filter((word) => word !== "");
    let line = "";
    for (const word of words) {
      if (graphemes(word).length > perLine) overlong = true;
      const candidate = line === "" ? word : `${line} ${word}`;
      if (line !== "" && graphemes(candidate).length > perLine) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return { lines, overlong };
}

/**
 * Fit text to a box: the largest font size from `maxSize` down to `minSize`
 * at which the text wraps at spaces onto at most `maxLines` lines that fit
 * the box's width and height. When none does, the text is drawn at
 * `minSize`, each overlong word cut with `…`, and cut after the last line
 * that fits, that line ending in `…`.
 *
 * @example
 * ```ts
 * fitText("Renew passport application", { width: 121, height: 90, maxLines: 3, maxSize: 30, minSize: 12 });
 * // { lines: ["Renew", "passport", "application"], fontSize: 18 }
 * ```
 *
 * @param text - The text, with `\n` for a line break the author wants.
 * @param box - Where it must fit.
 * @returns The lines and their font size.
 */
export function fitText(text: string, box: TextBox): FittedText {
  const trimmed = withoutTrailingSpace(text);
  for (let fontSize = Math.floor(box.maxSize); fontSize > box.minSize; fontSize -= 1) {
    const { lines, overlong } = wrap(trimmed, glyphsPerLine(box.width, fontSize));
    if (!overlong && lines.length <= Math.min(box.maxLines, linesInHeight(box.height, fontSize))) return { lines, fontSize };
  }
  const fontSize = box.minSize;
  const perLine = glyphsPerLine(box.width, fontSize);
  const allowed = Math.min(box.maxLines, linesInHeight(box.height, fontSize));
  const { lines } = wrap(trimmed, perLine);
  const cut = lines.map((line) => truncate(line, perLine));
  if (cut.length <= allowed) return { lines: cut, fontSize };
  const last = cut[allowed - 1] ?? "";
  return { lines: [...cut.slice(0, allowed - 1), endWithEllipsis(last, perLine)], fontSize };
}

/**
 * Mark a line as followed by more text: `…` appended, the line cut first if
 * the two would not fit.
 *
 * @param line - The last line kept.
 * @param perLine - The most glyphs a line may hold.
 * @returns The line ending in `…`.
 */
function endWithEllipsis(line: string, perLine: number): string {
  if (line.endsWith(ELLIPSIS)) return line;
  const all = graphemes(line);
  const room = all.length < perLine ? all : all.slice(0, perLine - 1);
  return `${room.join("").trimEnd()}${ELLIPSIS}`;
}

/**
 * Fit one line of text to a width at a given font size, cut with `…` when it is too long.
 *
 * @param text - The line.
 * @param width - The widest it may be, in pixels.
 * @param fontSize - The font size it is drawn at, in pixels.
 * @returns The line, or its prefix and `…`.
 */
export function fitLine(text: string, width: number, fontSize: number): string {
  return truncate(text, glyphsPerLine(width, fontSize));
}

/**
 * The largest font size, from `maxSize` down to `minSize`, at which one line of text fits a width.
 *
 * @param text - The line.
 * @param width - The widest it may be, in pixels.
 * @param maxSize - The largest font size, in pixels.
 * @param minSize - The smallest font size, in pixels.
 * @returns The font size; `minSize` when even that is too large.
 */
export function lineSize(text: string, width: number, maxSize: number, minSize: number): number {
  const glyphs = Math.max(1, graphemes(text).length);
  return Math.max(minSize, Math.min(Math.floor(maxSize), Math.floor(width / (glyphs * GLYPH_WIDTH_RATIO))));
}
