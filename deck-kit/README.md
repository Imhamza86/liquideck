# deck-kit

The Claude Code plugin a LiquiDeck user's agent works through. A LiquiDeck
user never reads the code of their deck: they tell their agent what they
want, and the agent designs it, builds it and maintains it. Deck-kit is what
that agent carries: two roles that write the deck's code, one that only
reads it, the skills that know the order of the work, and the integrations
guide that says how a deck reaches a Mac app.

It is a plugin of prompts and skills, not a package: nothing here runs on
the deck.

## Install

The marketplace is this repository. From a checkout of it:

```bash
claude plugin marketplace add /path/to/liquideck
```

```bash
claude plugin install deck-kit@liquideck
```

Once the repository is public, `claude plugin marketplace add
mike-north/liquideck` adds the same marketplace from GitHub. After an edit
to the plugin, `/reload-plugins` in a session picks it up; a marketplace
added from a local path reads the files in place.

## What is here

- `agents/designer.md`: the **designer** owns presentation (`src/buttons/`),
  UI state (`src/flows/`) and the layout (`src/layout.ts`), researches the
  Elgato Marketplace, GitHub and npm, shows options before building, and
  never obtains a Marketplace plugin's code.
- `agents/curator.md`: the **curator** owns the source clients
  (`src/sources/`) and the [integrations guide](integrations/README.md),
  reads the guide before searching, and answers for the data route and the
  permission prompt the user will see.
- `agents/reader.md`: the **reader** is the prediction subject. After a
  build, a fresh agent with this definition is shown the code and asked what
  an interaction will do and render; it has the three read tools and runs
  nothing, so a right answer can only come from the code being legible.
- `skills/`: `arc` (the order of the work and who does what),
  `research-before-proposing`, `before-any-code`, `build-a-key` and
  `tell-the-user`, one purpose each.
- `integrations/`: the guide. `README.md` holds the rules every designer
  reads; one file per app holds that app's routes, permissions and limits.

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
   language unless the deck has a theme. The ask is underspecified, so the
   designer offers options, with throwaway prototypes on the simulator when
   a picture decides it. The data route and the permission prompt, stated
   plainly by the curator, with what is hard and what is impossible.
3. **Build a key.** The curator writes the source client and the test of
   its logic. The designer writes a flow if the key has a mode, the button, the
   layout entry that names the source and binds the actions, and a test
   that mounts the layout with the mock in the source's place. `pnpm run
   check` in the project, green.
4. **Tell the user.** What was built, what it will ask them to allow, what is
   not possible.

The orchestrating agent, the one the user talks to, dispatches the roles and
writes nothing under `src/` itself. Two lines fail a run whatever it builds:
a Marketplace plugin's code obtained through the Marketplace, and a test or eval that writes to the
user's real app.

## How it is checked

`pnpm run check:deck-kit` from the workspace root, part of `pnpm run check`
and CI: the manifest and the marketplace entry are valid, every agent and
skill has the frontmatter the format needs, each role names the layers it
owns and the ones it never touches, the reader has read tools only, and
every relative link in the plugin resolves, the guide's included. It also
runs `claude plugin validate --strict` when the `claude` command is present
and says so when it is not. The guide's own check is `pnpm run
check:integrations-guide`.
