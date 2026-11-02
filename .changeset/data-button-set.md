---
"@liquideck/core": minor
---

Keys that differ only in data, written as that data and one look.

`@liquideck/core`: `defineDataButtonSet({ kind, buttons, actions?, onPress?, render })` authors a set of data buttons that share one look. Each entry in `buttons` is named by the field it shows and holds what is that key's own, such as a colour and a label. It becomes an ordinary data button that accepts only that field, so the layout places, feeds and binds each key on its own, and a field the source does not serve is a compile error at the layout line. `kind` is that field's kind. `render(value, freshness, entry)` is handed the key's value, or `undefined` before the first data, beside its freshness and its entry. `onPress(press, act, entry)` gets the entry too. A field whose name ends in `?` names its button without the `?`, as the data names the field, and a name that is empty, only `?`, or given both with and without it is a `RangeError`. The value's type, the entries' types and the action names are inferred, so nothing needs an annotation or a cast. `DataButtonSetDefinition` is the definition's type.

`FieldKind` names what one field of a shape holds, and `FieldValue<Kind>` names the TypeScript type of that field's value. `DataShape` and `DataOf` are now written with them, and the types they describe are unchanged. `defineDataButton` is unchanged.
