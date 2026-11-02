---
"@liquideck/core": minor
"@liquideck/testing": minor
---

A source can hand a key a date, or say a value is missing.

`@liquideck/core`: a data shape names a date as `"date"`. The fetch returns a `Date`, the key receives that same `Date`, and the published schema is the new `DateSchema`, `{ type: "string", format: "date-time" }`. A field whose name ends in `?` may be missing, for any kind: `{ title: "string", "due?": "date" }` is typed `{ readonly title: string; readonly due: Date | undefined }`, and the published schema leaves `due` out of `required`. `ObjectSchema.required` therefore no longer lists every property. `schemaViolations` refuses an invalid `Date`, a string or `null` for a date, `null` for any field that may be missing, and a missing field the shape did not mark, and names the field. A `Date` in a violation reads `Date(2026-11-02T17:00:00.000Z)` or `Date(invalid)`. `defineSource` throws a `RangeError` for a field named only `?`, or a name given both with and without `?`.

`@liquideck/testing`: the mock generates a date as a `Date` within 30 days of a fixed moment, and leaves a field that may be missing out on about one draw in four. A shape with neither draws exactly as before, so a seed keeps its data.
