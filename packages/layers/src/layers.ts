/**
 * The shape of a user project and the rules that keep its layers apart.
 *
 * A user project has four layers, and its `src/` has one place for each:
 * sources under `src/sources/`, flows (UI state) under `src/flows/`, buttons
 * (presentation) under `src/buttons/`, and the layout, `src/layout.ts`. The
 * directories are named after what an agent puts in them, not after the
 * layer's role in the architecture, the way `sources/` already was: an
 * import path then reads as the deck does ("the counter button", "the task
 * counts source"), and the design's rule for where state goes becomes a
 * filing rule (a value a key shows is a button; a mode that changes what an
 * input does is a flow).
 *
 * The rules are a dependency-cruiser configuration, written once here and
 * consumed without copying: the `liquideck-layers` command runs them on the
 * project it is run in, the fixture runner runs them on every scenario's
 * changed work copy, and a project that cruises its own graph can import
 * them. Nothing here is runtime; a user project depends on this package
 * only to check itself.
 */

import type { IConfiguration, IForbiddenRuleType } from "dependency-cruiser";

/**
 * Where each layer of a user project lives, relative to the project root.
 *
 * A directory entry ends in `/`; the layout is one file. A layer directory
 * may be absent (a deck with no flows yet has no `src/flows/`); the rules
 * tolerate that, since a rule about a directory nobody wrote into has
 * nothing to match.
 *
 * @public
 */
export const LAYERS = {
  /** Sources and actions: the clients that reach outside the project. */
  sources: "src/sources/",
  /** UI state: flows, the reducers whose state changes what an input does. */
  flows: "src/flows/",
  /** Presentation: the button definitions, state to render description. */
  buttons: "src/buttons/",
  /** Layout and wiring: which button sits where and which source feeds it. */
  layout: "src/layout.ts",
} as const;

/** A regular expression source matching modules under a layer directory. */
function under(directory: string): string {
  return `^${directory.replace(/[.]/g, "\\.")}`;
}

/** A regular expression source matching exactly the layout module. */
const LAYOUT = `^${LAYERS.layout.replace(/[.]/g, "\\.")}$`;

/**
 * The rules, one per fact about the layers. Each `comment` is the sentence a
 * failing check prints after the file and the import, so it says what the
 * author should do, not only what they did.
 */
const forbidden: readonly IForbiddenRuleType[] = [
  {
    name: "button-never-imports-a-source",
    comment: "a button never imports a source; it declares the data it accepts and the layout names which source feeds it",
    severity: "error",
    from: { path: under(LAYERS.buttons) },
    to: { path: under(LAYERS.sources) },
  },
  {
    name: "flow-never-imports-a-source",
    comment: "a flow never imports a source; data reaches UI state as events, wired at the layout",
    severity: "error",
    from: { path: under(LAYERS.flows) },
    to: { path: under(LAYERS.sources) },
  },
  {
    name: "source-knows-nothing-of-the-deck",
    comment: "a source knows nothing about keys or pixels; it imports no button, flow or layout",
    severity: "error",
    from: { path: under(LAYERS.sources) },
    to: { path: [under(LAYERS.buttons), under(LAYERS.flows), LAYOUT] },
  },
  {
    name: "nothing-imports-the-layout",
    comment: "nothing imports the layout; it is the root of the deck, the one place sources are wired to keys",
    severity: "error",
    from: { path: "^src/" },
    to: { path: LAYOUT },
  },
];

/**
 * The regular expression sources matching every module that has a layer:
 * anything under a layer directory, or the layout itself.
 */
export const LAYER_PATHS: readonly string[] = [under(LAYERS.sources), under(LAYERS.flows), under(LAYERS.buttons), LAYOUT];

/**
 * The dependency-cruiser configuration for a user project: the rules above
 * and the options to cruise `src/` with. A project that runs
 * dependency-cruiser itself can make this its `.dependency-cruiser.js`
 * default export; `liquideck-layers` and the fixture runner use it through
 * `findLayerViolations`.
 *
 * @public
 */
export const layerRules: IConfiguration = {
  forbidden: [...forbidden],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "default"],
      extensions: [".ts", ".js"],
    },
  },
};
