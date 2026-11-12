---
"@liquideck/core": minor
---

A release decides from what the control showed when it went down. A key's
`tap`, `hold` and `up`, and a dial's `press` and `hold`, are now given what
`read` returned at the down, not a fresh read at the release. A key whose
`down` changes its own data can tell at release what the user pressed: a
push-to-talk mic goes live on `down`, and its `tap` mutes only a mic that was
already live. Data that changes between the down and the release for any
other reason, such as a fetch that lands, does not reach the release either.
A release with no down, or where another key now sits, still reads at the
release. The view a press is handed is the view at the press.
