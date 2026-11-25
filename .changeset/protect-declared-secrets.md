---
"@liquideck/core": minor
"@liquideck/stream-deck-app": minor
"@liquideck/simulator": minor
---

Core: `World` now carries the secret store it reads, and `liveWorld` requires
that store. Hosts without secrets can use `noSecrets` from core. This breaks
the previous world and mount APIs.

Stream Deck host: `HostOptions.secrets` is removed; the host uses the store
on its world. This breaks the previous host API.

Simulator: deck logs remove declared secret values obtained from the store.
This release uses the new world contract and breaks the previous API.
