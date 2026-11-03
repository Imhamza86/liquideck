---
"@liquideck/core": patch
---

A live world no longer logs a polled source's failure on every fetch. The deck
logs a failing source once per reason and once on recovery; the live world's
own per-fetch line, which duplicated it, is gone, so one outage is one line
instead of one every poll. `LiveWorldOptions.log` now receives nothing from
fetches, and its docs say so.
