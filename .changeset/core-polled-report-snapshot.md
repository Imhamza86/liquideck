---
"@liquideck/core": patch
---

The deck now keeps a validated snapshot of each polled report. A producer can
reuse its result objects, including nested records, lists and dates, without
changing data the deck already accepted.
