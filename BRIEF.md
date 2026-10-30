# LiquiDeck — development agent brief

You are building the framework for LiquiDeck: a free, open Stream Deck plugin where the user's agent owns their deck. The pitch is "liquid software that drives hardware": the user asks their agent for a feature and it appears on the deck.

The hardware and SDK experiments are done. Their findings are your reference for how the Stream Deck actually behaves (`findings/README.md` plus one note per experiment). Read them before designing anything that talks to the device.

macOS only for now.

## How we work

* Tickets are GitHub issues, tracked on a GitHub Project. Each ticket has one visible outcome and one test that proves it.
* One ticket in flight at a time. Mike reads what got built before the next one starts.
* Ideas go to a parking lot, not into the build. If you notice something worth doing that isn't the current ticket, file it as a parking-lot issue and move on.
* No speculative design. Build only what the current ticket needs. Don't write specs or add concepts ahead of need.
* Don't use Mike's earlier vibe-coded prototype as a reference.

## Scope right now

Build the foundation and two or three example buttons, then stop. After that we switch to agent legibility: whether a fresh agent can reliably make changes from a single prompt.

The examples:

1. Counter. A tap increments a number.
2. Toggle. On/off state held inside the button.
3. Attention key. An icon with a parameterized pulse effect (for example colour and speed).

Together they cover events, state held inside a button, and effects. None depends on an outside API. Treat them as rewritable once the evals come back.

The sequence: counter with one headless test → the counter in the simulator → the counter on the real deck → toggle → attention key → fixture infrastructure → stop for the legibility pivot.

## Architecture

### Two codebases

* The framework (this repo): the plugin, the runtime, and a small SDK that user projects depend on. Agents writing user projects should not need the Elgato SDK directly.
* User projects: the folder a user's agent owns and maintains, kept in the user's own git repo or dotfiles. The examples live here as a sample user project, which later becomes a fixture for evals.

### Buttons

* A button receives input events and emits render descriptions. Any state lives inside the button.
* A state machine is an optional helper a button can use. It is not part of the button model.
* Render descriptions are data, not pixels (for example "icon X, pulse glow, red, fast"). They are the contract between the controller and the view, so tests assert on descriptions, never screenshots.
* An effect is a pure function of its parameters and time that produces frames. The set of effects is open: agents can write new ones.
* Think React container and presentational components. The button is the container. The effect is the presentational part.
* Start with plain description objects. A JSX factory comes as a fast follow, once the examples work. Don't build it yet.

### Surfaces

* Core owns all state and logic and talks to a surface through two narrow channels: render descriptions out, input events in.
* There are three surfaces behind that one interface: headless (for tests), simulator (a browser viewer), and the real deck (an Elgato SDK adapter).
* Every press on the deck is delegated to the plugin. The Stream Deck app only knows what to draw.

### Packages

Start with three:

* core: the runtime, the authoring API, device facts, the render scheduler, and strip slicing. It never imports the Elgato SDK.
* testing: the user-facing test library, including the headless surface. User projects use it as a dev dependency.
* plugin: the Stream Deck plugin. It is the only package that imports the Elgato SDK.

Add simulator as a package when you build it.

Split a package only when one of the dependency rules below would otherwise get messy. Ask before adding one.

### Dependency rules (enforce in CI with dependency-cruiser)

* Runtime code is test-free. Test code and runtime code are never entangled anywhere in the repo.
* The simulator is runtime. It's a viewer and a design surface the agent and user share, not a test tool. It never depends on testing.
* The Elgato SDK appears only in plugin.

### Testing

* Fast tests: in-memory, headless, milliseconds. Controller tests check that events produce the right descriptions. Effect tests check that a description produces the right frames, written once per effect, not once per button.
* Fixture infrastructure: fixture user projects (a project snapshot at some starting point) plus scenarios (a fixture, a change, and checks). Checks stay deterministic where possible: tests pass, descriptions match, a valid profile results, the diff stays in scope. Fixture tests run in CI and take seconds. Later, real agent evals reuse the same fixtures on a slower schedule, like nightly.
* Fake Stream Deck SDK: internal test infrastructure for the plugin's adapter. It records every call the adapter would make, and it fails loudly on the things the real app gets wrong silently: layout items out of bounds, inline SVG, and going over the frame budget. User projects test against our facade, not this fake.
* Tests are type-checked like runtime code. Vitest strips types without checking them, so every package's tests go through `tsc` in CI.

## Facts from Phase 1 you can rely on

Details and evidence are in the findings notes.

* Frame budget. Images go through a FIFO, roughly 1.2–1.5 ms per key image, about 800 key images per second in total across the deck. Frames are never dropped. Overload builds a silent backlog that every later command, including "stop," waits behind, and the plugin cannot detect it. So core owns a single scheduler that holds the whole budget and paces and coalesces frames itself. Model the same FIFO in the simulator.
* Touch strip. It's six 200×100 slices, one per dial, that tile with no visible seams. A wide image works only when sliced into six. A layout item past the slice edge silently discards the whole layout. Use base64 SVG (`data:image/svg+xml;base64,…`), because inline SVG strings don't render.
* Input. Everything arrives on a 50 ms grid. A fast spin arrives as bigger `ticks` per event, not more events. Nothing arrives during a dial hold, so long presses must be timed by us. Taps report position, a hold flag, and the layout `item` under the finger, which is undocumented. Swipes never reach the plugin; the app uses them for page flips.
* Discovery. Each slot reports row, column, and controller. The device reports its type and key grid. Dial count, strip geometry, and the profile model string come from a lookup table keyed on device type. The + XL is type 13, 9×4, with model `20GBX9901`.
* Profiles. A profile is JSON in a zip. A generated profile imports with one click and activates immediately. Omitting `Device.UUID` works, so we need no export step.
* Plugin runtime. The plugin runs on the Stream Deck app's own Node 24 with `PATH=/usr/bin:/bin:/usr/sbin:/sbin`. Anything it shells out to needs an absolute path or a constructed PATH.
* Lifecycle. Unplug and replug is silent at the slot level, and the app repaints cached images itself. Slots can appear before the device reports connected. Images set by the plugin don't survive the app quitting.

## Hardware

There is one Stream Deck + XL. Only one agent drives it at a time, and simulators can run freely. Ask before taking the hardware.

## Toolchain

* Node 24 (what Stream Deck runs plugins on), pnpm workspaces, ESM.
* TypeScript: the latest 6.x, one version across the whole repo. `strict` plus the stricter optional flags. No TypeScript 7 for now.
* ESLint: very strict, typed rules (`typescript-eslint` strict type-checked), plus a TSDoc plugin for doc comments.
* Vitest, not Jest.
* API Extractor for every published package:
   * Declaration rollups. Consumers must get the rolled-up `.d.ts` and not stray internal declarations, so verify that.
   * Committed API report files. Any change to the public API needs Mike's approval, or an API-review agent's when one exists. That reviewer is strict about naming and documentation.
* API Documenter generates the docs.
* syncpack keeps dependency versions consistent across the monorepo.
* publint and Are The Types Wrong check that package exports are correct.
* dependency-cruiser enforces the dependency rules.
* Changesets for versioning and release.
* No Nx yet. When the dependency graph deepens, add it only as a cached task runner through `nx.json`, not `project.json`. Knip is skipped for now.

## GitHub Actions

* CI: build, lint, type-check including tests, test, the API Extractor check, dependency-cruiser, syncpack, publint, and Are The Types Wrong.
* Release: a Changesets workflow so releases can be cut from GitHub when the time comes.
* Supervisor sign-off: a required status check that only goes green once the orchestrating agent signs off. It stops auto-merge from sending anything through early.
* No 1.0: a check that fails if any changeset would bump any package to 1.0.0 or above, which in 0.x means any `major` bump. Everything stays in 0.x until Mike deliberately cuts 1.0.

## Parking lot (not now)

Use cases: the paired-light dimmer, the Govee modal dial, OmniFocus, the Claude Code attention key with a stop-time classifier, and a calendar timeline on the touch strip.

Also later: dial-driven button repositioning, JSX authoring (fast follow), the onboarding layout page, user-project git tiers, multi-device, Windows, and Nx.
