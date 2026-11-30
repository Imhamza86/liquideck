---
"@liquideck/stream-deck-app": patch
"@liquideck/plugin": patch
---

Retry rejected key and touch strip images so a still deck recovers without another press or state change, including images released after plugin activation. Retries share the image budget, respect the animation cadence, and stop when superseded or when their slot or deck goes away.
