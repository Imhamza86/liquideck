/**
 * Lexical URL extraction from the integrations guide's prose.
 *
 * This private module owns source-text boundaries and surrounding Markdown
 * context only. It returns untrusted URL spellings; it neither admits npm
 * hosts/package names nor performs registry, network or application operations.
 * URI payloads remain opaque while surrounding prose supplies independent
 * labels, emphasis and table-cell boundaries. The guide validator composes
 * this extraction with its package and route-table contracts.
 */
/** Scheme casing does not change URI identity; the reader owns the complete lexical unit. */
const URL_START = /https?:\/\//gi;

/** Sentence punctuation bounds a bare prose URL without rewriting punctuation within its name. */
const TRAILING_PROSE_PUNCTUATION = /[.,;:!?)\]]+$/;

/** Word characters keep an underscore inside an identifier rather than closing emphasis. */
const WORD_CHARACTER = /[\p{L}\p{N}_]/u;

/** Unicode punctuation/symbols supply Markdown delimiter flanking, independent of URI meaning. */
const DELIMITER_PUNCTUATION = /[\p{P}\p{S}]/u;

/** A matched quoted span bounds its prose, or one literal target when its body is a single URI. */
interface QuotedSpan {
  /** Closing quote/code/angle delimiter, including the complete backtick run. */
  readonly delimiter: string;
  /** The matching closing delimiter's first offset. */
  readonly end: number;
}

/** Surrounding syntax belongs to one prose paragraph or table cell, never to URI payloads. */
interface ProseContext {
  /** Independent labels/parentheses enclosing the current source position. */
  readonly containers: string[];
  /** Individual paired delimiter units, so one run can close in separate pieces. */
  readonly emphasis: string[];
  /** The currently enclosing quote/code/angle span, if one has a matching close. */
  quoted: QuotedSpan | undefined;
}

/**
 * Table cells are independent prose: a URL in one cell must not consume the
 * next cell's URL. Separator rows identify tables with optional outer pipes;
 * an explicit leading pipe also supplies a cell boundary. Outside those rows,
 * complete URL tokens remain opaque. Extraction and cursor advancement do not
 * depend on which host or package a token names: admission happens afterward.
 *
 * @internal
 */
export function proseUrls(text: string): string[] {
  const candidates: string[] = [];
  for (const part of proseParts(text)) {
    const starts = new RegExp(URL_START);
    const context: ProseContext = { containers: [], emphasis: [], quoted: undefined };
    let cursor = 0;
    for (let match = starts.exec(part); match !== null; match = starts.exec(part)) {
      advanceProseContext(part, cursor, match.index, context);
      const token = readUrlToken(part, match.index, context);
      candidates.push(token.value);
      starts.lastIndex = token.end;
      cursor = token.end;
    }
  }
  return candidates;
}

/** Soft line breaks share prose context; paragraph and table-cell boundaries start independent contexts. */
function proseParts(text: string): string[] {
  const parts: string[] = [];
  const paragraph: string[] = [];
  /** A layout boundary ends the surrounding syntax shared by this paragraph's soft lines. */
  const finishParagraph = (): void => {
    if (paragraph.length > 0) {
      parts.push(paragraph.join("\n"));
      paragraph.length = 0;
    }
  };
  const lines = text.split("\n");
  let inTable = false;
  for (const [index, line] of lines.entries()) {
    const next = lines[index + 1];
    const beginsTable = line.includes("|") && next !== undefined && next.includes("|") && isTableSeparator(next);
    inTable = beginsTable || (inTable && line.trim() !== "" && line.includes("|"));
    if (inTable || line.trimStart().startsWith("|")) {
      finishParagraph();
      parts.push(...proseCells(line));
    } else if (line.trim() === "") {
      finishParagraph();
    } else {
      paragraph.push(line);
    }
  }
  finishParagraph();
  return parts;
}

/**
 * Only non-URL prose contributes surrounding syntax. URI payloads are skipped
 * by the caller: their brackets, quotes and markers cannot become prose state
 * or expose nested URL strings as independent tokens. Code/angle contents keep
 * literal markers; ordinary quoted prose can itself contain emphasis/labels.
 */
function advanceProseContext(text: string, from: number, to: number, context: ProseContext): void {
  for (let index = from; index < to; index += 1) {
    const character = text[index];
    if (index === context.quoted?.end) {
      index += context.quoted.delimiter.length - 1;
      context.quoted = undefined;
      continue;
    }
    if (context.quoted?.delimiter.startsWith("`") === true || context.quoted?.delimiter === ">") {
      continue;
    }
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (context.quoted === undefined) {
      const ticks = character === "`" ? /^`+/.exec(text.slice(index))?.[0] : undefined;
      const delimiter = character === "<" ? ">" : ticks ?? (character === '"' || (character === "'" && !WORD_CHARACTER.test(text[index - 1] ?? "")) ? character : undefined);
      if (delimiter !== undefined) {
        const width = ticks?.length ?? 1;
        const end = literalUrlEnd(text, index + width, delimiter);
        if (end !== -1) {
          context.quoted = { delimiter, end };
          index += width - 1;
          continue;
        }
      }
    }
    if (character === "[" || character === "(") {
      context.containers.push(character === "[" ? "]" : ")");
    } else if (character === context.containers.at(-1)) {
      context.containers.pop();
    } else if (character === "*" || character === "_" || character === "~") {
      let end = index + 1;
      while (end < to && text[end] === character) {
        end += 1;
      }
      proseEmphasis(text, index, end, context.emphasis);
      index = end - 1;
    }
  }
}

/** Paired prose markers persist across words/URIs; escapes and intraword underscores remain literal. */
function proseEmphasis(text: string, start: number, end: number, emphasis: string[]): void {
  const marker = text.slice(start, end);
  const before = text[start - 1];
  const after = text[end];
  const canClose = closesEmphasis(text, start, end);
  let remaining = marker.length;
  if (canClose) {
    while (remaining > 0 && emphasis.at(-1) === marker[0]) {
      emphasis.pop();
      remaining -= 1;
    }
  }
  const canOpen = after !== undefined && !/\s/.test(after) && (!marker.startsWith("_") || !WORD_CHARACTER.test(before ?? ""));
  if (canOpen) {
    for (let count = 0; count < remaining; count += 1) {
      emphasis.push(marker[0] ?? "");
    }
  }
}

/** Unescaped pipes divide Markdown cells; escaped pipes remain literal URL/prose content. */
function proseCells(line: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === "\\") {
      index += 1;
    } else if (line[index] === "|") {
      parts.push(line.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(line.slice(start));
  return parts;
}

/** A lexical URL's spelling and consumption boundary, before any host/name admission. */
interface UrlToken {
  /** Literal target spelling, or a bare URL with its prose punctuation removed. */
  readonly value: string;
  /** The first unconsumed offset; nested URL-like strings before it belong to this token. */
  readonly end: number;
}

/**
 * A delimited body is one literal target only when it is one whitespace-free
 * URI. Otherwise it is quoted prose: each URI ends at whitespace and scanning
 * resumes within the surrounding context. Balanced URI payloads remain opaque.
 * Only prose tokens lose punctuation/emphasis; literal package-name spelling
 * is never reconstructed from a prefix. Neither path admits a host or package.
 */
function readUrlToken(text: string, start: number, context: ProseContext): UrlToken {
  const before = text[start - 1];
  const ticks = before === "`" ? /`+$/.exec(text.slice(0, start))?.[0] : undefined;
  const delimiter = before === "<" ? ">" : ticks ?? (before === '"' || before === "'" ? before : undefined);
  let ceiling = context.quoted?.end ?? text.length;
  if (delimiter !== undefined) {
    const end = literalUrlEnd(text, start, delimiter);
    if (end !== -1 && end <= ceiling) {
      const value = text.slice(start, end);
      if (!/\s/.test(value)) {
        return { value, end };
      }
      ceiling = end;
    }
  }
  const opening = emphasisOpening(text, start);
  const boundary = start - (opening?.length ?? 0);
  const outer = text[boundary - 1];
  const end = bareUrlEnd(text, start, context.containers.at(-1), ceiling);
  if (outer === "(" && text[boundary - 2] === "]") {
    return { value: text.slice(boundary, end), end };
  }
  const bare = text.slice(start, end);
  if (context.quoted?.delimiter.startsWith("`") === true || context.quoted?.delimiter === ">") {
    return { value: bare, end };
  }
  const emphasis = emphasisEnd(bare, context.emphasis);
  if (emphasis !== -1) {
    return { value: bare.slice(0, emphasis).replace(TRAILING_PROSE_PUNCTUATION, ""), end: start + emphasis };
  }
  return { value: bare.replace(TRAILING_PROSE_PUNCTUATION, ""), end };
}

/** Locate the surrounding span's close; the token reader decides whether its body is one URI or prose. */
function literalUrlEnd(text: string, start: number, delimiter: string): number {
  for (let end = text.indexOf(delimiter, start); end !== -1; end = text.indexOf(delimiter, end + delimiter.length)) {
    if (delimiter === ">") {
      return end;
    }
    if (delimiter.startsWith("`")) {
      if (text[end - 1] !== "`" && text[end + delimiter.length] !== "`") {
        return end;
      }
      continue;
    }
    let escapes = 0;
    for (let index = end - 1; text[index] === "\\"; index -= 1) {
      escapes += 1;
    }
    if (escapes % 2 === 0) {
      return end;
    }
  }
  return -1;
}

/**
 * Whitespace ends a bare URL; balanced URI punctuation stays inside it.
 * A known surrounding Markdown label/parenthesis supplies an outer boundary,
 * distinct from any bracket/parenthesis opened by the URL's own contents.
 * Other prose delimiters end path text, but query/fragment contents remain
 * opaque rather than exposing nested URL strings after their punctuation.
 * A known quote/code/angle boundary also caps the token, including its query.
 */
function bareUrlEnd(text: string, start: number, closingContainer: string | undefined, ceiling: number): number {
  const nested: string[] = [];
  let inQuery = false;
  for (let index = start; index < ceiling; index += 1) {
    const character = text[index];
    if (character !== undefined && /\s/.test(character)) {
      return index;
    }
    if (character === "?" || character === "#") {
      inQuery = true;
    }
    if (!inQuery && nested.length === 0 && character !== undefined && /[<>"'`]/.test(character)) {
      return index;
    }
    if (character === "<" && nested.length === 0 && htmlTagBoundary(text, index)) {
      return index;
    }
    if (character === "(" || character === "[") {
      nested.push(character === "(" ? ")" : "]");
    } else if (character === ")" || character === "]") {
      if (nested.at(-1) === character) {
        nested.pop();
      } else if (nested.length === 0 && character === closingContainer) {
        return index;
      }
    }
  }
  return ceiling;
}

/**
 * A closing run can consume any number of the still-open delimiter units.
 * Surplus underscores stay in the URI name; internal/escaped markers do not
 * close emphasis. Literal targets bypass this prose-only interpretation.
 */
function emphasisEnd(candidate: string, active: readonly string[]): number {
  const marker = active.at(-1);
  if (marker === undefined) {
    return -1;
  }
  let available = 0;
  for (let index = active.length - 1; active[index] === marker; index -= 1) {
    available += 1;
  }
  for (let index = candidate.indexOf(marker); index !== -1; index = candidate.indexOf(marker, index + 1)) {
    let escapes = 0;
    for (let before = index - 1; candidate[before] === "\\"; before -= 1) {
      escapes += 1;
    }
    let end = index + 1;
    while (candidate[end] === marker) {
      end += 1;
    }
    if (escapes % 2 === 0 && closesEmphasis(candidate, index, end)) {
      return index + (marker === "_" ? Math.max(0, end - index - available) : 0);
    }
    index = end - 1;
  }
  return -1;
}

/**
 * Only a right-flanking run closes prose emphasis. Punctuation before a marker
 * followed by a word (such as `=*glob`) opens rather than closes a span, so it
 * cannot split a URI payload. Underscores also reject intraword closure. The
 * same boundary rule governs prose state and URI trimming.
 */
function closesEmphasis(text: string, start: number, end: number): boolean {
  const before = text[start - 1];
  const after = text[end];
  const beforeWhitespace = before === undefined || /\s/.test(before);
  const afterWhitespace = after === undefined || /\s/.test(after);
  const beforePunctuation = before !== undefined && DELIMITER_PUNCTUATION.test(before);
  const afterPunctuation = after !== undefined && DELIMITER_PUNCTUATION.test(after);
  const rightFlanking = !beforeWhitespace && (!beforePunctuation || afterWhitespace || afterPunctuation);
  const leftFlanking = !afterWhitespace && (!afterPunctuation || beforeWhitespace || beforePunctuation);
  return rightFlanking && (text[start] !== "_" || !leftFlanking || afterPunctuation);
}

/**
 * Closed tag-shaped HTML separates prose even after a query. This recognizes
 * lexical tags, not an HTML tree; quoted attributes are opaque. Angle URL
 * strings (whose scheme colon follows the name), encoded markup, and markup
 * inside a literal/balanced URI payload do not become HTML boundaries here.
 */
function htmlTagBoundary(text: string, start: number): boolean {
  const head = /^<\/?[A-Za-z][A-Za-z0-9-]*(?=[\s/>])/.exec(text.slice(start));
  if (head === null) {
    return false;
  }
  let quoted: string | undefined;
  for (let index = start + head[0].length; index < text.length; index += 1) {
    const character = text[index];
    if (quoted !== undefined) {
      if (character === quoted) {
        quoted = undefined;
      }
    } else if (character === '"' || character === "'") {
      quoted = character;
    } else if (character === "<") {
      return false;
    } else if (character === ">") {
      return true;
    }
  }
  return false;
}

/** ASCII emphasis markers can wrap a URL; escapes and intraword underscores do not establish a wrapper. */
function emphasisOpening(text: string, start: number): string | undefined {
  const match = /([*_~]+)$/.exec(text.slice(0, start));
  const marker = match?.[1];
  if (match === null || marker === undefined) {
    return undefined;
  }
  let escapes = 0;
  for (let index = match.index - 1; text[index] === "\\"; index -= 1) {
    escapes += 1;
  }
  if (escapes % 2 !== 0 || (marker.includes("_") && WORD_CHARACTER.test(text[match.index - 1] ?? ""))) {
    return undefined;
  }
  return marker;
}

/** A Markdown table separator supplies cell boundaries without the route table's specific header. */
function isTableSeparator(line: string): boolean {
  const cells = proseCells(line).map((cell) => cell.trim());
  if (cells[0] === "") {
    cells.shift();
  }
  if (cells.at(-1) === "") {
    cells.pop();
  }
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}
