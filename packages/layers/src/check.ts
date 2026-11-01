/**
 * Checking a user project against the layer rules.
 *
 * `findLayerViolations` cruises the project's `src/` with the shipped
 * configuration and reports two kinds of violation: an import that crosses
 * a rule, named by the file, the import as the author wrote it and the
 * rule's sentence; and a module that sits in no layer at all, since the
 * shape is prescribed and a file beside the layers is the shortcut the
 * rules exist to catch. Both are plain data, so the command prints them
 * one way and the fixture runner another from the same facts.
 */

import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";

import { cruise } from "dependency-cruiser";
import type { ICruiseResult, IDependency, IModule, IViolation } from "dependency-cruiser";

import { LAYER_PATHS, LAYERS, layerRules } from "./layers.js";

/**
 * An import that crosses a layer rule.
 *
 * @public
 */
export interface ImportViolation {
  /** This violation is about an import. */
  readonly kind: "import";
  /** The importing module, relative to the project root (`src/buttons/overdue-count.ts`). */
  readonly file: string;
  /** The import as written in the file (`../sources/task-counts.js`). */
  readonly imports: string;
  /** The name of the rule the import breaks. */
  readonly rule: string;
  /** The rule as a sentence: what the author should do instead. */
  readonly reason: string;
}

/**
 * A module under `src/` that belongs to no layer.
 *
 * @public
 */
export interface PlacementViolation {
  /** This violation is about where a module sits. */
  readonly kind: "placement";
  /** The misplaced module, relative to the project root (`src/helpers.ts`). */
  readonly file: string;
  /** The name of the rule the placement breaks. */
  readonly rule: "every-module-has-a-layer";
  /** The rule as a sentence: where modules go. */
  readonly reason: string;
}

/**
 * One way a user project departs from the layer convention.
 *
 * @public
 */
export type LayerViolation = ImportViolation | PlacementViolation;

/** The sentence a placement violation prints: the shape of `src/`. */
const PLACEMENT_REASON = `every module under src/ belongs to a layer: ${LAYERS.buttons}, ${LAYERS.flows}, ${LAYERS.sources} or ${LAYERS.layout}`;

/** The source directory the rules are about, as cruised. */
const SRC = "src";

/** Whether a module path (relative to the project root) sits in a layer. */
function hasLayer(path: string): boolean {
  return LAYER_PATHS.some((pattern) => new RegExp(pattern).test(path));
}

/** The dependency of `module` that resolved to `resolved`, if the cruise recorded one. */
function dependencyTo(module: IModule | undefined, resolved: string): IDependency | undefined {
  return module?.dependencies.find((dependency) => dependency.resolved === resolved);
}

/** The violations the rules found, each with the import as the author wrote it. */
function importViolations(result: ICruiseResult): ImportViolation[] {
  const reasons = new Map((layerRules.forbidden ?? []).map((rule) => [rule.name, rule.comment ?? ""]));
  const modules = new Map(result.modules.map((module) => [module.source, module]));
  return result.summary.violations
    .filter((violation: IViolation) => violation.type === undefined || violation.type === "dependency")
    .map((violation) => ({
      kind: "import" as const,
      file: violation.from,
      imports: violation.unresolvedTo ?? dependencyTo(modules.get(violation.from), violation.to)?.module ?? violation.to,
      rule: violation.rule.name,
      reason: reasons.get(violation.rule.name) ?? "",
    }));
}

/** The modules under `src/` that sit in no layer. */
function placementViolations(result: ICruiseResult): PlacementViolation[] {
  return result.modules
    .filter((module) => module.source.startsWith(`${SRC}/`) && !hasLayer(module.source))
    .map((module) => ({ kind: "placement" as const, file: module.source, rule: "every-module-has-a-layer" as const, reason: PLACEMENT_REASON }));
}

/** Sorted by file, then by what the violation is about, so a report is stable. */
function byFile(a: LayerViolation, b: LayerViolation): number {
  return a.file.localeCompare(b.file) || a.kind.localeCompare(b.kind) || (a.kind === "import" && b.kind === "import" ? a.imports.localeCompare(b.imports) : 0);
}

/**
 * Check a user project against the layer rules.
 *
 * Cruises `src/` under `projectDir` with {@link layerRules}, following
 * relative imports (type-only ones included) and stopping at
 * `node_modules`. Tests are outside `src/` and may import anything.
 *
 * @param projectDir - The user project's root, the directory holding `src/`.
 * @returns Every violation, sorted by file; empty when the project keeps to the convention.
 * @throws Error when `projectDir` has no `src/` directory.
 *
 * @public
 */
export async function findLayerViolations(projectDir: string): Promise<readonly LayerViolation[]> {
  if (!(await stat(join(projectDir, SRC)).then((entry) => entry.isDirectory(), () => false))) {
    throw new Error(`${projectDir} has no ${SRC}/ directory; a user project keeps its layers under ${SRC}/.`);
  }
  // The resolver reports every module by its real path. A project reached
  // through a symlink (macOS's temp directory is one) must be cruised from
  // its real path too, or no resolved import would start with `src/`.
  const cruised = await cruise([SRC], {
    ...layerRules.options,
    baseDir: await realpath(projectDir),
    validate: true,
    ruleSet: { forbidden: layerRules.forbidden ?? [] },
    outputType: "json",
  });
  const result: ICruiseResult = typeof cruised.output === "string" ? (JSON.parse(cruised.output) as ICruiseResult) : cruised.output;
  return [...importViolations(result), ...placementViolations(result)].sort(byFile);
}

/**
 * A violation as one line: the file, what it did, and the rule's sentence.
 *
 * `src/buttons/overdue-count.ts imports ../sources/task-counts.js: a button never imports a source; …`
 *
 * @param violation - The violation.
 * @returns One line, without a trailing newline.
 *
 * @public
 */
export function formatLayerViolation(violation: LayerViolation): string {
  return violation.kind === "import" ? `${violation.file} imports ${violation.imports}: ${violation.reason}.` : `${violation.file} is in no layer: ${violation.reason}.`;
}
