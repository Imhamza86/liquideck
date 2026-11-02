---
"@liquideck/core": minor
---

A button whose state is the data it accepts.

`@liquideck/core`: `defineDataButton({ accepts, actions?, onPress?, render })` authors a key that shows its source's data and keeps nothing else. There is no `initialState` and no `onInput`: `render(data, freshness)` is handed the data the source last delivered, typed by `accepts`, or `undefined` before the first, and a failure keeps the last data and marks it stale as for any button. `onPress(press, act)` fires actions on a tap or a hold, told apart by `press.type`, and returns nothing, because a press changes nothing the key shows. The result is an ordinary `ButtonDefinition` whose state is the last data, so the layout and every surface take it unchanged. `DataButtonDefinition` is the definition's type. `defineButton` is unchanged and stays the way to write a key that keeps state of its own.
