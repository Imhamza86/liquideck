---
"@liquideck/core": patch
---

Kept sources, polled sources, and feeds now accept data for a nested list
field named `oneOf`, including when the list item is declared in another
JavaScript realm. Whole-deck eval mapping and count-key grading use the same
distinction between nested lists and the closed string choices declared with
`oneOf(...)`.
