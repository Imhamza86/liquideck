---
"@liquideck/plugin": patch
---

A deck that crashes while another is taking over is now logged, reported and retired even when its successor is refused, and a first deck that fails to load waits for a push instead of being loaded again on the next slot change.
