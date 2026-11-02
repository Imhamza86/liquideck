---
"@liquideck/core": minor
"@liquideck/testing": minor
---

Actions that carry nothing.

`@liquideck/core`: an action can be declared `"none"` in place of a payload kind (`actions: { openForecast: "none" }`). `act` offers it as a call with no argument (`act.openForecast()`), passing one is a type error, and the layout binds it to a sink that takes nothing; a sink that needs an argument is a type error on the layout line. At mount the sink is called with no argument. `"none"` is a word of `ActionShape` alone: a source's shape and a button's `accepts` cannot name it.

`@liquideck/testing`: `FiredAction.payload` is now optional. A headless surface records an action that carries nothing as `{ action: "openForecast" }`, with no `payload` field, so a test asserts that it fired without writing a value nobody sent.
