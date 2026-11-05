# Build process

How a ticket moves from branch to `main`, and the commands behind it. The rules
themselves are in `BRIEF.md`; this page is the mechanics.

## One command checks everything

```bash
pnpm run check
```

builds every package, then runs the package checks, the workspace checks and
the tests concurrently. The CI workflow runs the same tools one at a time so
each is a named step. The pieces:

| Script | What it checks |
| --- | --- |
| `pnpm run build` | `tsc` emit for every package, then the API Extractor rollup. Fails if an API report has drifted. |
| `pnpm run check:lint` | ESLint, typescript-eslint strict type-checked, TSDoc syntax. |
| `pnpm -r check:types` | `tsc --noEmit` per package over `src/` and `test/`. Tests are type-checked, not only stripped. |
| `pnpm run check:types` | `tsc --noEmit` over the workspace scripts and configs. |
| `pnpm run test` | Vitest, one project per package plus one for the workspace scripts. Needs no build first: it builds the packages itself when their output is missing or older than their source (see below). |
| `pnpm run check:api-report` | API Extractor compares the public API with the committed `etc/*.api.md` report. |
| `pnpm run check:declaration-rollup` | Packs each package and fails if the tarball carries any declaration file other than the rollup. |
| `pnpm run check:depcruise` | dependency-cruiser enforces the dependency rules from the brief. |
| `pnpm run check:syncpack` | One version of every dependency across the workspace. |
| `pnpm run check:publint` | publint, strict mode, on each package. |
| `pnpm run check:attw` | Are The Types Wrong on each packed package, ESM-only profile. |
| `pnpm run check:no-major-changeset` | No changeset declares a `major` release. |
| `pnpm run check:fixtures` | Every recorded scenario under `scenarios/`: a fixture user project, a recorded change, four checks. `docs/fixtures.md` has the formats. |
| `pnpm run check:evals` | Every agent-driven scenario under `scenarios/` reads, and every results file beside it has the fixed shape, empty or filled. Drives no agent. `docs/fixtures.md` has the formats and how a run is driven. |
| `pnpm run check:integrations-guide` | Every route named in `deck-kit/integrations/` is installable: npm packages at the stated version or newer, `osascript` on the `PATH`; a route named in prose must be in a route table. Skips with a message when the registry is unreachable. |
| `pnpm run check:deck-kit` | The `deck-kit/` plugin is structurally sound: manifest and marketplace entry valid and agreeing on the name, every agent and skill carrying the frontmatter the format needs, each role naming the places of a user project it owns and never touches as the model assigns them, the reader holding read tools only, every link in the plugin resolving, every passage a skill quotes matching the example project, and the example project type-checking. Runs `claude plugin validate --strict` when `claude` is present and says so when it is not. |
| `pnpm run check:starter` | deck-kit's starter (`deck-kit/skills/start-a-project/starter/`) is what `fixtures/counter-only` makes standalone, with every framework dependency at the version its package declares. `pnpm run fix:starter` writes it; the release's `version-packages` runs that after `changeset version`, so the starter names the versions released. |
| `pnpm run build:docs` | API Documenter writes the API docs to `docs/api/` (generated, not committed). |

## Testing needs no build first

On a fresh checkout, `pnpm test` at the root, or `pnpm test` in a package
under `packages/`, passes straight after `pnpm install`. Some tests run a
package as a consumer does, from its `exports` and `bin` at `dist/`: the
command-line tools as subprocesses, the pack command, the simulator's page.
Vitest's global setup (`scripts/vitest/ensure-built.ts`) runs `pnpm run build`
before the tests when any package's `dist/` is missing or older than its
source, so a test never runs against a stale build. A package's `test` script
passes `--root ../.. --project <name>` so it runs the same root configuration.
Runs that start together, such as `pnpm -r --filter "./packages/*" test`, take a lock
for the build, so one builds and the others wait.

The sample deck and the fixtures are user projects that a run copies out of
the repository, so their own `test` script stays a plain `vitest run`; it
imports the packages through `dist/`, so run it after `pnpm test` or
`pnpm run build`, which also means a bare `pnpm -r test` is not a fresh-checkout
command. Type checks (`pnpm -r check:types`) likewise read the
packages' rolled-up declarations from `dist/` and need `pnpm run build`.

## Running a deck

After `pnpm run build` (or a `pnpm test`), run the sample deck's tests,
preview it in the browser, or pack its plugin:

```bash
pnpm --filter sample-deck test
pnpm run dev
pnpm run build:deck
```

`dev` serves `examples/sample-deck/src/deck.ts` in the simulator with live
sources. The simulator hosts the deck on an emulation of the Stream Deck app,
so pages change only as they do on the device: drag across the strip past one
slice's width (right to left for the next page, left to right for the
previous), use the `‹` `›` buttons or the ← → keys, or press a key that shows
a page. Every swipe wraps. The page marked between the arrows is the one the
device shows. A banner above the device shows anything the real app would get
wrong silently, such as images sent faster than it draws them. `build:deck` packs that same module into `examples/sample-deck/dist/`,
producing one `.streamDeckPlugin`. The plugin carries the deck's profile, with
one page per page of the deck, and its manifest declares it. Packing does not
install the plugin or contact the device.

`liquideck-simulator --no-secrets src/deck.ts` runs with an empty secret store:
the deck's sources read no secret, so it shows what it shows when one is
missing, and your own store (`~/.config/liquideck/secrets`) is never opened.
Use it to preview a deck without your own secrets, or to see its missing-secret
state.

A user project runs `liquideck-simulator src/deck.ts` for its browser preview
and `liquideck-plugin pack src/deck.ts` to pack it, as its `dev` and
`build:deck` scripts; deck-kit's starter has both. Install the generated plugin
in the Stream Deck app only when the user asks to put it on hardware. The pack
command prints the plugin's path and the one `open` command that installs it.
The profile installs with the plugin; there is no separate profile to open.
The plugin can switch the device's pages only in the profile its manifest
declares, so a profile imported by hand would sit beside it as a second
profile the plugin cannot move.

Tests use `startDeck` from `@liquideck/testing`: a fixed clock, source reports
supplied by the test, and recorded actions that never run. For a still image,
pass a test key's finished `shows` tree to `keySvg` from `@liquideck/core` and
save the returned SVG. An optional fixed `Date` evaluates its animations.

### On hardware

- **After a profile changes, unlink and link again.** The Stream Deck app reads
  a plugin's declared profiles only when the plugin is linked or installed.
  After a change to the deck's pages or the profile's name, a dev build needs
  `streamdeck unlink` and then `streamdeck link`, or a reinstall.
  `streamdeck restart` reloads the code but not the profiles, and a switch to a
  profile the app has not read again does nothing.
- **Uninstalling leaves the profiles behind.** Removing the plugin, with
  `streamdeck unlink` or in the app, keeps every profile it installed. Their
  keys show "?" until the plugin is installed again; delete them in the app by
  hand.

## Changing a public API

API Extractor keeps a report of each package's public API in
`packages/<name>/etc/<name>.api.md`. `pnpm run build` and
`pnpm run check:api-report` fail when the API changed and the report did not.
To accept the change:

```bash
pnpm run fix:api-report
```

then commit the updated report. Any change to a public API needs Mike's
approval, or the API reviewer's. The supervisor runs it on the pull request
before signing off:

```bash
/api-review <n>
```

It leaves a pending review on the pull request for Mike and never approves on
its own. `docs/api-review.md` has what it checks and why it runs where it
does.

## Changesets

Every user-visible change to a published package carries a changeset:

```bash
pnpm changeset
```

Pick `patch` or `minor`. Never `major`: every package stays in 0.x until Mike
deliberately cuts 1.0, and the `no-1.0` workflow fails any pull request whose
changesets declare a `major` release.

## Merging: the supervisor sign-off

Branch protection on `main` requires two status checks on a pull request's
head commit: `ci` and `supervisor-sign-off`. CI reports on its own. The
sign-off is a commit status that only the orchestrating agent sets, so nothing
merges before it has signed off.

To sign off pull request `<n>`, the supervisor first runs the API review
(above) if the pull request changed any `etc/*.api.md` report, and then runs:

```bash
gh workflow run supervisor-sign-off --repo mike-north/liquideck -f pr=<n>
```

The run looks up the pull request's current head commit and sets the
`supervisor-sign-off` status to success on it. A later push to the pull
request creates a new head commit with no status, so the sign-off must be
repeated after every push.

To see whether a pull request is signed off:

```bash
gh pr checks <n> --repo mike-north/liquideck
```

## Release

Merging to `main` runs the `release` workflow, which opens or updates the
"Version packages" pull request from the pending changesets. Merging that pull
request publishes the bumped packages to npm. Publishing needs an `NPM_TOKEN`
repository secret, and the repository setting "Allow GitHub Actions to create
and approve pull requests" must be on.
