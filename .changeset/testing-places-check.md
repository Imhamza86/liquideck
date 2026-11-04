---
"@liquideck/testing": minor
---

A user project can check that it keeps to the model's places. `checkPlaces`
reads a project's `src/` and reports each module that sits in no place, each
source that imports what the designer writes, each maker of `@liquideck/core`
imported outside the place that holds what it makes (an action outside
`src/sources/`, a key outside `src/keys/`, UI state outside `src/state/` and
`src/keys/`, the roles, the style and the deck outside their own files), and
each process spawn, HTTP call or `fetch` outside `src/sources/`. Each
violation names its file and line, the rule, and where the thing belongs.
The new `liquideck-testing places` command runs that check in the current
directory and exits 1 on any violation, so a project's `check:places` script
is the command alone. `PLACES` lists the places and what each holds.

The check parses with the project's own TypeScript, now a peer dependency.
