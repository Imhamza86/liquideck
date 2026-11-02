---
"@liquideck/core": minor
---

Buttons that differ only in the field they show and what each carries, written as one look and an entry per button.

`@liquideck/core`: `defineDataButtonSet({ kind, buttons, actions?, onPress?, render })` authors a set of data buttons that share one look. Each entry in `buttons` is named by the field its button shows and holds what is that button's own, such as a colour and a label. Each button is an ordinary data button that accepts only its field, so the layout places it on a key, feeds it and binds its sinks on its own, and a field the source does not serve is a compile error at the layout line. `kind` is that field's kind. `render(value, freshness, entry)` is handed the button's value, or `undefined` before the first data, beside its freshness and its entry. `onPress(press, act, entry)` gets the entry too. An entry written with `?` names its button without the `?`, as the data names the field, and a name that is empty, only `?`, or given both with and without it is a `RangeError`. The value's type, the entries' types and the action names are inferred, so nothing needs an annotation or a cast. `DataButtonSetDefinition` is the definition's type.

`FieldKind` names what one field of a shape holds, and `FieldValue<Kind>` names the TypeScript type of that field's value. `DataShape` and `DataOf` are now written with them, and the types they describe are unchanged. `defineDataButton` is unchanged.
