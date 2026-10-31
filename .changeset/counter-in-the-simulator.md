---
"@liquideck/core": minor
"@liquideck/simulator": minor
---

Add the simulator, and the layout and device facts a surface runs from.

`@liquideck/core` gains `defineLayout`: a user project's deck as plain data,
the device type and which button definition sits at which `KeySlot`. It also
gains `deviceFacts`, a lookup keyed on the device type the Stream Deck app
reports; the first entry is the Stream Deck + XL (`STREAM_DECK_PLUS_XL`): a 9
by 4 key grid of 144 px key images, six dials and a touch strip of six 200 by
100 slices.

`@liquideck/simulator` is new: `createSimulator` builds a Stream Deck in
memory from a layout, turns clicks into taps and delivers descriptions to keys
through a model of the Stream Deck app's image FIFO (about 1.35 ms per key
image, in order, never dropped); `mountViewer` draws it in a browser and wires
the mouse to it; the `liquideck-simulator` command serves the package's own
page for a project's layout module and opens the browser.
