---
"@liquideck/plugin": minor
---

The plugin keeps each kept source in
`~/.local/state/liquideck/<profile name>/<name>.json`, so its data survives
a plugin restart, a push, a reinstall and a clean build. The folder is keyed
by the profile name, so a renamed profile starts from `initial`. During a
push, kept data passes from the old build to the new one when the new one is
accepted: the old build's later writes are refused and logged, and the new
build loads the last value the old one kept. The installed plugin must be
reinstalled once, since its shell now hands kept data over during a push.
