---
"@liquideck/core": minor
"@liquideck/testing": minor
---

A source stale because a secret it declares is not stored now says so on its
reading: `Reading.missingSecret` holds the secret's name and the store's
`howToStore` sentence, never a value, so a key can show which secret to store.
A world reports the cause by rejecting with the new `MissingSecretError`, and
`Source.secrets` lists the names a source declares. The test deck takes
`missingSecrets` to start a deck with secrets missing, and keeps every line
the deck logged in `logged`.

Runtime log lines remove secret values read during the current mount, both as
raw text and JSON-escaped text. Declared values not yet read and other
encodings are not covered.
The same protection applies when a world passes its request contexts intact
or shallow-copies them to a live world. Worlds that rebuild request
contexts are not yet covered; #463 tracks that case.
