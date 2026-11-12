---
"@liquideck/core": minor
---

`Words` takes `lines`, 1 to 3 and 3 when left out: the most lines its text may
take. Text that needs more is cut to exactly `lines` lines, the last ending in
`…`; text that fits is drawn as written. Any other value throws a `RangeError`.
