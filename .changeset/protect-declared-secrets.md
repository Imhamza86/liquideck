---
"@liquideck/core": minor
"@liquideck/stream-deck-app": minor
"@liquideck/simulator": minor
---

Every deck mount now requires the secret store used by its world. The runtime
uses it to remove declared values from log lines even before a source or
action reads them, when the store can supply those values. Hosts without
secrets can use `noSecrets`. The Stream Deck host and simulator viewer also
require the store when hosting a deck.
