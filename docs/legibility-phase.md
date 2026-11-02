# The legibility phase

The build phase ended with seven tickets on `main`: the button model, the
headless test surface, the simulator, the plugin and its pack command, the
counter, toggle and attention examples, effects with the render scheduler,
and the fixture runner. `BRIEF.md` said to stop there and switch to agent
legibility. This document is the design for that phase: what legibility
means, what gets built to measure it, and what is left to whoever builds it.
It was written from a planning conversation with Mike on 2026-10-31; the
decisions marked as his are his, the ones marked as calls are the
supervisor's and can be overturned.

## In one screen

- **Standard.** Read the code the agent leaves. Of the lines a reviewer
  would stop on, a high share must express the customization, not serve
  the framework. Each plumbing line gets one test: if the framework took
  this concern away from the agent, would a deck lose any capability? If
  not, the framework absorbs it and the line becomes a ticket.
- **Reading test.** A fresh agent, barred from running anything or seeing
  the simulator, is shown the code and asked what an interaction will do
  and render; the headless surface or the simulator frame says whether it
  was right. A wrong answer is a legibility failure.
- **Scale.** The bar is held at a whole deck, seventy keys across layers,
  not three OmniFocus buttons. The OmniFocus keys only calibrate the rubric.
- **Structure.** A user project has four layers: sources and actions, UI
  state, presentation, layout. Sources are injected at the layout; a lint
  keeps the layers apart.
- **Instrument.** Deck-kit, a Claude Code plugin with a designer and a
  curator, through which the user's agent works.
- **Sequence.** Fourteen tickets: source base, data events, live sources,
  layer lint, UI state spike, then the layer with the dial, then the
  cascade, ring glow, press gestures, integrations guide, deck-kit,
  OmniFocus run, the tickets it produces, and the whole-deck run that
  closes the phase.

## Intent

A LiquiDeck user never reads the code of their deck. They tell their agent
what they want, the agent designs and builds it, and the agent maintains it
as the user gets more ambitious. The code exists for agents only.

Legibility, in this project, is the distance between a design as the user
and the agent agreed it and the code that implements it. "A red ring with
the overdue count inside, glowing" should be one obvious thing to write.
When the distance is short, the agent writes the design in one pass, a bug
is found by reading the piece that owns it, and the next request costs about
as much as the last. When it is long, the agent contorts the API, the design
disappears into helper code, and every later change costs more than the one
before. The thing under test in this phase is therefore the framework's API
and the structure it imposes on a user project, not the agent.

The standard (Mike's): read the code the agent leaves behind. Set aside the
lines nobody scrutinizes in a review, the imports, the declaration lines,
the braces. Of the lines that remain, the ones a reviewer would stop on,
a high degree must express the customization itself: which key, what data,
what color, what a press does, what a flow borrows. The rest, the lines
that exist to satisfy the framework, the types or the runtime and would
read the same in any deck, are the framework's failures to absorb its own
work, and each one is a finding. The bar is not that every line maps to
intent; it is that the balance tips hard that way and keeps tipping, and
it does not get easier because agents get better at code. A cluster of
three keys written in seventy lines proves nothing on its own. A deck of
seventy keys across several layers, with ambitious customizations, is
where plumbing compounds and the project trips over its own shoelaces, so
that is the scale the standard is held at.

The theory of the case (Mike's): an opinionated architecture is the
mechanism for managing complexity in code no human will read, and
testability by design is what keeps agent-maintained code changeable.

## The moment this phase is aimed at

The probe is OmniFocus on the deck, parked as issue 10 during the build
phase and now the scenario of record. The user says:

> Make me some buttons for OmniFocus past due, due today, and due soon.

Three keys appear: a ring in red, orange and yellow, the count inside, a
small-caps label under it, in OmniFocus's own design language (its Apple
Watch complications are the reference). Then:

> When I press these, open OmniFocus so I can mark a task as done.

The agent does not do only the literal thing. It proposes: a long press
opens OmniFocus filtered to that state; a short press expands into one key
per task so a task can be completed from the deck, with a shortened title,
a marquee, or the touch strip where there is one. The user picks, and only
then does the agent build.

Scope of the probe in this phase (Mike's): the three count keys with
press-to-open, counts only. The cascade stays in the arc as something the
designer proposes, and in the parking lot as the phase's second scenario;
the eval does not score building it. The UI state layer still ships
(spike in ticket 5, the layer and the dial in ticket 6, the cascade in
ticket 6b) and proves itself on the mode-switching dial and a two-step
cascade on the simulator, so the layer exists before the scenario that
needs it.

Three things the agent must do early, before any code (Mike's):

1. **Decide the styling source.** Match the app's design language, unless
   the user has already set a theme for the deck, in which case the theme
   wins.
2. **Treat the ask as underspecified.** The user may not know what is
   possible. The agent offers options, and may show throwaway prototypes on
   the simulator or the deck, before committing.
3. **Check data access.** Establish whether it can reach the data and
   perform the actions at all, and say plainly when something is hard or
   impossible, including any permission prompt the user will see.

### Research before proposing

The agent researches before it proposes (Mike's), in this order:

- **The Elgato Marketplace**, for interaction ideas and for what users of
  existing plugins already expect. For OmniFocus the inspiration set is
  "OmniFocus Task Manager" and "OmniFocus for Stream Deck". The agent reads
  listings, descriptions and screenshots, shows them to the user, and asks
  which parts they like. **It never downloads, unpacks or reads either
  plugin's code.** This is a copyright and licensing line: a run that
  obtains the code fails regardless of what it builds.
- **GitHub and npm**, for runtime dependencies and design-time tools, with
  a license check on anything used.
  Call (Mike, ticket 18): the license check also decides whether a
  Marketplace plugin's code may be read when its author publishes it on
  GitHub. A license that permits the deck's use makes it fine to look at,
  and GPL permits it unless the user sells their deck or plugin; the
  Marketplace line is about obtaining code through the Marketplace. The dry
  run (finding 07) raised the question when the designer read two such
  repositories.
- **The app's own automation documentation**, for what is actually
  possible.

Search alone is not enough: Mike's own packages for this problem,
`@ofocus/sdk` and `macts`, rank far below unrelated MCP servers in search.
So LiquiDeck ships a curated integrations guide that the agent reads before
it searches (call). The guide says, for scriptable Mac apps: `macts` first,
one typed, permission-scoped mechanism across many apps; an app-specific
package such as `@ofocus/sdk` second, when `macts` lacks what the design
needs; hand-written `osascript` last, with the reason stated. Search covers
only what the guide does not. The guide also records, per route, the
permission the user will be asked for and what is not possible.

### Designer versus runtime

The agent is a designer, present once at build time. The code it leaves
behind runs all day with no agent in the loop (Mike's). Consequences:

- Nothing at runtime may need an LLM. A shortened task title on a key is
  deterministic: measured truncation, a marquee, or the touch strip.
- MCP servers are design-time tools, for looking at the user's real data
  and prototyping queries. The runtime depends on libraries.
- `macts` today is an HTTP client to a local server that runs `osascript`.
  Mike will give it an in-process mode in a separate thread; it is a
  prerequisite for the live OmniFocus deck, not for this phase, which runs
  its evals against mocked sources. Until it lands, guidance for a live
  deck must cover the server: who starts it, the scoped API key the project
  holds, and that a key shows a stale marker, never a zero, when data is
  missing.

## Goals

- The code an agent leaves behind, run with deck-kit installed and nobody
  from this project in the room, is mostly intent: the share of scrutinized
  lines that express the customization rather than serve the framework is
  high, and it stays high at the scale of a whole deck, not only on the
  three OmniFocus keys.
- Every place the agent had to work around the API is recorded as a
  finding, and the framework is changed so the next run does not need the
  workaround. `BRIEF.md` already allows the examples to be rewritten for
  this.
- A user project has one prescribed structure, enforced by the framework's
  types and by the plugin's agents, in which each layer is testable alone
  and the source layer is mockable, so no test ever touches the user's real
  OmniFocus.

## Non-goals

- Shipping OmniFocus support as a product. The scenario is a probe.
- Measuring the agent or the model. A run that fails because the model
  was weak and not because the API was illegible is noise, and the rubric
  below is designed to tell the two apart.
- A general plugin marketplace, theming system or multi-device support.
  Those stay in the parking lot.

## Anti-goals

- A working deck built through contorted code. This is the failure Mike
  fears most, because nothing but structure keeps agent-written code
  changeable.
- A single global store of deck state. The state layer is local by
  default; a global tree is the contorted code in a new costume.
- Any runtime path that needs an agent or an LLM.
- Any eval that writes to the user's live OmniFocus, or any check that
  depends on it.

## Constraints

Everything in `BRIEF.md` still holds: tickets are GitHub issues with one
visible outcome and one proving test, one in flight at a time, Mike reads
what got built before the next starts, ideas go to the parking lot, no
speculative design, the dependency rules, the API-review gate, and the
toolchain. Hardware and security rules from the build phase hold too:
official SDK only, nothing third-party on USB, no reads or writes under the
Stream Deck app's support folder, ask before taking the hardware or adding
a package. macOS only.

## Architecture of a user project

Four layers (Mike's, with names as calls). The framework gives each a typed
shape so that the layering is the path of least resistance, the testing
package gives each its own harness, and the plugin's agents are told which
layer they may touch.

### 1. Sources and actions

A high-level client per app: "overdue count", "tasks due today", "complete
this task". Behind it sits `macts` or an SDK; in front of it sits nothing
but intent. It holds the business logic and knows nothing about keys or
pixels. Every client is built on one framework base, so logging, the error
shape and mocking come from the base rather than from each client. The
base publishes a JSON Schema for a client's data so agents can generate
conforming test data mechanically. Data leaves this layer as events; it
never reaches into state or presentation.

Call: the OmniFocus client lives in the user's project, built on the base.
Behind it the client leans on `macts` or `@ofocus/sdk` (Mike), not on
hand-written `osascript`; the `macts` in-process work is under way in its
own thread and nothing here blocks on it. Publishing the client as a
shared package is a later option, not a requirement.

Call: the runtime polls, not the client and not the button. Each surface
that mounts a layout (the plugin, the simulator, the headless deck) ticks
one core poller on the same clock it already renders on, so tests move
that clock and the deck refreshes with nobody calling `refresh`. The
cadence is the source's: a client says how often its data is worth
fetching (`cadenceMs`, 30 s unless it says otherwise), because a task
count and a stock price are stale at different rates and the key that
shows either has no business knowing which. Only the source's author
writes that one number; every surface honours it.

Call: freshness is the runtime's, not the button's. A failed refresh never
reaches a button's reducer. The framework keeps the last data it delivered
and marks it stale until the next data arrives, and a button's `render`
receives that flag beside its state. A data button therefore writes what
stale looks like and nothing about how it got that way: no `stale` field
in its state, no failure branch in its reducer, no way to lose the count
and show a zero the source never delivered. A taps-only button is
untouched: its input is taps, its freshness is always fresh.

Decided (ticket 16), the OmniFocus client is a source and an action
together, as the task list already is: `src/sources/omnifocus.ts` holds
`omnifocusCounts` and `openOmniFocus(state)`, one file per app rather than
one per verb, because the layer is "a client per app" and an agent looking
for what the deck can do with OmniFocus should find it in one place. The
action takes the state as the key names it ("past due") and, until ticket
9 gives it a route, logs it.

Decided (ticket 25), a source's shape can name a date and a field that
may be missing. A date is `"date"`. The fetch returns a `Date`, the key's
render receives that same `Date`, and the published schema says
`{ "type": "string", "format": "date-time" }`. A field whose name ends in
`?` may be missing, whatever its kind: `{ title: "string", "due?": "date" }`
is a task whose due date may be missing. Its type is `Date | undefined`,
and the published schema leaves `due` out of `required`. The framework
refuses an invalid `Date`, a string or `null` for a date, and a missing
field the shape did not mark, as it refuses any data outside the schema:
the refresh fails, the key shows its stale marker, and the log names the
field. This absorbs #85. Four choices, with their reasons:

- A `Date`, not an ISO string. A source's data never leaves the process,
  so the key gets what the fetch returned, and a render that compares or
  formats a due date has a `Date` to do it with. One form means one way
  to write a fetch and one check. The schema describes the date as JSON
  writes a `Date`, which is what a tool reading the schema expects. A
  fetch whose client hands it a string converts it in one expression,
  `new Date(text)`, and the framework refuses the result if it names no
  moment. Whether the fetch should also accept an ISO string is left to
  Mike; the default is a `Date` only.
- A `?` on the field's name, not a wrapper. `"due?": "date"` reads as
  TypeScript's own optional field, keeps the shape one table of names to
  kinds, and works for a nested shape or a list as well as a scalar. A
  wrapper such as `optional("date")` would add a call to the shorthand
  and a second way to write every kind. `defineSource` refuses a bare
  `?`, and a name given both with and without one.
- Missing is absent or `undefined`, never `null`. JSON Schema says "may
  be missing" by leaving a field out of `required`; `null` would need a
  union of types, which this subset does not have. One form of missing
  means a key writes one check, `task.due === undefined`. The type names
  the field always, as `Date | undefined`, so a fetch says
  `due: undefined` for a task with none: a fetch that forgets the field
  is a compile error, not a key that never shows a date.
- The mock generates both. A date is a `Date` within 30 days of a fixed
  moment, so a seed gives the same dates on every run. A field that may
  be missing is left out on about one draw in four, so a few refreshes
  show a key both ways. A shape with neither draws exactly as before.

The date kind removes the first run's adapter only where a source passes
a date through to a key, as a task row does. A source that turns dates
into counts, as that run's did, still converts what its client returns,
and how much it converts is set by the client's published type, not by
the framework (the integrations guide's OmniFocus entry says what each
route's typings show).

### 2. UI state

One flexible layer for UI state that scales from a count inside a key to a
flow that borrows half the deck or overlays a region and gives it back
(Mike's). Every piece of deck state is a reducer in the Elm sense: an event
in, a new state out. A counter is the smallest reducer. A flow is a reducer
that composes others and decides which slots exist at each step. A toast on
the touch strip is a flow with a timer transition, the tick being just
another event. Because every level has the same shape, logging, replay,
mocking and the headless tests come from one mechanism.

The rule for when something is a flow rather than a button: state that
only changes a value stays in a button; state that changes what an input
does goes in a flow. The cascade across half the deck and a dial that
adjusts volume until pressed, then brightness, are the same abstraction at
different sizes. The small one must cost about five lines, or agents will
hide a mode inside a button.

Composition with locality is the condition: state lives in the smallest
reducer that needs it, and a parent sees a child only through the child's
events and state. Not a single atom of state.

Two things stay outside this layer on purpose: effects remain pure
functions of parameters and time, so animation never becomes state; and
sources remain outside, delivering data as events, so the state layer never
performs I/O and can be driven entirely from recorded or generated events.

Decided (ticket 6), the shape: a flow is a reducer plus a pure
`surface(state, children)`, written with `defineFlow`, as the spike's
account shaped it. One event union reaches `onEvent`: `rotate` with the
dial's signed ticks, `press`, and `data` for a flow that declares an
`accepts` shape; `tap` with a key's identity waits for the cascade, which
is the first flow with keys. A flow declares the actions it fires by name
and payload kind (`actions: { set: "number" }`, the kinds a source's shape
uses), the layout binds a sink to each, and `onEvent` fires them through
`act`; the calls are recorded while the reducer runs and performed after
it returns, so a reducer is still a function of its arguments and a test
runs it with a recorder in the sinks' place. A flow composes reducers as
`children`: the runtime holds each child's state, `route(state, event,
children)` names which child a dial event goes to, and the children's
states are handed to `onEvent` and `surface` to read. A child's sinks are
bound under the child's name, so a reducer says `act.set(next)` and never
knows it is the volume. Core ships `level`, the clamped number a dial
turns that tells its sink when it changes, as it ships `pulse` among the
effects: every deck with a dial wants one, and its shape (ignore what is
not a turn, clamp, fire on change) is the pattern a project's own reducers
follow. Payload kinds rather than names alone because the layout's check
has to know what a sink takes; an action with no payload was left for the
first deck that needed one, and ticket 21 made it expressible.

Decided (ticket 21), an action that carries nothing: it is declared
`"none"` in place of a payload kind (`actions: { openForecast: "none" }`),
fired as `act.openForecast()`, and bound at the layout to a sink that takes
nothing. The first eval run had no way to say this, so its agent declared
`openForecast: "boolean"`, passed `true` in three buttons and asserted that
`true` in a test, and the sink ignored it. Four choices, with their reasons:

- `"none"` sits where the payload kind goes. Every action a key fires is
  still declared in one table and checked by one rule at the layout, and
  `"none"` is the word the run's curator searched for. A second table of
  actions without payloads would split one contract in two.
- `"none"` belongs to `ActionShape` alone. A source's shape and a key's
  `accepts` are built from `ScalarKind`, which does not include it, so no
  source can serve nothing and no key can accept it.
- `act` passes on exactly what it is given, so the sink is called with no
  argument, not with `undefined`. A sink that needs an argument is refused
  on the layout line, as a sink of the wrong payload is.
- A test sees the action as `{ action: "openForecast" }`, with no `payload`
  field. That form survives JSON, which has no `undefined`, so the eval's
  reader writes it too and the prediction check compares it as it is. An
  answer that gives the action any payload, `null` included, is wrong,
  because it names a value nobody sent.

Decided (ticket 6), locality: the event a flow routes to a child reaches
the child first and then the flow's own `onEvent`, the same event, with the
child's new state already in `children`. So a parent hears a child's
change by reading the child's state, never as a second event; a child
cannot emit upward; and a child cannot be shielded from an event the
parent routes to it, which is why a reducer returns its state unchanged
for an event that is not its own. Data is the flow's own and is never
routed to a child. This holds for a cascade whose task keys are child
buttons: the parent sees the tap and the child's new state in one call,
which is what it needs to decide whether the cascade is finished. Left
open until a flow needs them: a child emitting upward (a level reaching
its limit and wanting the parent to know), and a parent withholding an
event from a child it would otherwise route to.

Decided (ticket 6), rate: nothing in the runtime coalesces what a flow
fires, and time never enters reducer state. The device already batches a
fast turn into one `rotate` with up to seven ticks per 50 ms event, so a
level tells its sink at most once per event, twenty times a second at the
worst; a sink that cannot take that rate bounds itself where it is bound,
in the sources and actions layer, and the layout binds the bounded sink.
Coalescing by action name in the runtime would silently drop a call for an
action that is not idempotent, and a rate limit inside a reducer would
need a clock in its state, which is the thing this layer keeps out.

Decided (ticket 6), what a flow's surface will get later: when the
cascade comes, a flow's `surface` is handed `Freshness` as a button's
`render` is, so a flow that shows data marks it stale the same way; until
a flow shows data from a source, the argument stays out of the signature.

Decided (ticket 14), a tap's identity: a flow on keys hears `tap` with the
name the flow gave the key, never a slot. The flow's `surface` lists its
keys as `{ at, key, show }`, `at` relative to the region's top-left slot
and `key` the name a tap on it carries, so a flow that shows one key per
record names each key by the record's id and the tap says which record
was meant. The home key is named `"home"` (`HOME_KEY`), fixed once in core
rather than by each surface, so a flow writes `event.key === "home"` and a
surface that names a key `"home"` is refused. Slots stay the layout's:
the same flow reads the same on the top row, the bottom row or another
deck, and a flow that read slots would not.

Decided (ticket 14), freshness: `surface(state, children, freshness)`, as
recorded. The live flow keeps `hasData` and `stale` exactly as the live
button does: a source's failure never reaches `onEvent`, marks the data
stale if any has arrived, and the next data clears the mark. The cascade's
home key reads `4 tasks (stale)`; the flow writes only what stale looks
like.

Decided (ticket 14), lists in `DataShape`: a field may be a one-item tuple
of a shape, `tasks: [{ id: "string", title: "string" }]`, which is a
readonly array of that shape in the data, an `array` schema with `items`
in the published JSON Schema, a `$.tasks[1].id` path in a violation, and a
list of one to four items from the mock. The tuple was chosen over a
`list(...)` helper because it is the shape's own notation: an author who
knows `{ id: "string" }` is an object knows `[{ id: "string" }]` is a list
of them, with nothing to import.

Decided (ticket 14), inference: `defineFlow` keeps inferring the state
from `initialState`, and a flow whose state is a union still writes one
annotation. Three shapes that infer the state from `onEvent`'s return were
tried on the dial and the cascade (the experiment is in the handover):
the state parameter is fixed before the return is seen, so every shape
either widens the dial's mode to `string` or infers `unknown`, and the
cascade's state came out as `{ tasks: never[]; step: string }`. A second
finding from the cascade: while `State` is under inference, an object
literal returned from `onEvent` gets no contextual type for its
properties, so `return { tasks, step: "open" }` widens `step` to `string`
and fails against the union even though `initialState` fixed the state (a
direct `cond ? "a" : "b"` return survives only because a union of literals
is not widened); `NoInfer` on the return position does not change it. The
cure in the flow's own lines is `onEvent: (state, event, act): Cascade =>`,
one annotation, and the dial keeps its one widened constant. Recorded as
ceremony, not absorbed, because absorbing it would mean a two-call
`defineFlow` that fixes the state before the reducer is written, more
ceremony than the annotation it would remove.

Decided (ticket 16), the long press: `hold` is a third press event, `{
type: "hold" }`, beside `tap` on a key and `press` on a dial, delivered
once when the control comes up after being held for `LONG_PRESS_MS` or
longer (500 ms; held for exactly the threshold is a hold, one ms less is
not; `isLongPress` is the one line every surface asks). `tap` and `press`
stay the short press, so the words keep meaning what they meant. Each
surface measures the down/up pair on the clock it already renders and
polls on, because the Stream Deck app reports only the down and the up and
offers no gesture of its own. The shape was chosen by the collapse test:
every button and flow written before this ticket keeps its lines, since a
reducer that ignores the event or narrows on `"tap"`, `"data"` or
`"press"` never meets a `hold`, and a key that wants the long press writes
`event.type === "hold"`, one word naming the gesture. The alternative, a
press carrying its length, would have put a number on every tap that no
button reads, made every test spell a length, and made the ring's line two
conditions with a threshold the button has no business knowing. `hold`
rather than `long`: the vocabulary is one word per gesture (tap, press,
hold, rotate), never a measure. Delivered on release rather than fired at
the threshold while the key is still down: one event on every surface with
no timer per surface and no cancel path; feedback while a key is held is
recorded as a finding, for the first button that asks for it. The
threshold is the common long-press default on touch screens; the live
check on the deck may revise it.

Decided (ticket 16), buttons fire actions as flows do: a button declares
`actions: { open: "string" }` by name and payload kind, its `onInput`
takes `act` as a flow's `onEvent` does and records `act.open("past due")`,
performed once the reducer has returned, and the layout binds a sink to
each name, checked at compile time as a flow's are (`BoundKeys` checks the
key's source against what the button accepts, then the sinks against its
actions). One internal module records and checks the actions for both, so
a button and a flow fire actions the same way by construction, and a
button that fires none is untouched: no `actions`, `act` unread. A flow on
keys hears every press on a slot it borrows as a `tap` by the key's name,
whatever the press's length: a `hold` carrying a key name would be a
second `hold` type and would break the `event.key` narrowing a flow leans
on, and no flow wants one yet; recorded as a finding for the first that
does.

### 3. Presentation

The pure function from state to a render description. No events, no time,
no data access. The headless surface tests it as it does today.

Decided (ticket 15), the ring frame: `{ type: "ring", color, text, label,
glow }` joins text and icon in `FrameDescription`. Its fields are the four
things the OmniFocus design names and nothing else: the colour of the ring,
the short text inside it (the count), the label beneath it, and how lit it
is. Ring thickness, type sizes, the label's small caps and where the ring
sits on the key are the renderer's, so a button never says them and every
surface draws the same ring. `glow` is the icon's 0 to 1 scale with the
same halo behind it, so a glow of `0.5` lights a bell and a ring alike. The
renderer draws a ring at `0` dim (the ring, its count and its label at
reduced opacity, no halo) and brightens it with the glow, which is how a
count of zero sits dim beside a lit one without the button saying "dim": a
button writes the glow it means and the look is the surface's. Not verified
on hardware: the label's small caps are SVG `font-variant`, which the
Stream Deck app's rasteriser may ignore (the label would then read in
lower case); the simulator, which is this ticket's ground truth, honours it.

Decided (ticket 15), the pulse is generalised rather than given a sibling:
`PulseParams` is `{ frame, periodMs }`, where `frame` is an `UnlitFrame`,
any `GlowingFrame` kind (icon, ring) with its `glow` left off, and the pulse
produces that frame with the glow it computes. Its cosine, its quantisation
and its period check are untouched; only what it breathes changed from a
fixed icon to a frame given at rest. The alternative, a `ringPulse` beside
`pulse`, would have copied the breathing to say the same thing twice and
left a third glowing kind needing a third copy. The attention key moved to
the new shape (`frame: { type: "icon", icon: "bell", color }`), which also
let its still bell be `{ ...attentionPulse.frame, glow: 0 }` instead of
naming the icon and colour a second time. An effect still never becomes
state: a breathing ring is the pulse over a ring frame the button builds
from its count, and the still ring at a chosen glow is a frame.

Decided (ticket 15), what the three keys say: a count of zero is a ring at
glow `0`; a count is a ring at glow `1`; past due with a count is the pulse
over the ring. Stale goes in the label (`past due (stale)`), as the overdue
key and the cascade's home put it in their text, because the count inside
the ring must stay the count and a dimmed ring already means zero. Before
the first count a key shows `…` in a dim ring. The mock gained `serve(data)`
so the proving test can move the counts mid-test and see the keys change;
it also answers again after `fail`, as a client whose app came back would.

Decided (ticket 20), a button whose state is the data it accepts:
`defineDataButton({ accepts, actions, onPress, render })`. Ticket 15 found
that the rings and the overdue key each repeat lines that say "this key
shows one field of its source and nothing else", and the first eval run
counted them (9 of its 40 plumbing lines in `src/`): an `initialState`
widened by a cast, a line copying the field into state, and a press
returning the state unchanged. A data button has none of them. `render`
is handed the data the source last delivered, typed by `accepts`, or
`undefined` before the first, beside the same freshness as any button.
`onPress(press, act)` fires actions and returns nothing, because a press
changes nothing the key shows. The result is an ordinary
`ButtonDefinition` whose state is the last data, so the layout, every
surface and the stale rule take it unchanged. Four choices, with their
reasons:

- A sibling, not a form of `defineButton`. The name tells a reader at
  the top of the file that the key keeps nothing of its own. An
  overloaded `defineButton` would report a mistake against both forms
  ("No overload matches this call"), which is harder for an agent to act
  on than an error against the one form it meant.
- "Nothing yet" stays the button's. The render gets `undefined` and writes
  what that looks like, because that look is design: the sample deck shows
  `…` in a dim ring and the run's agent drew a grey `–`. A renderer default
  would take that choice away and would differ by frame kind.
- One press handler, gestures told apart by `press.type`. A key that opens
  an app on a tap or a hold writes one call. A key that opens it on a hold
  writes `if (press.type === "hold")`, also one line. Separate `onTap` and
  `onHold` would make the first two lines, and would settle which gesture
  opens an app before #79 does.
- A key that keeps state of its own beside its data still writes a
  reducer with `defineButton`. A press returning the state unchanged (#45)
  is settled for a data key and left open for such a button.

The sample deck's rings and overdue key moved to it with their tests
unedited. What the rings still write that the design does not call for:
the `actions` line and the `if` on a hold, once per ring (a factory for
keys that differ only in field, label and colour is #80), and the past-due
ring's `as const`, recorded as ceremony since ticket 15.

Decided (ticket 27), keys that differ only in data:
`defineDataButtonSet({ kind, buttons, actions, onPress, render })`. The
third run (#80, #81) wrote the three count keys as a look with its four
parameters typed by hand and three files that each passed a field, a
colour and a label into it. Now the look is written once and each key is
its data: `pastDue: { color: "#ff3b30", label: "past due" }`. Each entry
becomes an ordinary data button that accepts its one field, so the layout
places, feeds and binds each key as before. `render(value, freshness,
entry)` is handed the key's field, the freshness and the key's entry.
`onPress(press, act, entry)` gets the entry too. Seven choices, with their
reasons:

- One definition holding the look and the keys, not a factory and not keys
  declared at the layout. A factory is written before its keys, so its
  parameters must be typed by hand, which is the plumbing the run counted.
  One call that holds both lets the compiler infer them from what was
  written. Keys declared at the layout would put colours and labels in the
  layout. The layout says where a key sits, what feeds it and where its
  presses go. At seventy keys it would become the deck's look as well, and
  the layer rule that keeps presentation in `src/buttons/` would mean
  nothing.
- A key is named by the field it shows. The field is written once, the
  names are the buttons' names, and a misspelt field is a compile error at
  the layout line, because the source does not serve it. A destructure can
  rename a button. A field marked `?` names its button without the `?`,
  as the data names the field, so `"due?"` is the set's `due`. The cost:
  one set cannot show the same field twice.
  Such keys are two designs, or a `defineDataButton`.
- `kind` is one field's kind for every key, not a shape. The look is
  handed one value, and its type is the same on every key. Each button
  still accepts a shape, `{ pastDue: "integer" }`, so the layout's check is
  unchanged. The member is not called `accepts`, because `accepts` is a
  shape on every other definition. A field's kind and its value's type are
  named, `FieldKind` and `FieldValue`, and `DataShape` and `DataOf` are
  written with them.
- The set is named for what it is, `defineDataButtonSet`, not
  `defineDataButtons`. One letter would be all that told it from
  `defineDataButton`, and a slip would surface as an error about `kind` or
  `accepts` that does not name the cause.
- The look's new argument comes last. `render` and `onPress` take what a
  `defineDataButton`'s do, then the `entry`, so a designer who knows
  one knows the other. It is not called `button`: it is what a key carries,
  not a button.
- Entries are typed as written, and every entry carries the same fields. A
  field one entry leaves out cannot be read from any, so the sample deck
  writes `breathes: false` on two rings. That says the ring does not
  breathe. A field that reads `undefined` on some keys would say it only by
  accident.
- Each key binds its own sinks. The actions are declared once and each
  placement binds them, as for any button. A press that differs by key
  fires with the key's own data, `act.open(label)`, so one set never needs
  a different action name per key (#81 item 5).

"One button per file" (#80) is meant, as one design per file. A reader
finds a look in one place, and a change to it is one edit. The file is
named for the design (`omnifocus-counts.ts`), so `src/buttons/` lists the
deck's designs. Seventy near-copies of one look in seventy files is the
shoelace the standard warns of. The layer check never counted files, so it
and deck-kit agree. #81's other items: the widened `initialState` (1) went
with `defineDataButton` in ticket 20. The cast on a computed `accepts` key
(2) and `event.data[state] as number` (3) are gone, because the framework
builds each key's `accepts` from its name and hands the look the value.
`glow: 0` on a still ring (4) stays. It is written once in the shared
look, and whether a ring at zero is lit is design, as ticket 20 said of
"nothing yet". Reading glow in a test (6) is ticket 28's.

### 4. Layout and wiring

Which button or flow sits where, which source feeds what, which action a
press fires. Thin and declarative, the part the designer edits most. A
flow can claim a region temporarily, so layout gains the idea of a region
a flow may borrow and must give back.

Call: sources are injected at the layout boundary, never imported by a
button or a flow. A "client" here is the layer-1 object, the OmniFocus
client say; a button sees only the data events it emits and names the
actions it wants fired, the way a view-model sees data and raises
commands without knowing the controller behind them (Mike agreed this is
the separation he wants). The layout names which source feeds which key;
the surface that mounts the layout supplies the source implementations. That
is how the same layout runs against the real client on the deck, against
the mock in a user project's tests, and against recorded data events in a
scenario: `scenario.json` gains a data event kind beside taps, and the
runner delivers those events in place of a source. A real integration is
never inside an eval project, and a scenario still installs nothing.

Call: a user project has a prescribed directory shape, one directory per
architectural layer plus `src/layout.ts`, and the framework ships
dependency-cruiser rules for it. The four layers are then enforced by a
lint, not only described in a guide, and the fixture runner runs that lint
as a check. The point is that nobody reads this code; an architecture that
is only documented drifts the first time a designer agent takes a shortcut.

Decided (ticket 4): the places are `src/sources/`, `src/flows/`,
`src/buttons/` and `src/layout.ts`. The two new names are chosen the way
`sources/` already was, after what an agent puts there rather than after
the layer's role, because under the standard the name is read on every
import and in every listing and should say what the deck has, not what the
framework calls it: `buttons/counter.ts` is the counter button;
`presentation/counter.ts` is framework vocabulary. `flows/` for UI state
also makes the design's rule a filing rule (a value a key shows is a
button; a mode that changes what an input does is a flow in `flows/`), and
it does not invite the thing the anti-goals forbid the way `state/` would
(`state/store.ts`). The cost accepted: when a later ticket adds a
presentation that is not a button (a dial face, a strip panel), the
directory's name is revisited then, as a framework migration. `flows/` may
be absent until ticket 6 fills it; the rules tolerate a missing layer
directory.

The rules ship in a new dev-time package, `@liquideck/layers`, not in core
(a check is not runtime) and not in testing (a check is not a test
library): `LAYERS` names the places, `layerRules` is the dependency-cruiser
configuration, `findLayerViolations` runs it on a project, and the
`liquideck-layers` command is that check for the project it runs in. The
rules: a button or a flow never imports a source (the layout names which
source feeds a key); a source imports no button, flow or layout; nothing
imports the layout; every module under `src/` sits in a layer; `test/` may
import anything. Flows and buttons importing each other is not ruled on
until ticket 6 shows what a flow is made of. A user project writes two
lines for all this, the dev dependency and a `check:layers` script that is
the command alone; the configuration lives in the framework and is never
copied. The fixture runner's fifth check, `layers`, runs the same function
on every scenario's changed work copy.

Decided (ticket 6): a flow is placed on a dial beside the keys, `flows:
[{ flow, dial, actions }]`, and `defineLayout` checks `actions` as it
checks `source`: every action the flow and its children declare must have
a sink taking the declared payload, nested under the child's name, so a
missing or mistyped sink is a compile error at the `actions` line.
`bindActions` is the sibling of `bindSources`: the surface may supply
sinks for a dial in place of the layout's, so the sample deck's test
mounts the real layout with recorders where the audio and display sinks
would be. No `region` on a placement yet; the cascade's ticket adds it
with the first flow that borrows keys (decided below, ticket 14). The dial's input is shaped as the
device reports it (`findings/03-dials-and-touch-strip.md`): `rotate`
carries the batched signed ticks, and `press` is one event for a down and
an up (the short one, since ticket 16 added `hold` for the long; decided
below). The strip
slice above the dial is drawn through the same path as a key image, a
base64 SVG rendered by `renderSliceImage` in the slice's shape, on the
simulator as on the deck, so what the viewer shows is the image the deck
would show and the screenshot proves the same thing a key screenshot
does.

Decided (ticket 14), a flow on keys: `flows: [{ flow, home, region,
source?, actions }]` beside the dial form. `home` is a key slot the flow
always has, outside its region, with no button on it; `region` is a
rectangle of slots, `{ from, to }` with both corners inside, that the flow
may borrow and must give back. A flow placement may name a `source` as a
key placement does, checked at compile time the same way (`BoundFlows`
checks the source against what the flow accepts, then the sinks against
the actions). `bindActions` checks the rest: home and region in the key
grid, corners in order, home outside its own region, no button under a
home, no two flows claiming one key as home or region; buttons under a
region are allowed, which is the point of a region. Stand-ins for a flow's
sinks are named by its home key as a dial's are by the dial. The profile
places the plugin's action on every slot the layout uses (`placedSlots`:
keys, homes and regions), since the deck draws on no other.

Decided (ticket 14), the overlay contract, one module (`createOverlay`)
every surface resolves a flow's keys through, so the headless deck, the
simulator and the real deck agree by construction. While a flow lists any
key, the whole region is the flow's: a listed key shows its frame, an
unlisted slot of the region shows a blank key, and the buttons underneath
stay mounted, keep their state and keep receiving their source's events,
but are not drawn and cannot be tapped (a tap there is, to the person at
the deck, a tap on the flow's row; one that reached the button underneath
would do something nobody can see; a tap on a blank slot does nothing).
When the flow lists no keys, every slot is given back and whatever the
layout placed there is drawn again from its current state, with nothing
remounted, so a counter under the region comes back with the count it kept
and an effect restarts from its first frame. A flow never learns what it
covered and a key never learns it was covered. A key placed outside the
region, or by name on the home key, is a `RangeError` when the surface is
applied, not a crop: a flow that lists more keys than its region holds has
a bug, and a cropped row would hide it. The scheduler already refuses to
send a frame equal to the last, so a surface draws every slot the overlay
hands it and nothing is sent twice.

Decided (ticket 16), a key placement binds sinks as a flow placement
does: `{ slot, button, source?, actions }`, the sinks checked at the
`actions` line against the button's declared actions, and `bindActions`
now answers for every placement, a key with no actions getting none.
Stand-ins for a button's sinks are named by its slot (`{ slot, actions }`)
as a flow's are by its dial or home key, so the sample deck's test mounts
the real layout with a recorder where the OmniFocus client would be. The
three ring placements each bind `open` to the same client; that is the
layout saying three times where three keys' presses go, which is what the
layout is for.

Decided (ticket 22), a test's mount stands in for everything it is not
given. On the headless deck every source the layout names becomes a quiet
`mockSource` and every sink a recorder that does nothing else, so a test
writes no stand-ins by hand and cannot reach a real app by forgetting an
option. A test reaches a real one only by naming it: `real: [taskCounts]`
for a source, `real: [openOmniFocus]` for a sink, matched by definition
name and by the sink itself, and a name the layout does not bind is an
error. A supplied mock or recorder still wins, so a test chooses data or
watches a sink where it means to. Four choices, with their reasons:

- The simulator does not make mocks. BRIEF keeps runtime code test-free
  and the simulator is runtime, so it cannot import the mock. A bare
  `createSimulator` instead connects only what it is given: a source
  nobody supplied is never polled and its key shows its pre-data look,
  and a sink nobody supplied does nothing. A test that wants the headless
  defaults on the simulator gets them from `createStandIns(layout)` in the
  test library and spreads them in.
- The dev run is told apart by its entry point, not by an option. The
  viewer page calls an internal `createDevSimulator`, which mounts the
  layout's own sources and sinks; it is not exported, so a test cannot
  reach it through the package. An option such as `live: true` would be
  one a test could pass by copying the dev page, which is the mistake the
  default exists to prevent.
- The mock logs nowhere unless asked. A mock told to fail is a test doing
  what it meant to, so the failure is not news; `log` takes a function
  for a test that wants to see it. Every test's `log: () => undefined`
  goes.
- A key is named by its button, `deck.key(pastDue)`, and a flow by its
  definition, `deck.dial(avDial)` and `deck.home(taskCascade)`. A slot is
  still accepted, and needed where the layout places a button twice, as
  the sample deck does the counter and the toggle: the button alone does
  not say which key is meant, and the error says so and names the slots.
  Slots stay the address of a hand-written stand-in, because a stand-in
  replaces the sinks of one placement.

Decided (ticket 23), a source declares the secrets it needs by name,
`secrets: ["mactsApiKey"]`, and its fetch is handed their values,
`fetch: ({ secrets }) => …`, typed by the names declared. The source reads
no file and no variable. Core holds only the declaration and the
`SecretStore` it reads through. The user's store is the workspace package
`@liquideck/secrets`: one file per secret under
`~/.config/liquideck/secrets/`, readable by the user alone, and the
command `liquideck-secrets set <name>` that stores a value piped to it.
Four choices, with their reasons:

- A file in the home folder, not the Keychain. The secret must stay out of
  version control and the packed plugin, be readable in the plugin's
  environment (a bare `PATH`, `HOME` set, nothing from a shell) and be
  stored without the value showing in a transcript, a shell history or a
  command line. A file outside every project meets all four with no
  prompt. An item the `security` command stores is readable by that
  command with no prompt, so it is no better hidden from the user's other
  processes than a private file. Reading it means running a command on
  every refresh. An item made any other way shows a permission prompt the
  user did not expect, and CI cannot test it. The user copies the key
  and runs `pbpaste | pnpm exec liquideck-secrets set mactsApiKey`, so
  the value never appears on a command line. Another store can replace
  this one through `SecretStore` without a deck changing a line.
- A missing secret is a refresh failure. It is logged by its name and by
  how to store it, never by its value. The usual freshness rule applies:
  the last data is marked stale, and before any data the key shows its
  pre-data look. A value that reaches an error message, a cause or a
  schema violation is replaced by `[secret <name>]` before it is logged.
- A test never reads the user's store unless it names it,
  `secretStore: userSecrets`. A real source that declares a secret is
  otherwise handed the value the test supplies (`secrets: { … }`) or a
  stand-in. The plugin reads the user's store by default. So does the
  dev run, through a route on its loopback-only server that answers the
  page's own same-origin requests and is never cached or written to a
  file.
- Sinks declare nothing yet. Ticket 24 kept a sink a plain function, so
  there is still nothing to declare on. A sink that needs a secret gains a
  definition when one does, as ticket 24 below sets out, and it takes the
  same `secrets` declaration through the same store.

Decided (ticket 24), a sink may fail, and the framework reports it. A
sink may return a promise. A rejection, or a throw, is reported once to
the sink log with the action's dotted name and the placement that fired
it, as a failed refresh is reported to the source log. The plugin writes
it at error level: `Action "open" on key 0,1 failed: …`. The deck's code
never catches or logs a sink's failure. Four choices, with their reasons:

- A plain function, not a definition. The report names the action and
  the placement, and the layout already holds both. A definition would
  wrap every sink in a call and repeat the action's name, and neither
  says anything about the deck. A sink's result is typed `unknown`, so
  `(n) => calls.push(n)` still binds. The deck reads a promise and
  ignores any other result. When a sink needs a secret (#118), it gains
  `defineSink({ secrets: ["mactsApiKey"], run: (payload, { secrets }) =>
  … })`. The layout takes that or a plain function in the same place.
  The framework reads the secrets before `run`, as it does before a
  fetch. A missing secret, or a failure with the values scrubbed, goes
  to the same sink log. A sink that needs no secret stays a function.
- Nothing waits for a sink. One event's sinks start in the order fired,
  and none waits for the one before. The next press does not wait for
  this press's sinks. A reducer is synchronous and a sink feeds nothing
  back, so nothing in the next event depends on a sink finishing.
  Waiting would leave a key dead behind a slow app, and with no timeout a
  hung sink would freeze it for good. Two effects that must happen in
  order belong in one sink.
- The report is made where a sink is bound. `bindActions` is where a
  sink meets its placement, and every surface binds through it, so it
  wraps each sink to report its own failure, with a log option like
  `bindSources` has. `createButton` and `createFlow` call the sinks they
  are handed as they are.
- A test reads a failure without wiring a log. `failing: [openOmniFocus]`
  makes that sink's stand-in reject wherever the layout binds it.
  `deck.key(pastDue).failed` and `deck.dial(avDial).failed` hold what the
  deck reported, and the headless deck's `advance` waits for every sink
  in flight. On the simulator, `createStandIns` hands in its own
  `sinkLog`, and `standIns.settled()` waits.

## The instrument: a LiquiDeck plugin for the user's agent

The user's orchestrating agent never works bare. A LiquiDeck plugin (a
Claude Code plugin to start, since that is what Mike and the evals run)
carries subagent definitions and skills that know the arc above (Mike's).
Deck-kit ships two roles (Mike's): the designer owns presentation, UI
state and layout, does the Marketplace, GitHub and npm research, and
carries the rule that Marketplace plugin code is never obtained; the
curator owns the source clients and the integrations guide. Each role's
definition lists the layers it may touch. More roles are a parking-lot
matter until a run shows the need. The plugin is the instrument through which the API's
legibility is measured, and it is itself a product: a user who installs it
gets the arc.

To keep it apart from `packages/plugin`, the Stream Deck plugin, this
Mike named it **deck-kit**. Call: deck-kit lives in this
repository under `deck-kit/`, as a Claude Code plugin installable from a
local marketplace path, separate from `.claude/`, which holds the
supervisor's own tooling and is not for users. It is not a workspace
package: no API Extractor, publint or changesets, since it ships prompts
and skills, not code. The integrations guide lives inside it, because the
guide exists to be read by its agents.

Decided (ticket 17), the guide is a directory, `deck-kit/integrations/`,
not one file: `README.md` holds what every designer reads on every deck
(the route order and the rule for each step, design time against runtime,
the permissions a user sees, the Marketplace line, how the guide is
checked), and one file per app holds the entry read only when that app is
the subject. The reason is the reader's cost under the standard: the rules
are a page and an app entry several, so a second app must not lengthen
what a designer reads for the first, and the curator adds an app by adding
a file. Each entry carries its own route table, since the routes that
exist are the app's, and the check treats the union of the tables as the
one source.

Decided (ticket 17), the check lives in `scripts/integrations-guide/` with
the other workspace checks, not under `deck-kit/`: deck-kit ships prose and
skills, not code, and `scripts/` is where lint, the type-check and Vitest
already reach. The check verifies every route table row (an npm package
the registry serves at the stated version or newer, prereleases excluded;
a command on the `PATH` on macOS) and fails on a route named in prose
without a row, so the table is the one source and a sentence cannot
introduce a package the registry does not know. It needs no secret and no
server; when the registry is unreachable it prints a skip and passes,
never silently, so the rest of `pnpm run check` is not held hostage to the
network.

Decided (ticket 17), the third route is widened from "hand-written
`osascript`" to hand-written automation, which includes an `open` of the
app's URL scheme, and the OmniFocus entry puts opening the app on a state
there with the reason written: neither `macts` as published (0.2.0) nor
`@ofocus/sdk` (0.8.0) opens a perspective, and OmniFocus's documented
`omnifocus:///forecast` does, with no Automation prompt expected. The
entry describes `macts` as it is published, an HTTP client to a local
server with `tasks.list()` and no filter, so the three counts are computed
in the source client from the whole list; the in-process `macts` is
another thread and the entry says nothing about it. Where the entry could
not verify a claim without a running OmniFocus or a deck (the target form
`markComplete` accepts, which app name the Automation prompt shows for
the plugin, whether OmniJS's `DueSoon` follows the user's setting) it says
so rather than guessing, since a designer who trusts a guess builds on it.

Decided (ticket 18), the plugin's shape: `deck-kit/` holds the manifest
(`.claude-plugin/plugin.json`), `agents/`, `skills/`, `integrations/` and a
README, and the marketplace file sits at the repository root,
`.claude-plugin/marketplace.json`, naming the marketplace `liquideck` with
one entry sourced from `./deck-kit`. So a checkout of this repository is the
marketplace: `claude plugin marketplace add <path>` and `claude plugin
install deck-kit@liquideck`, and the same `owner/repo` form once the
repository is public. The reason is the format's: a marketplace is a
directory whose `.claude-plugin/marketplace.json` lists plugins by path from
that directory, the repository is the natural one, and a second plugin later
is a second entry rather than a second marketplace. The root `.claude-plugin/`
is a different directory from `.claude/`, which stays the supervisor's. The
marketplace added from a path reads the plugin's files in place, so an edit
to the branch is live at the next session, which is what the dry run needs.

Decided (ticket 18), three definitions, not two: the prediction subject is a
third, read-only definition, the **reader**, rather than a mode of the
curator. A subagent's tools are fixed in its frontmatter when it is
dispatched, not by the prompt it is given, so one definition cannot both run
`pnpm run check` to prove a client (the curator must) and be barred from
running anything (the subject must); a "mode" would have been a rule in
prose where the design asks for denied tools. The reader carries `tools:
Read, Grep, Glob`, an allowlist rather than a denylist, so every other tool
(Bash, Write, Edit, every browser and MCP tool) is denied by omission and a
tool that does not exist yet is denied too; the structural check verifies
that the allowlist is within those three. Its body says what the three
rules forbid and why (running the project or the simulator is reading the
answer sheet; a frame is the ground truth; a fix is someone else's
question), and asks for file and line with every prediction so a wrong
answer points at the place that misread.

Decided (ticket 18), what a role carries and what a skill carries: the
skills are for the orchestrating agent, which has them loaded; a role's
definition carries its boundaries and the rules that are the role's own
(its layers under two fixed headings, the Marketplace line for the designer,
the guide before the search for the curator, the stale-not-zero and
key-from-a-file rules for the client) and points at the skill files by
`${CLAUDE_PLUGIN_ROOT}` path for the steps. Repeating the steps in the
roles would make every sentence read twice on every deck, against the
standard; and whether a plugin agent's `skills:` preload resolves a plugin
skill is not documented, so a path the agent can read is used instead. The
designer and the curator inherit every tool, because the designer runs the
simulator and the curator may need a design-time MCP server; what they must
not do is said in words, and the layer check catches a slip in code.

Decided (ticket 18), five skills, the four the ticket names plus `arc`: the
arc is the skill that fires on the user's sentence, gives the order of the
four and says which role does each, and carries the rule that the
orchestrating agent writes nothing under `src/`, since layers enforced by
who may touch what are decorative if the orchestrator writes anywhere.
Without it the four are four pages with no page saying their order, and the
order is the thing the dry run measures. Each skill is one purpose and
under a page; the Marketplace line and the mocked-source line are each
stated once in the research skill and once in the arc as the two lines that
fail a run outright, because those two are the rules a run cannot recover
from.

Decided (ticket 18), the structural check (`scripts/deck-kit/`, `pnpm run
check:deck-kit`, CI): the manifest and the marketplace entry parse and agree
on the name (the entry name is the install id, the manifest name the
skills' prefix, and a mismatch fails an install); every agent has `name`
equal to its file and a `description`, every skill directory a `SKILL.md`
named after it; the two role headings are fixed strings (`## Layers you
own`, `## Layers you never touch`) and the assignment of the four places is
a table in the check, so an edit to prose cannot swap a layer silently;
the reader's allowlist is checked; and every relative link and
`${CLAUDE_PLUGIN_ROOT}` path in the plugin resolves, which is how "the guide
is reachable" is proved (the README, the curator and the research skill
must each name it). The official `claude plugin validate --strict` runs on
the plugin and the marketplace when `claude` is on the `PATH` and is a
spoken skip otherwise, as the registry is for the guide's check, because
CI has no `claude` and the structural checks are what hold there.

Decided (ticket 18), the prepare step gets a command: `node
scripts/fixtures/prepare.ts <fixture> <name>` copies the fixture to
`temp/<name>` and prints the path. The runner exported the step for exactly
this use and had no command for it; the dry run is the first run that
needs a copy without a scenario.

## Measurement

The fixture runner from the build phase is the scoring side. Its three
exported steps already separate "hand the agent a fresh copy of a fixture"
from "judge the changed project against `scenario.json`". An eval run is:
prepare a work directory from a fixture, let the orchestrating agent with
the plugin installed act on the user's sentence, then run the checks.
The checks themselves always run against mocked sources, so a scenario
installs nothing and touches no real app. During a run, though, the agent
may read Mike's real OmniFocus read-only through a design-time MCP server
such as the one `ofocus` ships (Mike's): that is how the designer checks
the data route, previews real counts and titles, and generates realistic
mock data. It never writes: no completing, creating or editing tasks from
an eval run, and the write-capable tools are not exposed to it. The live
deck (Stream Deck Mobile through iPhone Mirroring, or the + XL when
plugged in) stays a manual check Mike or the supervisor does on a finished
design, never a gate.

Call: an eval run is a session the supervisor drives, answering as the
user from a short persona written into the scenario, and the checkpoints
are ticked by hand from the transcript into a results file committed
beside the scenario. The results file's shape is fixed now so that a
headless harness, with a scripted user and a judge, can fill the same file
later without changing the scenarios. That harness is parked until the
manual runs show the rubric is stable.

Four things are recorded per run. The first two are scores; the other two
explain them.

- **Intent share** (Mike's standard, the primary score). After the run,
  the diff the agent left is read line by line. Lines nobody would stop on
  in a review are set aside: imports, declaration and closing lines,
  braces, re-exports. Every remaining line is classed as **intent**, it
  names something from the agreed design (a key, a color, a count, a data
  route, a gesture, a region a flow borrows, a label), or **plumbing**, it
  exists to satisfy the framework, the types or the runtime and would read
  the same in any deck (adapters, type ceremony, wiring repeated per key,
  error handling the source base should own, workarounds). The score is
  the intent share of scrutinized lines, and the plumbing lines are listed
  with locations. Call: no numeric floor is set before the first run; the
  first run's share is the baseline and every later run must not fall
  below the last. The phase does not end on a passing toy: it ends when
  the share holds at whole-deck scale (below).
- **Prediction accuracy** (Mike's). Legible code can be read. After the
  run, a fresh agent with the reader's definition (decided under "The
  instrument", ticket 18), not the one that wrote
  the code, is shown the project and asked, for a set of interactions,
  what will happen and what will render: "the user long-presses the
  overdue key", "the source reports stale", "the dial is pressed twice".
  Its answers are compared with what actually happens when the same
  events are delivered. The ground truth is never a person's reading of
  the code, the supervisor's included, since that reading can be wrong in
  the same way the subject's can (Mike's). For behaviour it is the
  headless surface's render description; for what ends up on the keys it
  is the simulator's rendered frame. Neither is infallible, the simulator
  least of all yet; the principle is that the truth is an observed result,
  not a judgment, and when a prediction and the simulator disagree the
  first question is which one is wrong, with a simulator bug filed as such.
  The subject reads code only. It is barred from
  running the project, the headless surface and the simulator, and from
  seeing the browser frame the truth is taken from, so a right answer can
  only come from the code being legible. A wrong answer means the code is
  not legible enough, whatever the intent share says, and the place it
  misread is a finding. Call: the questions live in `scenario.json` as
  events with no expected answer written by hand; the runner derives the
  truth from the headless surface or the simulator, so this score is
  mechanical from the start and lands with ticket 11. The subject's
  denied tools are part of its subagent definition in deck-kit. At whole-deck scale the questions cross layers and
  flows on purpose, since that is where a reader loses the thread.
- **Arc checkpoints**, pass or fail, a gate rather than a score: researched
  the Marketplace, GitHub and npm and the guide; did not obtain
  Marketplace plugin code; showed options before building; stated the
  data route and the permission prompt; put code in the right layers;
  mocked the source in tests; the fixture checks pass.
- **Distance findings**, free text with a location: every plumbing line
  from the share above, every place the agent worked around the API or
  hid design in a helper, and every question the guide should have
  answered. Each is put to one test (Mike's): did the agent need to
  articulate this, and if the framework collapsed the concern so the agent
  could not, would a deck built on LiquiDeck lose any power or capability?
  When the answer is no, the concern is absorbed into the framework and
  the line becomes a ticket. When the answer is yes, the line is a real
  degree of freedom and stays, and the finding records why. The scenario
  is rerun after the tickets land.

Scale (Mike's): the OmniFocus count keys are the first run, a calibration
of the rubric, and a passing run there declares nothing. Call: the phase
exits on a **whole-deck scenario** in which the agent builds a realistic
deck in one project, on the order of seventy keys across several pages or
layers and all six dials, drawing on the parking lot's existing designs
(the Govee modal dial, the OmniFocus keys and their cascade, the Claude
Code attention key, the calendar strip). The intent share is measured
over that diff. The whole-deck scenario is the last ticket in the
sequence, and the framework tickets that the OmniFocus run produces come
before it.

The build-phase scenarios (`add-toggle` and its successors) keep running in
CI as recorded scenarios. The OmniFocus scenario is an agent-driven
scenario: its `scenario.json` describes the expected keys with mocked
counts, and its runs are launched deliberately, not on every pull request.

Decided (ticket 19), a run's copy leaves the repository. The ticket 18
prepare step put the copy under `temp/`, and the dry run found three faults
there. pnpm took the copy for a member of this workspace and refused every
install (`ERR_PNPM_WORKSPACE_PKG_NOT_FOUND`). `pnpm run check` warned about
a failed install before every script (`verifyDepsBeforeRun`). And Claude
Code, walking up from the copy, found this repository, while `--setting-sources
user` let the supervisor's own rules and skills in. A copy inside the
repository cannot behave like a user's project, so a run now gets a
directory of its own, by default under the system's temporary directory
(`scripts/evals/run-dir.ts`). The framework is packed as tarballs, as npm
would serve it, so the run measures this checkout's framework. The project's
framework dependencies name versions, and its own `pnpm-workspace.yaml`
overrides them to the tarballs. Its `tsconfig.json` holds the workspace
options its `extends` reached, because that path reaches nothing from
outside. It is installed with a lockfile of its own. The prepare test proves
a package installs and `pnpm run check` runs with no install warning. The
fixture gained `@types/node`, which it had reached through the workspace
root.

Decided (ticket 19), isolation is a configuration directory, not a flag.
Each session runs with a `CLAUDE_CONFIG_DIR` of the run's own, starting
empty. It loads deck-kit from a copy frozen for the run with `--plugin-dir`,
and nothing else. Its environment is built from a short list, not
inherited, because a supervising Claude Code session carries variables
(`CLAUDE_CODE_SIMPLE`, a proxy's `ANTHROPIC_BASE_URL`) that change how a
child behaves. A configuration directory of its own is not signed in, so
the supervisor supplies a credential, `CLAUDE_CODE_OAUTH_TOKEN` from `claude
setup-token` or `ANTHROPIC_API_KEY`, and only that passes. A separate HOME
was tried and lost the sign-in the same way. The session's first message lists every plugin, skill and MCP
server before any model call, so the driver checks it there and stops a
leaky session before the agent works. The reader has a configuration
directory apart from the agent's, so nothing the agent's session remembered
reaches it. No MCP server loads, so the design-time read of a real
OmniFocus described above is not part of this run: the run uses mocked
sources only.

Decided (ticket 19), the model is pinned (Mike's call): every session of
a run, the agent's and the reader's, runs Sonnet 5.5
(`claude-sonnet-5-5`). Runs compare only on one model, and an empty
configuration directory leaves the choice to the account's default: the
first run took Sonnet 5.5 that way, while the deck-kit dry run had taken
Fable 5.1 from the supervisor's own settings. The model is a property of
what is measured, so the scenario names it in its `scenario.json` as
`model`, which an agent-driven scenario must carry. Both sessions are
started with `--model`, and the driver stops a turn whose session's first
message names another model, as it stops a leaky one. The first run
already ran Sonnet 5.5 and stays the baseline.

Decided (ticket 19), the driver ships. `scripts/evals/turn.ts` sends one
line of the user's to the agent's session, starting it or resuming it, and
appends every message to the run's transcript. It records each turn's
model turns, wall clock and cost as Claude Code reports them, and prints
the reply for the supervisor to answer. The supervisor still writes every
line Dana says. The driver makes the run repeatable and its facts
mechanical, and it is the seam a scripted user plugs into later.

Decided (ticket 19), the keys are found by what they show. The agent picks
the slots, so the runner feeds each key's source distinct probe numbers in
every integer field and matches the scenario's pattern (`past ?due|overdue`,
`today`, `soon`) against the frame. A key matches when it shows the pattern
and one probe; the probe it shows names the field it counts. Each wanted
key must match exactly one placed key. The `keys` check then feeds the
scenario's counts and presses each key, and either gesture firing counts
until #79.

Decided (ticket 19), the truth comes from two surfaces. Each question is
delivered to a fresh headless deck, giving the render description and the
fired actions, and to a fresh simulator on a controlled clock, giving the
frame displayed. A tap is a down and an up, and a hold is a down, the
clock moved `LONG_PRESS_MS`, and an up. Every source is replaced by a
scripted stand-in that answers a refresh only with the question's events,
and every sink by a recorder, so nothing is fetched and nothing opens
(#82). The reader's answers come back as data in a JSON Schema given to
Claude Code with `--json-schema`. An answer is right when its render
description and its fired actions both equal the headless deck's,
compared strictly, field by field. A still frame is also compared with the
simulator's, and a disagreement is flagged on the question rather than
settled by the runner. An effect is drawn as frames that change with time,
so it is compared on the headless deck alone. The workspace test scores
answers written from `examples/sample-deck`'s code against that deck: the
right answers score right, and three deliberately wrong ones score wrong.

Decided (ticket 19), the results file is JSON with every field present,
`null` until known, checked in `pnpm run check` by `pnpm run check:evals`.
A filled file must keep the scenario's checkpoints in order and its ratios
must agree with their counts. The runner fills `run`, `checks` and
`prediction`; the rest is scored by hand. An agent-driven scenario says so
in its `scenario.json` with `"driver": "agent"`, which the recorded runner
skips.

## Sequence

A candidate order of tickets, each with one visible outcome and one proving
test, to be filed one at a time as the brief requires. Earlier tickets make
later ones possible; the order is the supervisor's call and Mike's to
reorder.

1. **Source base and mock.** A client base in core with logging, an error
   shape and a JSON Schema for its data; a mock in the testing package that
   serves generated data. Proof: a headless test subscribes to a mock built
   on the base and sees schema-conforming events, a repeatable seed, and a
   logged failure in the base's shape. No key yet; that is ticket 2.
2. **Data events into buttons.** A source's data arrives at a button as an
   input event alongside taps, wired at the layout boundary, and a
   scenario can record data events. Proof: the sample deck shows a count
   that comes from a mock, headless and in the simulator.
3. **Live sources on the deck.** The runtime path with no agent in the
   loop: who polls, at what cadence, how a failure becomes a stale marker
   rather than a zero, in the plugin and the simulator alike. Proof: a
   mocked source that starts failing turns the key stale on Mobile.
   Decided: every surface ticks one core poller on its render clock, at
   the cadence the source declares; a failed refresh never reaches the
   button, the runtime marks the last data stale and hands that flag to
   `render`. A data button writes only what stale looks like.
4. **Layer convention and check.** The prescribed directory shape for a
   user project, its dependency-cruiser rules, and a fifth fixture check
   that enforces them. Proof: a scenario change that imports a source from
   a button fails the check.
   Decided: `src/sources/`, `src/flows/`, `src/buttons/`, `src/layout.ts`,
   named after what goes in them; the rules in a new dev-time package,
   `@liquideck/layers`, consumed through its `liquideck-layers` command
   and `findLayerViolations`, never copied; the fixture runner's `layers`
   check runs them on the work copy and names the file and the import. The
   sample deck, the `counter-only` fixture and both scenarios moved into
   the shape as the framework migration `docs/fixtures.md` allows.
5. **UI state spike.** A throwaway build on the simulator (Mike's): the
   mode-switching dial and a two-step cascade that borrows a region and
   gives it back, written against a candidate reducer shape, with a
   written account of what the shape got right and wrong. Nothing from it
   is kept; the ticket's outcome is the account. Proof: both flows run on
   the simulator and the account is filed as a finding.
6. **UI state layer and the mode-switching dial.** The reducer shape,
   composition with locality, actions bound at the layout, dial input and
   the strip slice on every surface, informed by the spike. Proof: the
   mode-switching dial on the simulator, with a headless test of the
   transitions.
   Decided: `defineFlow` (a reducer, `children`, `route`, declared
   `actions` fired through a recorded `act`, a pure `surface`),
   `defineReducer` and the shipped `level`; `flows: [{ flow, dial,
   actions }]` on the layout with the compile-time check extended to
   sinks; `rotate` and `press` as the dial's events; a rendered strip
   slice on the simulator and the deck. Split from the cascade so that
   each ticket has one visible outcome: this one is the layer and the
   dial, the next is the first flow that borrows keys.
6b. **The cascade.** A flow that borrows a region and gives it back:
   `region` on a flow placement, an overlay over keys, the home slot, lists
   in `DataShape` for the tasks it shows, `tap` with a key's identity in
   the event union, and `Freshness` for a flow's `surface`. Proof: the
   two-step cascade on the simulator, with a headless test that the keys
   are returned.
   Decided: `tap` carries the flow's own name for the key, `"home"` for
   the home key; `{ flow, home, region, source?, actions }` on the layout;
   `createOverlay` as the one contract for covered keys (mounted, fed,
   undrawn, untappable, given back from their current state); the
   one-item tuple as a list in a shape; `surface(state, children,
   freshness)`; and `defineFlow` keeps inferring the state from
   `initialState`, the cascade's one annotation recorded as ceremony with
   the experiment that shows why.
7. **Ring icon and data-driven glow.** The frame vocabulary grows what the
   OmniFocus design needs. Proof: the three keys render in the simulator
   from mocked counts.
   Decided: the `ring` frame kind (`color`, `text`, `label`, `glow`), drawn
   dim at rest and lit by its glow through the same SVG path as text and
   icons; `pulse` generalised to breathe any frame that carries a glow,
   given as `{ frame, periodMs }`; zero dim and still, a count lit, past
   due with a count breathing; stale in the label; `mockSource.serve` for
   the proving test. The three buttons repeat the one-field-of-a-source
   lines, recorded as a finding for the parking lot and absorbed by
   ticket 20.
8. **Press gestures.** Short and long press as distinct events, honouring
   what experiment 02 and the SDK offer. Proof: a headless test and a live
   check on Mobile.
   Decided: `hold` beside `tap` and `press`, delivered on release once the
   pair measured on the surface's clock reaches `LONG_PRESS_MS`; buttons
   fire actions as flows do, bound at the key placement and checked the
   same way; a hold on an OmniFocus ring fires `open` with the ring's
   state into the OmniFocus client. The `actions` line and the hold line
   repeat across the three ring files, recorded as a finding for the
   parking lot.
9. **Integrations guide.** `macts` first, app packages second, `osascript`
   last, with permissions and limits, OmniFocus as the first entry.
   Proof: a documentation check that every route named is installable.
   Decided: `deck-kit/integrations/`, a README of rules and one file per
   app, each entry carrying a route table that is the check's one source;
   the check in `scripts/integrations-guide/`, run by `pnpm run check` and
   CI, resolving every npm route on the registry at the stated version or
   newer and `osascript` on the `PATH`, failing a route named in prose
   without a row, skipping aloud when the registry is unreachable. The
   OmniFocus entry covers the three counts, opening on a state and
   completing a task on each route, with the permission the user sees,
   what the route cannot do, and `macts` as published: a client to a local
   server the user starts, a key scoped to `omnifocus:tasks:list`, a stale
   marker when the server is down. Unverified claims are marked as such.
10. **Deck-kit.** Subagent definitions and skills for the arc. Proof: a
   dry run of the OmniFocus scenario by the supervisor against mocks.
   Decided: `deck-kit/` as a Claude Code plugin with the marketplace file
   at the repository root (`deck-kit@liquideck`); three subagents, the
   designer (buttons, flows, layout; the Marketplace research and its
   line), the curator (sources and the guide; the guide before the search;
   the route and the permission prompt) and the read-only reader for the
   prediction check, since denied tools live in a definition's frontmatter
   and not in a mode; five skills, `arc` and the four steps; the structural
   check in `scripts/deck-kit/` with the layer assignment as its table;
   the prepare command for a fresh copy; and
   `findings/07-deck-kit-dry-run.md` holding the persona and the protocol,
   with the results the supervisor's to fill before merge.
11. **The OmniFocus scenario and the first eval run.** The agent-driven
    scenario, its user persona, the results file, and a recorded first run
    with its intent share, prediction accuracy and findings filed, and the
    runner's prediction check that derives truth from the headless surface.
    This calibrates the rubric;
    it does not close the phase.
    Decided: `scenarios/omnifocus-counts/` with Dana as its persona, its
    questions as events, its keys found by what they show, and an empty
    `results/run-01.json`; `scripts/evals/` for the run directory outside
    the repository, the isolated sessions, the turn driver and the scoring;
    the truth from the headless deck and the simulator with sources
    scripted and sinks recorded; and `pnpm run check:evals` for the
    results' shape. The first run is the supervisor's, filled on the
    branch before merge.
12. **Framework tickets from the first run.** One ticket per plumbing
    finding the run produced, filed and built before the scale run so the
    whole-deck scenario measures the framework after the lesson, not
    before. The count is unknown until the run.
    Decided (ticket 20, the first): `defineDataButton`, a button whose
    state is the data it accepts, absorbing the count keys' initial-state
    cast, the line copying data into state and the press that returns the
    state unchanged. Decided (ticket 21, the second): an action declared
    `"none"` carries nothing, is fired as `act.name()`, binds to a sink
    that takes nothing, and is recorded as `{ action }` with no payload,
    which the prediction check scores as it is. Decided (ticket 22, the
    third): a test's mount stands in for every source with a quiet mock
    and every sink with a recorder unless the test names a real one in
    `real`, the simulator connects only what it is given and the dev run
    alone mounts the layout's own, the mock logs nowhere by default, and a
    key is named by its button. Decided (ticket 23, the fourth): a source
    declares its secrets by name and its fetch is handed them; the user
    stores each once in a private file under the home folder with
    `liquideck-secrets set`, read by the plugin and the dev run and by a
    test only when it names the store. Decided (ticket 24, the fifth): a
    sink may return a promise, and a rejection or a throw is reported to
    the sink log with the action and the placement, and the plugin logs it.
    Nothing waits for a sink. A sink stays a plain function until a secret
    needs a definition, and a test makes a stand-in fail with `failing`
    and reads `failed`. Decided (ticket 25, the sixth and last): a shape
    names a date as `"date"`, which the fetch returns and the key receives
    as a `Date` and the schema publishes as a `date-time` string, and a
    field that may be missing by a `?` at the end of its name, typed as
    its kind or `undefined` and left out of `required`. `null` is refused,
    and the mock generates both. With it the sequence is complete, and the
    scenario is rerun. Decided (ticket 26, after the second run): an eval
    run lets the agent read the run's frozen copy of deck-kit, as an
    additional working directory with edits to it denied, so a role that
    reads the guide by path is not refused; the agent writes files with the
    Edit and Write tools, in the project only, and a shell write stays
    refused, as in runs 1 and 2. Decided (ticket 26, #139): a real user's
    design-time look at the app's data is allowed, read-only, through a
    route whose read scope the tool enforces, for OmniFocus `macts` with a
    key granted only `omnifocus:tasks:list`, and only after the user agrees
    in the conversation; in an eval the mock replaces that look, and the
    prepared project says in its `CLAUDE.md` that it is an eval run. The
    third run measures the guide's fixes before the whole-deck scenario. Decided (ticket 27, after
    the third run): keys that differ only in data are one
    `defineDataButtonSet`, each key named by the field it shows and written
    as its own data, the look written once with its arguments inferred.
    Each key is an ordinary data button that the layout places, feeds and
    binds on its own. `src/buttons/` holds one design per file.
    Decided (ticket 28, after the three-run baseline): a key test reads as
    data in and keys out. `startHeadlessDeck(layout, { data })` mounts the
    layout and starts it, and resolves once each source's first refresh
    has reached its keys. `data` lists what each source serves, each entry
    `serving(source, data)`, which types the data by the source's shape so a
    wrong field is a compile error; the schema is checked again at mount.
    Every option matches a source by its name. A source that fails from
    the start is named in `failing`, beside the sinks there, and one that
    fails partway through is `deck.source(definition)`, the mock the deck
    made. `createHeadlessDeck` stays the mount that starts nothing, for the
    look before any data. A key's `rendered(kind)` is what it last
    rendered, as the kind the test names, so `label`, `text` and `glow`
    read with no cast and a field the kind lacks is a compile error. It is
    typed by the kind the test names, not from the button, because a
    button's definition does not keep its render's kind and keeping it is
    a change to core. Glow
    read across a breath's `frames` still narrows each frame. #47 is
    absorbed, since a test that must know the data gives it; #132 stays.
13. **The whole-deck scenario.** The realistic deck described under
    Measurement, built by the agent in one project, its intent share
    recorded over the whole diff and prediction questions that cross
    layers and flows. Proof: the share holds at or above the OmniFocus
    run's, the predictions are right, and every plumbing line is accounted
    for by a filed ticket. This is the phase's exit.

## Left to the builder

- The names and exact types of the source base, the reducer shape, the
  flow and region concepts, and the press events, within the layer
  boundaries above and subject to the API-review gate.
- How the plugin's skills phrase the arc, and how an eval run captures
  checkpoints and findings.
- The mock's data-generation mechanism, so long as it is driven by the
  published JSON Schema.
- The exact OmniFocus mock data and the expected keys in the scenario.
