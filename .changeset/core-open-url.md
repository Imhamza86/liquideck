---
"@liquideck/core": minor
---

`openUrl(url)` is a ready-made action that opens a URL on macOS, in the app
that handles its scheme. `openUrl(url)` returns a `Do`, which a press returns
like any other: the test deck records it in `fired` with the URL as the
payload and opens nothing, and a failed open reaches the deck's log as
`openUrl failed: …`. A run hands the URL to `/usr/bin/open` as one argument
with no shell. Before it does, it refuses a value that is not an absolute URL
and refuses every `file:` URL. In the simulator nothing opens: the run fails
and is logged.
