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
A key a container lays keeps its reading too, while the container shows the
same item, even when content that is a function of the view builds the key
anew. A release with no down, or where another key now sits, still reads at
the release. The view a press is handed is the view at the press.

When a control's `read` throws as it goes down, the press is refused there,
once, and its release does nothing. A surface logs one line for the press,
"A key going down was refused" or "A dial going down was refused", where a
key with only a `tap` used to log its refusal as it came up.
