---
"@liquideck/secrets": patch
---

The secret store now finds its folder from the `HOME` of the environment it runs in, so a deck worker started with its own `HOME` reads and stores secrets there and never reaches the real home folder. A missing, empty or relative `HOME` is refused with an error instead of resolving a folder.
