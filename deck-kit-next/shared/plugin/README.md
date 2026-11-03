# deck-kit

The Claude Code plugin a LiquiDeck user's agent works through. A LiquiDeck
user never reads the code of their deck: they tell their agent what they
want, and the agent designs it, builds it and maintains it. Deck-kit is what
that agent carries: two roles that write the deck's code, one that only
reads it, the skills that know the order of the work and the model the deck
is written in, the integrations guide that says how a deck reaches a Mac
app, and a small example project.

It is a plugin of prompts and skills, not a package: nothing here runs on
the deck.

This deck-kit teaches the model of `@liquideck/core/next`: a deck reads
data, UI state and the clock, and draws SVG. {{jsx: Its frames are written as JSX. || objects: Its frames are written as plain node objects and component calls.}}

## What is here

- `agents/designer.md`: the **designer** owns the keys (`src/keys/`), the
  deck's UI state (`src/state/`), the style and its roles (`src/style.ts`,
  `src/roles.ts`) and the deck (`src/deck.ts`), researches the Elgato
  Marketplace, GitHub and npm, shows options before building, and never
  obtains a Marketplace plugin's code.
- `agents/curator.md`: the **curator** owns the sources and actions
  (`src/sources/`) and the [integrations guide](integrations/README.md),
  reads the guide before searching, and answers for the data route and the
  permission prompt the user will see.
- `agents/reader.md`: the **reader** is the prediction subject. After a
  build, a fresh agent with this definition is shown the code and asked what
  an interaction will do and draw; it has the three read tools and runs
  nothing, so a right answer can only come from the code being legible.
- `skills/`: `arc` (the order of the work and who does what),
  `research-before-proposing`, `before-any-code`, `the-model` (data, UI
  state and the clock, and the rules that follow from them), `build-a-key`,
  `draw-a-key` and `tell-the-user`, one purpose each.
- `integrations/`: the guide. `README.md` holds the rules every role reads;
  one file per app holds that app's routes, permissions and limits.
- `examples/`: a small deck written in the model, every file of which
  type-checks against the API. The skills quote it.

## The arc

A user's sentence ("make me some buttons for OmniFocus past due, due today
and due soon") becomes keys in four steps, each with its skill:

1. **Research before proposing.** The integrations guide first, so the route
   is the right one before anything is searched. Then the Marketplace, by
   listings and screenshots only, for what users of the app's plugins
   already expect; the plugin code is never downloaded, unpacked or read.
   Then GitHub and npm, with a license check on anything used. Then the
   app's own automation documentation, for what is actually possible.
2. **Three things before any code.** The styling source: the app's design
   language unless the deck has a style. The ask is underspecified, so the
   designer offers options, with a throwaway prototype when a picture
   decides it. The data route and the permission prompt, stated plainly by
   the curator, with what is hard and what is impossible.
3. **Build a key.** The curator writes the source, the actions with what
   each expects the data to become, and the test of their logic. The
   designer writes the key, any UI state it needs where its owner is, the
   placement in the deck, and a test that starts the whole deck with the
   data each source serves. `pnpm run check` in the project, green.
4. **Tell the user.** What was built, what it will ask them to allow, what is
   not possible.

The orchestrating agent, the one the user talks to, dispatches the roles and
writes nothing under `src/` itself. Two lines fail a run whatever it builds:
a Marketplace plugin's code obtained through the Marketplace, and a test or
eval that writes to the user's real app.

## How it is checked

From LiquiDeck's repository, `node deck-kit-next/check.ts`. It checks four things:
- the plugin is what the generator makes from `deck-kit-next/shared/`, the one place the prose is written;
- it is structurally a plugin, as `deck-kit/` is checked;
- each role names the layers it owns and the ones it never touches;
- the examples type-check against the API.
