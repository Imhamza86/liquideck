---
"@liquideck/plugin": minor
---

The plugin keeps each kept source in
`~/.local/state/liquideck/<profile name>/<name>.json`, so its data survives
a plugin restart, a push, a reinstall and a clean build. The folder is keyed
by the profile name, so a renamed profile starts from `initial`. During a
push, kept data passes from the old build to the new one when the new one is
accepted: the old build's later writes are refused and logged, and the new
build loads the last value the old one kept, so a push shows loading
briefly. Two kept sources whose names differ only by case are refused, since
a Mac's disk would give them one file.

Reinstall the plugin once after updating (`pack`, then open the
`.streamDeckPlugin`): its shell now hands kept data over during a push, so a
push to an installed plugin from before this release is refused with "This
build uses another protocol; the deck needs a reinstall".
