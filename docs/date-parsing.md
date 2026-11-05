# Dates from a client

A fetch may need a date before it returns data: to count tasks, compare due
moments or sort a list. `parseDate(value)` from `@liquideck/core` owns the
conversion of a client's string at that boundary. It returns a `Date`
that names a moment, or `undefined` for any non-string value, including
`null`, `undefined`, numbers and `Date` objects. It parses strings; it
does not coerce other values or validate dates already in the data.

A string that JavaScript's `Date` cannot parse, including an empty string,
throws `RangeError`. A fetch calls it before filtering or counting, so an
unreadable date fails the refresh instead of silently removing a task. The
deck keeps the last data and marks it stale, as for any failed fetch.

Parsing follows JavaScript's `Date` rules, not a separate ISO grammar.
An ISO date-time with `Z` or an offset names an instant independent of the
process's time zone. A date-only string (`2026-11-04`) means midnight UTC;
a date-time without an offset (`2026-11-04T10:00:00`) means local time in
the process's zone. Parsing never reinterprets a date-only string as local
midnight. A client should send an offset when the value is an instant.

The result can be compared directly or passed to `within(due, days(now))`.
`days` uses the local calendar, so an instant at midnight UTC can fall on
the previous local day. Tests that assert local calendar membership fix
the process's `TZ` as well as the clock.

The shape still validates what the fetch returns: a `"date"` field holds
a valid `Date`, and a `"due?": "date"` field may hold `undefined`.
Neither the shape nor `within` parses a string. Parsing belongs before
business logic, while shape validation checks its result.
