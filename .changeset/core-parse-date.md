---
"@liquideck/core": minor
---

Add `parseDate(value)` for a client's date string at the fetch boundary.
It returns a valid `Date`, returns `undefined` for non-string values, and
throws `RangeError` for unreadable strings so counting and filtering fail
the refresh rather than silently losing an item. Parsing follows
JavaScript's `Date` rules: date-only strings mean midnight UTC and
date-times without an offset mean local time. Shapes still require `Date`
values.
