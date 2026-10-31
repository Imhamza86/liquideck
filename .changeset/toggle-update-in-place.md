---
"@liquideck/plugin": patch
---

Each `liquideck-plugin pack` stamps the plugin manifest with a build number
taken from the pack time, so opening a rebuilt `.streamDeckPlugin` makes the
Stream Deck app offer to update the installed plugin instead of refusing it
as already installed. `pack` takes an optional `build` for a fixed number.
