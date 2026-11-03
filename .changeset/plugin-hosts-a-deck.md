---
"@liquideck/plugin": minor
---

The plugin hosts a deck through the runtime's surface contract.

The installed plugin loads the deck bundled beside it and drives the
running deck as every surface does: the device's key and dial downs and
ups, turns and strip touches reach the deck as they happen, the deck
measures each press on its clock, a slot appearing on another page flips
the deck to it, and a device connecting is a replug. Frames go out when
something changed and on the frame tick while a tree moves; each frame
holds only the controls whose image changed. `liquideck-plugin pack
<deck-module>` bundles the runtime and the deck together, sharing one copy
of core, and writes a profile with one page per page of the deck, the
plugin's action at every key (and every dial when the deck draws on the
strip), each carrying its page's name in its settings. The `--device` flag
is gone: a deck names its device. The adapter of the retired model and its
tests are deleted; its pack and profile generator remain only for the
layouts still written against that model.
