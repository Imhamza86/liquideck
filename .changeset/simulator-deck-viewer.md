---
"@liquideck/simulator": minor
---

Replace createSimulator with mountDeckViewer and its viewer types. The browser
and CLI now drive JSX decks through the same surface contract as the plugin,
including pages, holds, dials and the deck clock. Remove the old simulator FIFO.
