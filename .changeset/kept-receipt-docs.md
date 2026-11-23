---
"@liquideck/core": patch
"@liquideck/stream-deck-app": patch
---

Document the kept-data hand-over for hosts. `KeptReceipt` now states the
host's contract: when a retiring deck's receipt may be taken, how it is
delivered to the next deck, when to deliver `"unknown"` instead, and that it
is never persisted, with an example of the release step.
`RetirementReport.receipt`, `MountedDeck.retirement` and
`HostedDeck.retirement` now say first what the value is. The one-second
retirement deadline is stated once, on `MountedDeck.retirement`, and the other
comments link to it. No names or signatures change.
