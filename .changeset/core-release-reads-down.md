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
In a container's area, a release while the container is still in the same
showing (it has not closed, nor turned to another item) finishes the press of
the key pressed, on that key's own reading, even when content that is a
function of the view has since built the key anew or laid another key there.
A press there on a key with no presses, or on a cell the showing leaves
empty, has nothing to finish, so its release does nothing, though the
content has laid a key with a `tap` there since.
A release with no down, or where another key or another showing of a
container now sits, is the press of the key there now, read at the release.
The view a press is handed is the view at the press.

When a control's `read` throws as it goes down, the press is refused there,
once, and the release of that control does nothing, a key's `up` included. A
surface logs one line for the press, "A key going down was refused" or "A
dial going down was refused", where a key with only a `tap` used to log its
refusal as it came up.
