---
"@liquideck/core": minor
"@liquideck/testing": minor
---

The source base and its mock, the first layer of a user project.

`@liquideck/core` gains `defineSource`: a per-app client is a name, the
shape of its data (`{ overdue: "integer", dueToday: "integer" }`) and a
`fetch`. The base compiles the shape into a published JSON Schema
(`SourceDefinition.schema`, checked by `schemaViolations`), types the fetch
from it (`DataOf`), and `createSource` mounts the definition as a live
`Source` that turns every `refresh` into exactly one `SourceEvent`: a
`DataEvent` when the fetch delivered data inside the schema, a `FailureEvent`
when it threw or stepped outside it, never an exception reaching a
subscriber. Each outcome is logged in one shape (`SourceLogEntry`), to the
console unless a `SourceLog` is given.

`@liquideck/testing` gains `mockSource`, which stands in for any client on
the base: a `Source` serving data generated from the client's published
schema, deterministically from a seed, that can be told to `fail`.
