---
"@liquideck/core": patch
---

A replug fetches a polled source again at once, and the fetch it replaces no
longer counts: its answer is dropped, so it cannot schedule the next fetch
while the replacement is still out. `nextFetch` answers `undefined` for as long
as any fetch of the source is open, as its documentation says.
