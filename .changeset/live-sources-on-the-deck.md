---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/simulator": minor
"@liquideck/plugin": patch
---

The deck polls its sources and marks a key stale when its source fails.

`@liquideck/core`: a source declares how often its data is worth fetching
(`cadenceMs` on the client, `DEFAULT_CADENCE_MS` of 30 s otherwise), and
`createSourcePoller` refreshes a set of sources at their cadences when a
surface ticks it on its own clock, skipping a refresh still in flight and
reporting a rejected one. A button's `render` receives `Freshness` beside
its state: the runtime keeps the last data a key was fed and marks it stale
after a failed refresh until the next data arrives, so a failure never
reaches `onInput`. `InputEvent` is therefore a tap or a data event; `KeyInput`
names everything a mounted key can be handed, taps and either source event.

`@liquideck/testing`: `HeadlessSurface.advance` and `HeadlessDeck.advance`
move the clock, tick the deck's poller and resolve once the refreshes that
started have delivered, so a test proves a key shows what its source serves
with nobody calling `refresh`. `mockSource` carries the cadence.

`@liquideck/simulator`: `tick` polls the mounted sources on the simulator's
clock and counts the next refresh in the wait it returns; `settled` waits
for refreshes in flight; subscribers are told when a source delivers between
ticks so the viewer paints without waiting out a timer.

`@liquideck/plugin`: a mounted layout polls its sources on the Stream Deck
host's clock, logs failures through the SDK logger, and draws each key's
freshness as its button renders it.
