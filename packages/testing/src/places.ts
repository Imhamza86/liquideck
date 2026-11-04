/**
 * The places of a user project, and the check that a project keeps to them.
 *
 * A user project has one place for each part of a deck, named after what
 * goes in it, and each is written by one role: the curator writes the
 * sources, feeds and their actions; the designer writes the rest. The
 * places and the rules between them are the model's (deck-kit's
 * `the-model` and `build-a-key` skills, and its designer and curator):
 *
 * - every module under `src/` sits in a place;
 * - a source, a feed or an action imports nothing the designer writes;
 * - each part is made in its place: a source and its actions in
 *   `src/sources/`, a control in `src/keys/`, UI state in `src/state/` or a
 *   key's factory, the roles, the style and the deck in their own files;
 * - only a source or an action reaches outside the deck, so a control
 *   reads the world only as data, through its view.
 *
 * `test/` is outside `src/` and may import anything.
 *
 * The check reads the project's modules as source text and resolves the
 * relative imports between them by path. It does not follow a path alias,
 * a package's `imports` field or an import of the project by its own name.
 * The TypeScript compiler, which every user project already has, parses
 * each module; it is loaded only when a check runs, so a test that imports
 * the test deck never loads it.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { join, posix, relative, sep } from "node:path";

import type * as TypeScript from "typescript";

/**
 * The places of a user project, relative to the project root, and what
 * each holds. A directory place ends in `/` and holds everything under it;
 * a file place is that one module.
 *
 * @public
 */
export const PLACES = [
  { path: "src/sources/", holds: "sources, feeds and the actions that change what they read" },
  { path: "src/state/", holds: "the deck's own UI state, read by more than one control" },
  { path: "src/keys/", holds: "keys, dials, the strip layer, containers, and the components they draw with" },
  { path: "src/roles.ts", holds: "the roles controls name" },
  { path: "src/style.ts", holds: "the deck's style" },
  { path: "src/deck.ts", holds: "pages, placements, dials, the strip and the deck" },
] as const;

/**
 * One place of a user project, by its path relative to the project root.
 *
 * @public
 */
export type PlacePath = (typeof PLACES)[number]["path"];

/**
 * A rule of the places, by name:
 *
 * - `every-module-has-a-place`: every module under `src/` sits in one of
 *   the {@link PLACES}.
 * - `sources-know-nothing-of-the-deck`: a module under `src/sources/`
 *   imports nothing from `src/keys/`, `src/state/`, `src/roles.ts`,
 *   `src/style.ts` or `src/deck.ts`, not even a type.
 * - `made-in-its-place`: each maker of `@liquideck/core` is imported only
 *   in the place that holds what it makes.
 * - `only-sources-reach-the-world`: outside `src/sources/`, no module
 *   spawns a process, makes an HTTP call or calls `fetch`.
 *
 * @public
 */
export type PlaceRule = "every-module-has-a-place" | "sources-know-nothing-of-the-deck" | "made-in-its-place" | "only-sources-reach-the-world";

/**
 * One way a user project departs from its places: which file, which rule,
 * what was found there and where the thing belongs instead.
 *
 * @public
 */
export interface PlaceViolation {
  /** The rule broken. */
  readonly rule: PlaceRule;
  /** The module, relative to the project root with `/` separators (`src/keys/ring.tsx`). */
  readonly file: string;
  /** The line of the import or call, from 1; `undefined` when the module as a whole is misplaced. */
  readonly line: number | undefined;
  /** What the module does that breaks the rule (`imports defineActions from @liquideck/core`). */
  readonly found: string;
  /** What to do instead, naming the place the thing belongs in. */
  readonly instead: string;
}

/** The file extensions of a module the check reads. A declaration file (`.d.ts`) holds no code and has no place. */
const MODULE_EXTENSION = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/;

/** A declaration file: `.d.ts`, `.d.mts`, `.d.cts`. */
const DECLARATION = /\.d\.[cm]?ts$/;

/** The source directory the places are under. */
const SRC = "src";

/** The core package, whose makers have places. */
const CORE = "@liquideck/core";

/** The places a source must import nothing from: everything the designer writes. */
const DESIGNER_PLACES: readonly PlacePath[] = ["src/state/", "src/keys/", "src/roles.ts", "src/style.ts", "src/deck.ts"];

/**
 * The makers of `@liquideck/core` that have a place, each with the places
 * it may be imported in and the sentence that says where it belongs. A
 * maker not listed (a drawing component, `showPage`, `step`, the
 * placements `at`, `across` and `columns`) may be imported anywhere.
 */
const MAKERS: readonly { readonly names: readonly string[]; readonly places: readonly PlacePath[]; readonly instead: string }[] = [
  {
    names: ["defineSource", "defineFeed"],
    places: ["src/sources/"],
    instead: "A source or a feed is written in src/sources/, one file per app; a key imports it and reads it with view.data(...).",
  },
  {
    names: ["defineActions", "action"],
    places: ["src/sources/"],
    instead: "Actions are written beside the source whose data they change, in src/sources/; a key imports the action and returns it from a press.",
  },
  {
    names: ["key", "dial", "stripLayer", "container"],
    places: ["src/keys/"],
    instead: "Keys, dials, the strip layer and containers are written in src/keys/, one design per file; src/deck.ts places them.",
  },
  {
    names: ["state"],
    places: ["src/state/", "src/keys/"],
    instead: "UI state is made in src/state/ when it is the deck's and more than one control reads it, or in src/keys/ in a key's factory or a container's content.",
  },
  { names: ["defineRoles"], places: ["src/roles.ts"], instead: "The roles are made in src/roles.ts; a key imports them from there." },
  { names: ["defineStyle"], places: ["src/style.ts"], instead: "The deck's style is made in src/style.ts; src/deck.ts imports it from there." },
  { names: ["defineDeck", "page"], places: ["src/deck.ts"], instead: "The pages and the deck are made in src/deck.ts, the one module that places controls." },
];

/** The Node modules through which code reaches outside: a process spawn (and `osascript` with it) and an HTTP call. */
const WORLD_MODULES: ReadonlySet<string> = new Set(["child_process", "http", "https", "http2"]);

/** What a module outside `src/sources/` does instead of reaching the world. */
const WORLD_INSTEAD = "Only a source or an action reaches outside the deck; write it in src/sources/, and read its data through view.data(...) or fire the action from a press.";

/** What to do with a module that sits in no place. */
const PLACEMENT_INSTEAD = `Move it to the place of what it holds: ${PLACES.map((place) => `${place.path} (${place.holds})`).join("; ")}.`;

/** What a source does instead of importing from the designer's places. */
const SOURCE_INSTEAD = `A source, a feed or an action imports nothing the designer writes (${DESIGNER_PLACES.join(", ")}); keep what both need in src/sources/, and let the designer's module import it from there.`;

/** The place a path relative to the project root sits in, if any. A file place matches only its own path. */
function placeOf(path: string): PlacePath | undefined {
  return PLACES.find((place) => (place.path.endsWith("/") ? path.startsWith(place.path) : path === place.path))?.path;
}

/**
 * The place an import's target sits in. A relative import names its target
 * the way the compiler resolves it, so `../roles.js` and `../roles` are
 * `src/roles.ts`, and `../keys` is under `src/keys/`.
 */
function placeOfTarget(target: string): PlacePath | undefined {
  const stem = target.replace(MODULE_EXTENSION, "");
  return PLACES.find((place) => (place.path.endsWith("/") ? `${target}/`.startsWith(place.path) : stem === place.path.replace(MODULE_EXTENSION, "")))?.path;
}

/** One import a module makes, as written. */
interface ModuleImport {
  readonly specifier: string;
  readonly line: number;
  /** Whether only types are imported, which reach nothing at runtime. */
  readonly typeOnly: boolean;
}

/** One use of a maker of `@liquideck/core`: a named import, or a property of a namespace import. */
interface MakerUse {
  readonly name: string;
  readonly line: number;
}

/** What the check needs of one module. */
interface ModuleFacts {
  readonly imports: readonly ModuleImport[];
  readonly makers: readonly MakerUse[];
  /** The lines that call the global `fetch`. */
  readonly fetches: readonly number[];
}

/** The TypeScript compiler, loaded once, on the first check. */
let compiler: Promise<typeof TypeScript> | undefined;

/** Load the TypeScript compiler, saying what is missing when the project has none. */
function loadCompiler(): Promise<typeof TypeScript> {
  const loading = (compiler ??= import("typescript").catch((error: unknown) => {
    compiler = undefined;
    throw new Error(`checking the places needs the typescript package installed in the project: ${error instanceof Error ? error.message : String(error)}`);
  }));
  return loading;
}

/** The script kind the compiler parses a module as, by its extension. */
function scriptKind(ts: typeof TypeScript, file: string): TypeScript.ScriptKind {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.[cm]?js$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

/** Parse one module and collect its imports, its uses of core's makers and its calls to `fetch`. */
function readFacts(ts: typeof TypeScript, file: string, text: string): ModuleFacts {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(ts, file));
  const lineOf = (node: TypeScript.Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  const imports: ModuleImport[] = [];
  const makers: MakerUse[] = [];
  const fetches: number[] = [];
  const coreNamespaces = new Set<string>();

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === CORE) {
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      if (clause === undefined || clause.phaseModifier === ts.SyntaxKind.TypeKeyword || bindings === undefined) continue;
      if (ts.isNamespaceImport(bindings)) {
        coreNamespaces.add(bindings.name.text);
      } else {
        for (const element of bindings.elements) {
          if (!element.isTypeOnly) makers.push({ name: (element.propertyName ?? element.name).text, line: lineOf(element) });
        }
      }
    }
  }

  const visit = (node: TypeScript.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const typeOnly = clause !== undefined && (clause.phaseModifier === ts.SyntaxKind.TypeKeyword || (clause.name === undefined && clause.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every((element) => element.isTypeOnly)));
      imports.push({ specifier: node.moduleSpecifier.text, line: lineOf(node), typeOnly });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.push({ specifier: node.moduleSpecifier.text, line: lineOf(node), typeOnly: node.isTypeOnly });
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) && ts.isStringLiteral(node.moduleReference.expression)) {
      imports.push({ specifier: node.moduleReference.expression.text, line: lineOf(node), typeOnly: node.isTypeOnly });
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      imports.push({ specifier: node.argument.literal.text, line: lineOf(node), typeOnly: true });
    } else if (ts.isCallExpression(node)) {
      const [first] = node.arguments;
      const literal = first !== undefined && ts.isStringLiteralLike(first) ? first.text : undefined;
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && literal !== undefined) {
        imports.push({ specifier: literal, line: lineOf(node), typeOnly: false });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "require" && literal !== undefined) {
        imports.push({ specifier: literal, line: lineOf(node), typeOnly: false });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "fetch") {
        fetches.push(lineOf(node));
      }
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && coreNamespaces.has(node.expression.text)) {
      makers.push({ name: node.name.text, line: lineOf(node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { imports, makers, fetches };
}

/** The violations of one module that sits in `place`. */
function violationsOf(file: string, place: PlacePath, facts: ModuleFacts): PlaceViolation[] {
  const violations: PlaceViolation[] = [];
  const isSource = place === "src/sources/";
  for (const { specifier, line, typeOnly } of facts.imports) {
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const target = placeOfTarget(posix.normalize(posix.join(posix.dirname(file), specifier)));
      if (isSource && target !== undefined && DESIGNER_PLACES.includes(target)) {
        violations.push({ rule: "sources-know-nothing-of-the-deck", file, line, found: `imports ${specifier}, which is in ${target}`, instead: SOURCE_INSTEAD });
      }
    } else if (!isSource && !typeOnly && WORLD_MODULES.has(specifier.replace(/^node:/, ""))) {
      violations.push({ rule: "only-sources-reach-the-world", file, line, found: `imports ${specifier}`, instead: WORLD_INSTEAD });
    }
  }
  if (!isSource) {
    for (const line of facts.fetches) {
      violations.push({ rule: "only-sources-reach-the-world", file, line, found: "calls fetch", instead: WORLD_INSTEAD });
    }
  }
  for (const { name, line } of facts.makers) {
    const maker = MAKERS.find((each) => each.names.includes(name));
    if (maker !== undefined && !maker.places.includes(place)) {
      violations.push({ rule: "made-in-its-place", file, line, found: `imports ${name} from ${CORE}`, instead: maker.instead });
    }
  }
  return violations;
}

/** Every module under a directory, as `/`-separated paths relative to `root`. */
async function modulesUnder(root: string, dir: string): Promise<string[]> {
  const modules: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") modules.push(...(await modulesUnder(root, path)));
    } else if (entry.isFile() && MODULE_EXTENSION.test(entry.name) && !DECLARATION.test(entry.name)) {
      modules.push(relative(root, path).split(sep).join("/"));
    }
  }
  return modules;
}

/** Sorted by file, then by line (a misplaced module first), so a report is stable. */
function byFileAndLine(a: PlaceViolation, b: PlaceViolation): number {
  return a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0) || a.found.localeCompare(b.found);
}

/**
 * Check a user project against its places.
 *
 * Reads every module under `src/` (TypeScript and JavaScript, JSX
 * included; declaration files skipped) and reports each that sits in no
 * place, and each import or call in a placed module that breaks a rule of
 * {@link PlaceRule}. A module in no place is reported once, for where it
 * is; its imports are judged once it is in a place.
 *
 * @param projectDir - The user project's root, the directory holding `src/`.
 * @returns Every violation, sorted by file and line; empty when the project keeps to its places.
 * @throws Error when `projectDir` has no `src/` directory, or the project has no `typescript` package to parse with.
 *
 * @public
 */
export async function checkPlaces(projectDir: string): Promise<readonly PlaceViolation[]> {
  const srcDir = join(projectDir, SRC);
  if (!(await stat(srcDir).then((entry) => entry.isDirectory(), () => false))) {
    throw new Error(`${projectDir} has no ${SRC}/ directory; a user project keeps its deck under ${SRC}/.`);
  }
  const ts = await loadCompiler();
  const violations: PlaceViolation[] = [];
  for (const file of await modulesUnder(projectDir, srcDir)) {
    const place = placeOf(file);
    if (place === undefined) {
      violations.push({ rule: "every-module-has-a-place", file, line: undefined, found: "is in no place", instead: PLACEMENT_INSTEAD });
      continue;
    }
    violations.push(...violationsOf(file, place, readFacts(ts, file, await readFile(join(projectDir, file), "utf8"))));
  }
  return violations.sort(byFileAndLine);
}

/**
 * A violation as one line: the file and line, what was found, the rule in
 * parentheses, and what to do instead.
 *
 * `src/keys/ring.tsx:4: imports defineActions from @liquideck/core (made-in-its-place). Actions are written beside …`
 *
 * @param violation - The violation.
 * @returns One line, without a trailing newline.
 *
 * @public
 */
export function formatPlaceViolation(violation: PlaceViolation): string {
  const where = violation.line === undefined ? violation.file : `${violation.file}:${String(violation.line)}`;
  return `${where}: ${violation.found} (${violation.rule}). ${violation.instead}`;
}
