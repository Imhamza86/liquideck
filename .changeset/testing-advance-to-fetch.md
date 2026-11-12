---
"@liquideck/core": minor
"@liquideck/testing": minor
---

A test reaches a source's next fetch without knowing its cadence:
`advanceToFetch(source)` on the test deck moves the deck clock to the moment
the deck next fetches that polled source, whether the source names its own
`cadenceMs` or uses the default, and resolves once the fetch's answer reached
the deck. What falls due on the way happens, as with `advance`, but nothing
else is fetched out of turn and no control is drawn again, so a test that
serves a new value and moves to the fetch shows that the scheduled fetch
delivered it. Use it instead of advancing by a cadence the test retyped or
imported, and instead of `replug()`, which fetches every source at once and so
passes whether or not the deck fetches on its schedule.

The mounted deck gains `nextFetch(source)`, the moment the deck next fetches a
polled source, beside `nextDue()`.
