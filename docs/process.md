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
| `pnpm run test` | Vitest, one project per package plus one for the workspace scripts. |
| `pnpm run check:api-report` | API Extractor compares the public API with the committed `etc/*.api.md` report. |
| `pnpm run check:declaration-rollup` | Packs each package and fails if the tarball carries any declaration file other than the rollup. |
| `pnpm run check:depcruise` | dependency-cruiser enforces the dependency rules from the brief. |
| `pnpm run check:syncpack` | One version of every dependency across the workspace. |
| `pnpm run check:publint` | publint, strict mode, on each package. |
| `pnpm run check:attw` | Are The Types Wrong on each packed package, ESM-only profile. |
| `pnpm run check:no-major-changeset` | No changeset declares a `major` release. |
| `pnpm run check:fixtures` | Every scenario under `scenarios/`: a fixture user project, a recorded change, four checks. `docs/fixtures.md` has the formats. |
| `pnpm run check:evals` | Every agent-driven scenario under `scenarios/` reads, and every results file beside it has the fixed shape, empty or filled. Drives no agent. `docs/fixtures.md` has the formats and how a run is driven. |
| `pnpm run check:integrations-guide` | Every route named in `deck-kit/integrations/` is installable: npm packages at the stated version or newer, `osascript` on the `PATH`; a route named in prose must be in a route table. Skips with a message when the registry is unreachable. |
| `pnpm run check:deck-kit` | The `deck-kit/` plugin is structurally sound: manifest and marketplace entry valid and agreeing on the name, every agent and skill carrying the frontmatter the format needs, each role naming the layers it owns and never touches as the design assigns them, the reader holding read tools only, every link in the plugin resolving. Runs `claude plugin validate --strict` when `claude` is present and says so when it is not. |
| `pnpm run build:docs` | API Documenter writes the API docs to `docs/api/` (generated, not committed). |

## Seeing a deck in the browser

```bash
pnpm run dev
```

runs the sample user project's `dev` script, `liquideck-simulator
src/layout.ts`, after a build. The `@liquideck/simulator` package serves its
own page, loads the layout module named on the command line and opens the
browser; the project contributes only its layout.

## Putting a deck on the real Stream Deck

```bash
pnpm run build:deck
```

builds the framework packages, then runs the sample user project's
`build:deck` script, `liquideck-plugin pack src/layout.ts`. The
`@liquideck/plugin` package bundles the plugin runtime together with the
project's layout module into `dist/com.liquideck.plugin.sdPlugin/`, zips it as
`dist/com.liquideck.plugin.streamDeckPlugin`, and writes
`dist/<project name>.streamDeckProfile`, a profile for the Stream Deck + XL
that places the plugin's key action on every key the layout uses.

Installing is two `open` commands, each answered with one click in the Stream
Deck app:

```bash
open examples/sample-deck/dist/com.liquideck.plugin.streamDeckPlugin
```

installs the plugin (click **Install**), and

```bash
open examples/sample-deck/dist/sample-deck.streamDeckProfile
```

imports the profile (click **Install**); the app switches the deck to it at
once. Because the layout is bundled into the plugin, a change to a button or
the layout means running `build:deck` and opening the plugin file again. Each
pack stamps the manifest with a build number taken from the pack time, so the
app sees a newer version of the installed plugin and offers **Update**; a
plugin with the version the app already has is refused as already installed.

To put the same layout on another device, name its type: `liquideck-plugin
pack src/layout.ts --device 3` writes a profile for Stream Deck Mobile
(`3`), with every placement checked against that device's key grid. Known
types are listed in the command's usage text.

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
