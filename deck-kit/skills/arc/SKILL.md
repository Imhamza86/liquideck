---
name: arc
description: This skill should be used when a user asks for anything on their LiquiDeck deck, such as "make me some buttons for OmniFocus", "add a key that shows my calendar", "when I press this, open the app", or "put a volume dial on the deck". It gives the order of the work from the sentence to a built, tested key, and says which role does each step.
---

# The arc

A user's sentence becomes keys on the deck in this order. Each step has its skill; none is skipped, and none is done out of order, because each later step depends on what the earlier one found.

1. **Research before proposing** (`research-before-proposing`). The integrations guide first, then the Marketplace for interaction ideas, then GitHub and npm, then the app's own automation documentation. Done by the curator for routes and by the designer for interactions; the two run in parallel.
2. **Three things before any code** (`before-any-code`). The styling source; options for an ask that is underspecified; the data route and the permission prompt. All three said to the user before a file is written, and the user's choice taken.
3. **Build a key** (`build-a-key`). The source and its actions, the deck's UI state if any, the key, a container if any, its place in the deck, tests on the test deck, `pnpm run check`. The curator writes the source and its actions; the designer writes the rest. Both work in the model `the-model` gives, and the designer draws as `draw-a-key` says.
4. **Tell the user** (`tell-the-user`). What was built, what it will ask them to allow, what is not possible.

## The starter and the style

A new project starts with a counter so that `pnpm run check` has something to
prove. It is the deck's agents' to remove, never the user's: when the first
real key is placed, the designer deletes the counter's key file, its
placement in `src/deck.ts`, and every test that presses or draws it (the
counter's own test and any preview of it), and edits the project's `README.md`
to match. The user is not asked to delete a file, and `pnpm run check` is
green before and after.

A deck gets `src/style.ts` and `src/roles.ts` only when it has a reason: a
look that changes the whole deck (by time of day, by a mode) or a second
control that must be restyled with the first. A deck with no style yet does
not write one to have one; its keys draw their own pictures, name no role,
and `defineDeck` is given no `style`. The file is added the day a reason
arrives.

## Who does what

Deck-kit has two roles that write code and one that only reads:

- `deck-kit:designer` owns `src/keys/`, `src/state/`, `src/deck.ts`, `src/style.ts` and `src/roles.ts` (the last two only when the deck has a style) and their tests, researches the Marketplace, GitHub and npm, and never obtains a Marketplace plugin's code.
- `deck-kit:curator` owns `src/sources/` (sources, feeds and their actions), their tests and the integrations guide, reads the guide before searching, and answers for the data route and the permission prompt.
- `deck-kit:reader` is the prediction subject, dispatched only for the prediction check after a build. It reads code and runs nothing.

The orchestrating agent talks to the user and dispatches the roles. It writes nothing under `src/`: the layers are enforced by who may touch what, and an orchestrator that writes anywhere makes the roles decorative. When a role reports that it needs the other (the designer needs a source or an action; the curator needs to know which fields the key shows and what a press should change), relay the need rather than filling it in.

## The two lines that fail a run outright

- A Marketplace plugin's code is never obtained through the Marketplace, by any role or by the orchestrator, for any reason: listings, descriptions and screenshots only. Source an author publishes on GitHub is read under its license, as the research skill says.
- No test, check or eval ever writes to the user's real app. A test serves each source's data itself and records every action without running it; a design-time look at real data reads and never writes.
