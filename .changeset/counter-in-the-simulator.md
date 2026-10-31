---
"@liquideck/core": minor
"@liquideck/simulator": minor
---

Add the simulator and the device facts a surface lays itself out from.

`@liquideck/core` gains `KeySlot`, the position of a key a surface can host a
button at, and `deviceFacts`, a lookup keyed on the device type the Stream
Deck app reports. The first entry is the Stream Deck + XL
(`STREAM_DECK_PLUS_XL`): a 9 by 4 key grid of 144 px key images, six dials and
a touch strip of six 200 by 100 slices.

`@liquideck/simulator` is new: `createSimulator` builds a Stream Deck in
memory that hosts buttons at slots, turns clicks into taps and delivers
descriptions to keys through a model of the Stream Deck app's image FIFO
(about 1.35 ms per key image, in order, never dropped); `mountViewer` draws
it in a browser and wires the mouse to it.
