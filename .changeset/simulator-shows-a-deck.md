---
"@liquideck/simulator": minor
---

The simulator shows a deck. `mountDeckViewer` draws a deck into a page and runs it there through the same surface contract the plugin drives on the device: keys, strip slices, knobs and page buttons wired to the running deck, each control showing the very image the plugin would send, drawn on the frame tick only while something moves. The `liquideck-simulator` command now takes a deck module, mounted in the live world with the deck's sources reading the user's secrets through the dev server. The retired model's dev run, `mountViewer` and the page's `liquideck:layout` alias are gone.
