---
"@liquideck/core": minor
---

`openUrl(url)` and `openApp(bundleId)` are ready-made actions that open a URL
in the app that handles its scheme, or an app by its bundle id, on macOS. A
press returns them like any other action: the test deck records them in
`fired` with the URL or bundle id as the payload and opens nothing, and a
failed open reaches the deck's log as `openUrl failed: …`. A run hands the
value to `/usr/bin/open` as one argument with no shell. Before it does,
`openUrl` refuses a value that is not an absolute URL and refuses every
`file:` URL, and `openApp` refuses a malformed bundle id.
