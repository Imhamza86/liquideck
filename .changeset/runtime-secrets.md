---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/secrets": minor
"@liquideck/simulator": minor
"@liquideck/plugin": minor
---

A source declares the secrets its fetch needs, and is handed their values at run time.

`@liquideck/core`: `defineSource` takes `secrets: ["mactsApiKey"]`, and `fetch` receives `{ secrets }` typed by those names (`secrets.mactsApiKey`). A secret's name is letters and digits, starting with a letter. `createSource` and `bindSources` take a `secrets` option, a `SecretStore`, read on every refresh. A secret that is not stored fails the refresh like any other failure, naming the secret and how to store it, and the fetch does not run. A secret's value is scrubbed from every failure message and logged cause. `SourceDefinition` gains `secrets`, and its `fetch` takes the `FetchContext`.

`@liquideck/secrets` (new): `userSecrets`, the user's store, with one file per secret under `~/.config/liquideck/secrets/`, outside every project and readable by the user only. The `liquideck-secrets set <name>` command stores the value piped into it: `pbpaste | pnpm exec liquideck-secrets set mactsApiKey`.

`@liquideck/testing`: a test's real sources read the values in the new `secrets` option, or the value `stand-in <name>` for any it does not supply. A test reads a store, such as `userSecrets`, only by naming it in `real`. A supplied secret no source declares, or two stores in `real`, is a `RangeError`.

`@liquideck/simulator`: the dev run's sources read the user's store through the dev server, which listens on loopback only and answers only the page's own requests.

`@liquideck/plugin`: the deck's sources read the user's store.
