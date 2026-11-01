---
"@liquideck/layers": minor
---

A user project has a prescribed shape and a check that keeps its layers apart.

`@liquideck/layers` is a new dev-time package. `src/` has one place per
layer: `src/sources/` for sources and actions, `src/flows/` for UI state,
`src/buttons/` for presentation and `src/layout.ts` for layout and wiring;
`LAYERS` names them. `layerRules` is the dependency-cruiser configuration
that keeps them apart (a button or a flow never imports a source, a source
imports no button, flow or layout, nothing imports the layout) and
`findLayerViolations` runs it on a project, reporting each import that
crosses a rule by the file and the import as written, and each module under
`src/` that sits in no layer. The `liquideck-layers` command is that check
for the project it runs in, so a project's `check:layers` script is the
command and nothing else.
