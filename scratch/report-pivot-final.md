# Report: the pivot's final step

Work stayed in the pivot worktree on `claude/pivot`. Both halves were already
merged at `57fab64`, and the deletion was already committed at `220e735`.
The in-progress root-path move was continued in place and completed in
`b34931d` (Mike North, no AI attribution). After that, `1df85fe` dropped the
layers step from CI, four API-review commits (`51f9c33`..`c9289b1`) named and
documented the public API exactly, and `885bdc2` gave `@liquideck/testing`
tests of its own; it had none, so its `test` script failed standalone.

## What was deleted, by package

- **core:** the button, flow, layout, render-description, overlay, polling,
  scheduler, wiring and image APIs and their tests were deleted in `220e735`.
  The parallel model directories, subpath exports, extractor configurations
  and API reports are now gone. The deck model and its tests occupy the root
  paths. The remaining source-fetching and schema machinery serves this model:
  it uses the native shape types, including closed string choices. The shape
  widening adapter, duplicated shape vocabulary and duplicate source authoring
  entry were removed. Device facts and secret scrubbing remain in use.
- **testing:** headless buttons, flows, mock sources, stand-ins and their tests
  were deleted in `220e735`. The parallel test-deck entry and report are now
  gone; the recording test deck is the root API.
- **plugin:** the old layout loader, profile generator, packer, their tests and
  the regex-based model dispatch were deleted in `220e735`. Packing and hosting
  use deck modules only. Imports now use core's root surface contract and image
  budget; the fake SDK no longer depends on deleted scheduler constants.
- **simulator:** the old simulator, FIFO model and related tests were deleted
  in `220e735`. The root API report now describes the deck viewer alone, using
  the root core API and JSX factory.
- **layers:** the package, CLI, API report and tests were deleted in `220e735`.
- **secrets:** no public API was deleted or changed. It continues to implement
  core's `SecretStore`; no changeset is needed for its unchanged API.

Outside the published packages, the authoring half replaced the old sample,
starter and kit, and removed the old-model eval execution machinery. The
remaining `scripts/evals/truth.ts` is the JSX test-deck truth implementation,
not the deleted simulator-based implementation. API-review test fixtures and
reviewer guidance now use the deck vocabulary.

## Public API now: one line per entry point

- `@liquideck/core`: deck/control construction and placement; sources and closed data shapes; actions, messages and owned UI state; clock, roles, style and drawing; `mountDeck`, `describeDeck`, `liveWorld` and their surface/world types; device facts, `SecretStore`; `keySvg`, `sliceSvg`, `stripSliceSvg`, `svgDataUrl` and drawing inspection helpers. Exact declarations: `packages/core/etc/core.api.md`.
- `@liquideck/core/jsx-runtime`: automatic JSX factory (`jsx`, `jsxs`, `Fragment`, `JSX`, `Component`).
- `@liquideck/core/jsx-dev-runtime`: development JSX factory (`jsxDEV`, `Fragment`, `JSX`).
- `@liquideck/core/package.json`: package metadata.
- `@liquideck/testing`: `startDeck`, `serving`, and `Serving`, `Fired`, `TestKey`, `TestDial`, `TestStrip`, `TestDeck`, `StartOptions`; `TestKey` and `TestDial` extend core's `ShownControl`. Exact declarations: `packages/testing/etc/testing.api.md`.
- `@liquideck/testing/package.json`: package metadata.
- `@liquideck/plugin`: no JavaScript library exports; the plugin runtime and packer are internal.
- `liquideck-plugin pack <deck-module> [--out <dir>] [--name <profile>]`: pack the deck's plugin and profile.
- `@liquideck/plugin/package.json`: package metadata.
- `@liquideck/simulator`: `mountDeckViewer`, `DeckViewer`, `DeckViewerOptions`.
- `liquideck-simulator <deck-module>`: serve the browser surface for a deck.
- `@liquideck/simulator/package.json`: package metadata.
- `@liquideck/secrets`: `userSecrets`.
- `liquideck-secrets set <name>`: store a secret supplied through standard input.
- `@liquideck/secrets/package.json`: package metadata.

There are no compatibility exports or model aliases. The complete fixture is
`fixtures/acceptance-deck`; its package name and pack-test reference agree.
Decks are authored in JSX; node types describe the resulting drawing.

## Run path, preview and releases

- Root `dev` delegates to the sample's browser preview of `src/deck.ts`.
- Root `build:deck` delegates to the sample's packing command for that module.
- Only existing workspace CLI packages were restored as sample development
  dependencies. No npm dependency was added or downloaded.
- The documented serializers are public through core's root. The
  `before-any-code` skill again asks the agent to show a picture, using the
  finished test key's tree and a fixed animation moment. Its quoted example
  is type-checked with the kit.
- There is one minor changeset each for core, testing, plugin and simulator.

## Validation

`pnpm run check` **passed, exit 0** at `f38059e`: all package builds and API
reports, workspace lint/types/dependency checks, package publication/type
checks, declaration rollups, no-major check, recorded scenarios, eval records,
integration guide and deck-kit validation. **591 tests passed** (574 before the
testing package's 17).
The official Claude plugin validator also passed; it did not install a plugin
or create or manage a Claude session.

The testing package's own tests (`packages/testing/test/test-deck.test.ts`)
assert the test deck's documented contract: data served at the start, a polled
source read as `undefined` and an event source as no events until served, tap
and hold told apart on the deck clock, runs recorded and never performed,
expected changes laid over data until a serve or a failed run settles them,
stale readings after a failed refresh or a disconnect, expiry on advance, page
flips and their refusal, dial turns, presses and touches, strip layers, and a
replug. Two tests are worth knowing about: an unserved event source reads an
empty list, not `undefined`, because its data is the kept events; and
`flipTo` of an unknown page currently throws synchronously from a method typed
to return a promise, so the test wraps the call to hold either way. Making the
test deck's verbs reject rather than throw is a follow-up.

A clean build was checked after removing generated distribution output.
The final successful full-check log is `scratch/check-pivot-final.log`.
The new closed-choice schema test was run failing before the adapter was
removed, then passed with the source and runtime tests. The public serializer
tests cover portable SVG, escaping, animation moments and the current counter
value after a press.

`pnpm run build:deck` also passed and produced both sample artifacts in
`examples/sample-deck/dist/`; neither was installed. The kit's throwaway
preview example was bundled and executed successfully, producing
`scratch/proposal.svg`. The temporary bundled script was removed afterwards.
The live `dev` command was not launched; simulator behavior is covered with
the existing fake world and document tests, without reading real secrets.

## Remaining mentions of the retired model

- `docs/research/`, `findings/` and `experiments/` were preserved as requested.
- Historical scenario asks, grading instruments and result files retain their
  original vocabulary and paths. Their README history sections describe that
  provenance. The historical run names were preserved.
- `scripts/evals/arms.ts` retains the archival labels `today`, `v2-jsx` and
  `v2-objects`; the corresponding error-message assertion in
  `scripts/evals/whole-deck.test.ts` names them. Conservative choice: preserve
  recorded labels instead of rewriting evidence. They permit shape-checking
  historical records only; those arms cannot be prepared or rescored.
- The intent-share classifier retains object-form set-aside rules so historic
  scores remain comparable; it is not an object-form authoring path.
- Changesets and this report name the removed APIs to explain the change.
  Active source, imports, JSX settings, packer settings, fixture paths and
  teaching material do not use the retired model subpaths or version names.

## Hardware checks carried from the device report

1. Resolve device page switching: the runtime's `showPage` changes its page,
   but the plugin does not call `switchToProfile`. Decide on hardware whether
   to ship a profile per page and switch, or rely on device swipes. Until
   validated, preserve the device half's conservative behavior.
2. Re-measure the queue budget: 540 images/second, 16 fps, and at most 33
   moving trees per frame are inherited figures, not newly measured here.
3. Verify that the real app draws a full-slice SVG data URL sent through the
   single feedback item in `layouts/slice.json`.
4. Verify that flipping a device page emits `willAppear` for its slots with
   the generated `Settings.page`, so the runtime follows the device page.

## Follow-ups

- Replace the deleted layers check with a check for the current user-project
  placement and import rules. No automated user-project check enforces them
  now; deck-kit ownership guidance and scenario diff scope are not a substitute.
- Complete the four hardware checks above and a real-browser interaction smoke
  test. Browser tests here use a minimal document stand-in.
- The JSX factory API reports retain API Extractor's inherited notes about
  drawing types not separately exported by those factory entry points; the
  types are exported by core's root and all publication/type checks pass.
- The API review pending on the pull request for this branch has four findings
  held for Mike's decision (its items 16, 22, 23 and 37/39); the other findings
  are fixed in `51f9c33`..`f38059e`. The review has to run again on the new head.
- Make every `TestDeck` verb report a refusal as a rejection rather than a
  synchronous throw, so callers that chain `.catch` see it.
- The brief asked for `scripts/evals/truth.ts` to be deleted as old-model
  code; it is the test-deck truth implementation and was kept. See above.
- Keep the authoring half's recorded limits visible: kit examples use an SDK
  declaration stub, and scenario JSON currently has no date-serving format.

No PR was opened and no GitHub content was written apart from the requested
branch push. No hardware, real secret store, Keychain or Application Support
directory was accessed. The idle Claude agent was left alone.
