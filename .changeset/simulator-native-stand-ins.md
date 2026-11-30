---
"@liquideck/simulator": patch
---

Preview decks copied from the deck-kit examples. Where the browser has nothing to load for a native module the examples use, the simulator supplies a stand-in, and sources or actions that need the Mac report their usual failures. Vite keeps resolving every other native module, installed browser packages and browser mappings. Deck startup failures appear in the preview.

One limit: a project that checks whether one of those native features exists and uses its own fallback may now find a stand-in that fails when called, or fail to load in the preview.
