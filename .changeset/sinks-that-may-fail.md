---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/simulator": minor
"@liquideck/plugin": minor
---

A sink may fail, and the framework reports it.

`@liquideck/core`: a sink may return a promise. `ActionSink` returns `unknown`, and the layout checks sinks against the new `SinksOf<Actions>`, so a sink that returns a promise, nothing or any other value binds. `Act` stays what a reducer fires through and returns nothing. `bindActions` takes a `SinkOptions` with a `log`. Every sink it binds reports a rejection or a throw once to that log, as a `SinkFailure` naming the action, the placement that fired it, the message and the cause, and never throws into the event. The default log is the console. Nothing waits for a sink: the next action of the same event and the next event run at once.

`@liquideck/testing`: `failing: [openOmniFocus]` makes that sink's stand-in record the call and then reject. `HeadlessSurface.failed` and `HeadlessFlow.failed` hold the failures the deck reported, as `FailedAction`s, and a headless `advance` waits for every sink in flight. `createStandIns` gains `sinkLog`, `failed(at)` and `settled()`.

`@liquideck/simulator`: `SimulatorOptions.sinkLog`, which spreading the stand-ins in wires.

`@liquideck/plugin`: a failed sink is written to the plugin's log at error level, naming the action and the key or dial.
