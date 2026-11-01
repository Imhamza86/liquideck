/**
 * The LiquiDeck layer convention and its check.
 *
 * A user project has four layers and a prescribed place for each:
 * `src/sources/` (sources and actions), `src/flows/` (UI state),
 * `src/buttons/` (presentation) and `src/layout.ts` (layout and wiring).
 * This package ships the dependency-cruiser rules that keep them apart,
 * written once as `layerRules`, and `findLayerViolations`, which runs them
 * on a project and reports every import that crosses a rule by the file
 * and the import as written, and every module that sits in no layer. The
 * `liquideck-layers` command is that check for the project it runs in.
 *
 * This is a dev-time check, not runtime: a user project depends on it as a
 * dev dependency, and nothing in `@liquideck/core` knows it exists.
 *
 * @packageDocumentation
 */

export { findLayerViolations, formatLayerViolation } from "./check.js";
export type { ImportViolation, LayerViolation, PlacementViolation } from "./check.js";
export { LAYERS, layerRules } from "./layers.js";
