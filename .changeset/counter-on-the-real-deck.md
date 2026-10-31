---
"@liquideck/core": minor
"@liquideck/plugin": minor
---

Put a layout on the real Stream Deck.

`@liquideck/core` gains `renderKeyImage`, which turns a render description
into the square base64 SVG `data:` URL a key shows. `DeviceFacts` gains
`profileModel`, the model string the Stream Deck app writes into profile
files (`20GBX9901` for the Stream Deck + XL), and the lookup gains Stream
Deck Mobile (`STREAM_DECK_MOBILE`, type 3, a 5 by 3 key grid) and
`isDeviceType` for telling a known device type from one the app reports but
core has no facts for.

`@liquideck/plugin` becomes the Stream Deck plugin. Its runtime loads the
user project's layout, draws each placed button on its key and turns every
key press into a tap, over the Elgato SDK. The new `liquideck-plugin pack`
command bundles a layout module into an installable `.streamDeckPlugin` and
writes the `.streamDeckProfile` that places the layout's keys, on the
layout's device or on another known device named with `--device`.
The package exports nothing; it is a command and a plugin, not a library.
