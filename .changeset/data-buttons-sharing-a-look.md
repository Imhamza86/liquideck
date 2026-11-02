---
"@liquideck/core": minor
---

Keys that differ only in data, written as that data and one look.

`@liquideck/core`: `defineDataButtons({ accepts, buttons, actions?, onPress?, render })` authors several data buttons that share one look. Each entry in `buttons` is named by the field it shows and holds what is that key's own, such as a colour and a label. It becomes an ordinary data button that accepts only that field, so the layout places, feeds and binds each key on its own, and a field the source does not serve is a compile error at the layout line. `accepts` is the kind of that field. `render(value, freshness, button)` is handed the key's value, or `undefined` before the first data, beside its freshness and its own entry. `onPress(press, act, button)` gets the entry too. The value's type, the entries' types and the action names are inferred, so nothing needs an annotation or a cast. `DataButtonsDefinition` is the definition's type. `defineDataButton` is unchanged.
