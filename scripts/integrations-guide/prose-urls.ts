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
/** Explicit hierarchical schemes start whole opaque units, including unsupported schemes. */
const URL_START = /[A-Za-z][A-Za-z\d+.-]*:\/\//g;

/** Only HTTP(S) units are candidates; other schemes still consume their complete payloads. */
const HTTP_SCHEME = /^https?:\/\//i;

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

/**
 * An opening delimiter run retains its source length for pairing eligibility.
 * Remaining units may close in separate pieces without changing which source
 * run supplied them. Intraword runs can both open and close a Markdown span.
 */
interface EmphasisRun {
  /** The marker shared by every unit of this source run. */
  readonly marker: string;
  /** Original run width, retained for the rule of three after partial closure. */
  readonly length: number;
  /** Whether this opener's source position can also close an earlier span. */
  readonly canClose: boolean;
  /** Unpaired units still available to later closing runs. */
  remaining: number;
}

/** Flanking describes delimiter roles without deciding whether a matching run exists. */
interface DelimiterFlanking {
  /** The source run can begin emphasis at this position. */
  readonly canOpen: boolean;
  /** The source run can end emphasis at this position. */
  readonly canClose: boolean;
}

/** Surrounding syntax belongs to one prose paragraph or table cell, never to URI payloads. */
interface ProseContext {
  /** Independent labels/parentheses enclosing the current source position. */
  readonly containers: string[];
  /** Opening source runs retain pairing metadata across prose and URI tokens. */
  readonly emphasis: EmphasisRun[];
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
      if (token.value !== undefined && HTTP_SCHEME.test(token.value)) {
        candidates.push(token.value);
      }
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
  const lines = blockquoteLines(text);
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
 * Fenced-code bodies keep their literal line prefixes. Quote-looking text in
 * those bodies cannot create table cells or reference headers. Fence detection
 * uses the enclosing quote's content so blockquoted fences close consistently.
 */
function blockquoteLines(text: string): string[] {
  const lines: string[] = [];
  let fence: string | undefined;
  for (const line of text.split("\n")) {
    const content = blockquoteContent(line);
    if (fence === undefined) {
      lines.push(content);
      fence = /^ {0,3}(`{3,}|~{3,})/.exec(content)?.[1];
    } else {
      lines.push(line);
      const closing = /^ {0,3}(`+|~+)[ \t]*$/.exec(content)?.[1];
      if (closing !== undefined && closing.startsWith(fence.slice(0, 1)) && closing.length >= fence.length) {
        fence = undefined;
      }
    }
  }
  return lines;
}

/**
 * Blockquote markers are block containers, not part of a table cell or its
 * reference header. Only actual line-leading markers with up to three spaces
 * of indentation are removed; escaped markers and URI payload text stay literal.
 */
function blockquoteContent(line: string): string {
  let content = line;
  for (let prefix = /^ {0,3}>[ \t]?/.exec(content); prefix !== null; prefix = /^ {0,3}>[ \t]?/.exec(content)) {
    content = content.slice(prefix[0].length);
  }
  return content;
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

/** Paired prose markers persist across words/URIs; source-run identity survives partial closure. */
function proseEmphasis(text: string, start: number, end: number, emphasis: EmphasisRun[]): void {
  const marker = text[start] ?? "";
  const flanking = delimiterFlanking(text, start, end);
  const length = end - start;
  const remaining = flanking.canClose ? closeEmphasis(emphasis, marker, length, flanking.canOpen) : length;
  if (flanking.canOpen && remaining > 0) {
    emphasis.push({ marker, length, canClose: flanking.canClose, remaining });
  }
}

/**
 * Pair eligible source runs, discarding unmatched delimiters enclosed by the
 * resulting span. A run that can both open and close obeys the rule of three:
 * a divisible sum is forbidden unless both original run widths divide by three.
 * URI probing uses a copy, so consuming its token cannot update prose state.
 */
function closeEmphasis(emphasis: EmphasisRun[], marker: string, length: number, canOpen: boolean): number {
  let remaining = length;
  for (let index = emphasis.length - 1; index >= 0 && remaining > 0; index -= 1) {
    const opener = emphasis[index];
    if (opener?.marker !== marker) {
      continue;
    }
    const divisibleSum = (opener.length + length) % 3 === 0;
    const bothDivisible = opener.length % 3 === 0 && length % 3 === 0;
    if (marker !== "~" && (canOpen || opener.canClose) && divisibleSum && !bothDivisible) {
      continue;
    }
    const paired = Math.min(opener.remaining, remaining);
    remaining -= paired;
    opener.remaining -= paired;
    emphasis.splice(index + (opener.remaining > 0 ? 1 : 0));
  }
  return remaining;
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
  /** Complete target spelling, or no candidate when a match was nested in a non-HTTP destination. */
  readonly value: string | undefined;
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
  if (context.quoted?.delimiter.startsWith("`") !== true && context.quoted?.delimiter !== ">") {
    const destination = referenceDestination(text, start) ?? linkDestination(text, start);
    if (destination !== undefined) {
      return destination;
    }
  }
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

/**
 * A line-leading reference header supplies a literal destination independently
 * of its label's later use. Optional indentation and one soft line break may
 * precede the target; whitespace after a target belongs to title/prose instead.
 * Escaped brackets may occur in labels, while empty/blank labels are not headers.
 */
function referenceDestination(text: string, start: number): UrlToken | undefined {
  const headers = /^ {0,3}\[((?:\\.|[^[\]\\\n])+)\]:[ \t]*(?:\n[ \t]*)?/gm;
  const prefix = text.slice(0, start);
  let destinationStart: number | undefined;
  for (let header = headers.exec(prefix); header !== null; header = headers.exec(prefix)) {
    if (/\S/.test(header[1] ?? "")) {
      destinationStart = header.index + header[0].length;
    }
  }
  if (destinationStart === undefined || /\s/.test(text.slice(destinationStart, start))) {
    return undefined;
  }
  return literalDestination(text, destinationStart, start, undefined);
}

/**
 * An unbracketed inline-link destination is literal through its balanced outer
 * parenthesis or its whitespace/title boundary. Quotes and emphasis markers
 * inside it are URI characters; escaped parentheses cannot terminate or nest
 * the destination. Its complete spelling reaches admission without prefix repair;
 * a URL-like substring after another target prefix is consumed without admission.
 * The nearest opener owns the current target; completed preceding links cannot
 * make the scanner fall back to interpreting a suffix of this destination.
 */
function linkDestination(text: string, start: number): UrlToken | undefined {
  const opener = text.lastIndexOf("](", start);
  if (opener === -1) {
    return undefined;
  }
  const prefix = text.slice(opener + 2, start);
  const leadingWhitespace = /^[ \t\r\n]*/.exec(prefix)?.[0].length ?? 0;
  if (/\s/.test(prefix.slice(leadingWhitespace))) {
    return undefined;
  }
  const destinationStart = opener + 2 + leadingWhitespace;
  return literalDestination(text, destinationStart, start, ")");
}

/**
 * Literal destination bodies retain punctuation and balanced/escaped parentheses.
 * An inline link supplies a known outer close; a reference target has no such
 * enclosing parenthesis. Neither body can expose a nested URL-like substring.
 */
function literalDestination(text: string, destinationStart: number, matchStart: number, closing: ")" | undefined): UrlToken | undefined {
  let depth = 0;
  let end = text.length;
  for (let index = destinationStart; index < text.length; index += 1) {
    const character = text[index];
    const code = character?.charCodeAt(0);
    if (code !== undefined && (code <= 0x20 || code === 0x7f)) {
      end = index;
      break;
    }
    if (character === "\\") {
      index += 1;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      if (depth === 0 && closing === ")") {
        end = index;
        break;
      }
      depth = Math.max(0, depth - 1);
    }
  }
  return end > matchStart ? { value: destinationStart === matchStart ? text.slice(matchStart, end) : undefined, end } : undefined;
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
function emphasisEnd(candidate: string, active: readonly EmphasisRun[]): number {
  const runs = /\*+|_+|~+/g;
  for (let match = runs.exec(candidate); match !== null; match = runs.exec(candidate)) {
    const marker = match[0][0] ?? "";
    const start = match.index;
    const end = start + match[0].length;
    let escapes = 0;
    for (let before = start - 1; candidate[before] === "\\"; before -= 1) {
      escapes += 1;
    }
    const flanking = delimiterFlanking(candidate, start, end);
    if (escapes % 2 !== 0 || !flanking.canClose) {
      continue;
    }
    const remaining = closeEmphasis(active.map((run) => ({ ...run })), marker, end - start, flanking.canOpen);
    if (remaining < end - start) {
      return start + (marker === "_" ? remaining : 0);
    }
  }
  return -1;
}

/**
 * Flanking limits which roles a source run may play before pairing is tested.
 * Punctuation before a marker followed by a word (such as `=*glob`) opens
 * rather than closes a span. Underscores additionally reject intraword roles.
 */
function delimiterFlanking(text: string, start: number, end: number): DelimiterFlanking {
  const before = text[start - 1];
  const after = text[end];
  const beforeWhitespace = before === undefined || /\s/.test(before);
  const afterWhitespace = after === undefined || /\s/.test(after);
  const beforePunctuation = before !== undefined && DELIMITER_PUNCTUATION.test(before);
  const afterPunctuation = after !== undefined && DELIMITER_PUNCTUATION.test(after);
  const rightFlanking = !beforeWhitespace && (!beforePunctuation || afterWhitespace || afterPunctuation);
  const leftFlanking = !afterWhitespace && (!afterPunctuation || beforeWhitespace || beforePunctuation);
  return {
    canOpen: leftFlanking && (text[start] !== "_" || !rightFlanking || beforePunctuation),
    canClose: rightFlanking && (text[start] !== "_" || !leftFlanking || afterPunctuation),
  };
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
