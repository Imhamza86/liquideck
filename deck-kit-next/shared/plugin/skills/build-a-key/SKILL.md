---
name: build-a-key
description: This skill should be used when building an agreed design into a LiquiDeck user project on `@liquideck/core/next`: adding a key, a dial, a strip layer, a container, a page or a source, wiring a key to data, or making a press change the world. It gives the walk through the project's places, in order, from the source to a green `pnpm run check`.
---

# Build a key

A user project on `@liquideck/core/next` has its code in a few places under
`src/`, each written by the role that owns it (`the-model` has the table).
The walk goes through them in this order, because each step is typed by the
one before. Nothing is written outside these places.

## 0. Learn the API from what ships

The authoring API is the declaration files `@liquideck/core/next` ships, with
a doc comment on every symbol. `@liquideck/testing/next` documents the test
deck the same way. Read the symbols a step needs before writing it, and read
the project's existing files in the same place for the house style. The
project's `README.md` says what is already there. `${CLAUDE_PLUGIN_ROOT}/skills/the-model/SKILL.md`
gives the model and its rules, and `${CLAUDE_PLUGIN_ROOT}/skills/draw-a-key/SKILL.md`
covers what a key draws. `${CLAUDE_PLUGIN_ROOT}/examples/` is a small deck in
this form, every file of which type-checks.

## 1. The source and its actions (the curator)

`src/sources/<app>.ts`, one file per app:

- **The source.** `defineSource` with a name, the shape of its data (the
  fields the keys will show, with their kinds), a cadence, and a fetch.
  `defineEventSource` is for data pushed rather than polled.
- **The shape.**
  - A date is `"date"`, and the fetch returns a `Date`, never its string.
  - A field that may be missing ends in `?`, and the fetch says `undefined`
    for it, never `null`.
  - A closed set of strings is `oneOf(...)`.
  - The fetch converts a client's other forms (an ISO string, `null`) only
    where its published type says they arrive.
  - The deck refuses data outside the shape.
- **The logic.** Business logic lives here: which tasks count as past due
  belongs to the source, not to a key.
- **A failed fetch rejects.** The deck keeps the last data and marks it
  stale, so the source never catches its way to a zero.
- **The actions.** The source's actions sit beside it, in `defineActions`.
  Each is `action(run, { expect })`, and `expect` says what the data becomes
  when it works.
- **Secrets.** A secret is declared by name, `secrets: ["mactsApiKey"]` on
  the source or once on the action group, and handed to the fetch or the
  run as `secrets.mactsApiKey`. The source reads no file and no variable for
  it.

<!-- example: src/sources/omnifocus#source -->

Before writing the actions, apply the rule from `the-model`: anything that
must later be undone lives in the world as data. Write the record and the
source that reads it back here, not as UI state in a key.

Test: `test/<app>.test.ts` drives the source's own logic (which tasks count
as past due) on data the test writes. A test never reaches the user's real
app.

## 2. The deck's UI state, if more than one control reads it (the designer)

`src/state/<name>.ts`, made at module scope, so the owner is the deck. Only
state that more than one control reads goes here. State that is one key's
own is made in that key's factory (step 3), and state that is a container's
is made in its `content` (step 4). Each handler is pure. A revert after idle
is derived from a `touchedAt`, as `the-model` says, and a moment that ends a
value is an `expires`.

## 3. The key (the designer)

`src/keys/<design>{{ext}}`, one design per file. `key({ read, role, show, tap,
hold, down, up })`:

- `read` takes from the view what the key needs: `view.data(source)`,
  `view.get(state)`, `view.now`, `view.page`. Return one value, the whole of
  what `show` and the presses need. Write it first.
- `show` draws from that value alone, as `draw-a-key` says, with the look as
  a table when it depends on a status.
- `tap` (and `hold`, which does what `tap` does when left out) returns
  effects: an action (`openForecast()`), a message (`cascade.ring(list)`),
  a list of them in order, or nothing. A press may be a function of what
  `read` returned and the view: `tap: ({ task }) => task && completeTask(task.id)`.
- `role` names the key's role for the deck's style.

A dial is `dial({ read, role, strip, turn, press, hold, touch })`. `turn` is
handed the ticks, and `step(value, ticks, range)` keeps a number within a
range. `touch` is a tap on the dial's own slice. A strip layer is
`stripLayer({ read, draw, tap })`. While `draw` returns a tree, it covers
the strip and takes every tap on it.

A key that needs its own state is a factory that makes it, so each call is
a key with its own. A key that shares state is handed it. Say which the
design means before writing it (`the-model`, "Coupling is where state is
made").

## 4. A container, if keys appear over part of a page (the designer)

`container({ area, shows, content })` in `src/keys/`: an area of rows and
columns, the item it shows for (or `undefined` while closed), and the keys
for an item. It is keyed by the item, and state made in `content` is its own.

## 5. The deck (the designer)

`src/deck.ts`, the default export:

- `page(name, placements)` is a page.
- `at(row, column, key)`, `across(row, column, keys)` and `columns(row,
  column, keyColumns)` place controls, by row and column from 0.
- `showPage(name)` is the effect that shows a page.
- `defineDeck({ device, pages, start, dials: { 1: …, 6: … }, strip, style })`
  is the deck.
- The deck refuses at start a placement that overlaps another (except a
  container over keys), a page name no page has, and the two refusals of
  `the-model`.

<!-- example: src/deck -->

## 6. Tests on the test deck (both roles, their own places)

`test/<design>.test{{ext}}` starts the whole deck headless with `startDeck(deck,
{ at, data })`: at a fixed local time, with the data each source serves as
`serving(source, data)`. `serving` types the data by the source's shape, so a wrong field is a
compile error.
- **Reading a control.** `live.key(row, column)`, `live.dial(n)` and
  `live.strip` read what a control shows now. `shows` is its tree after the
  style. Animations are declared there, not evaluated. `texts` is the text
  in it, in order.
- **Presses and data.** Press with `tap()`, `hold()`, `turn(ticks)`,
  `press()` and `touch()`. `live.serve(source, data)` reports new data,
  `live.fail(source, message)` fails a refresh, and `live.emit(source,
  event)` and `live.disconnect(source)` push to an event source.
- **The clock.** `live.advance(ms)` moves it. Expiries, `after`s and polls
  happen on the way, on the beat.
- **Actions.** Every action is recorded in `live.fired` and none runs, so
  nothing real is touched. A recorded run stays open, with its expected
  change laid over the data. `live.failRun(action, message)` fails the
  oldest open run, and its change drops. The next `serve` of the source
  settles it as worked.

Assert what the design says, written by hand: the picture before the first
data, with data, when the source fails and goes stale, what a press fires,
what an expected change shows at once and what a refusal puts back. Expected
values come from the design, never from running the code and copying what
came out.

<!-- example: test/rings.test -->

<!-- example: test/cascade.test -->

## 7. `pnpm run check` in the project

Types and tests, green, before anything is said to be done. Before you say
you are done, check the layer rule by reading your imports:
- a source imports no key, state, style or deck;
- a key imports only the sources and actions it reads and fires;
- only `src/deck.ts` places controls.

## Throughout

Every line that exists to satisfy the framework rather than to express the
design, and would read the same in any deck, is written as short as the API
allows and listed in the report. Those lines are LiquiDeck's findings. The
user is not told about them; the project is.
