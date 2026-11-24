---
"@liquideck/core": minor
---

Let due work change another source listed in `dueSources`. A due action's
expected change or body write of such a source is now admitted, and that
source's obligation compares its moment once the changing operation's runs and
writes settle, not a follow-on still waiting to be admitted: a final removal or move cancels it, a temporary change restored
before settlement does not. A due write of a listed due source that another
due piece is still changing is refused at once and cancels the writer's
remaining work, logged as
`its write of <name> was refused: what <other> had due at <at> is changing <name>`
and `the remaining work was cancelled after <action>'s cross-piece conflict`.
Declaring that change as the action's expected change makes the set wait for
the other piece instead; if the declaring set is admitted first, the other
piece's later write is refused.
Due writes of ordinary kept data are unchanged: two pieces' requests never
hold, refuse or overtake one another, and requests released together apply by
scheduled moment, then `dueSources` order, then call order.

When a piece's actions settle, a next moment that elapsed while they were
open is now admitted at once, late, instead of being skipped for the mount. A moment that
was already due when the piece began is still skipped, now with
`it was already due when the work before it began`, and a moment that elapses
behind a piece admitted late is skipped with
`it elapsed while the work before it was catching up`, so a body that always
outlasts its period runs twice and then stops for the mount. The outcome no
longer depends on whether another operation touched the source while the piece
was open, on how long the piece's own saves take, or on how soon a cancelled
piece's aborted actions report back: the next moment is judged against the
clock when the piece's actions settled, even when a save in flight or another
operation's change of the source delays that judgement.
A piece cancelled by a cross-piece refusal of a write made outside any other
work is judged before the refused write call returns. A refused write made
during a due check, an input, a clock move or a run's settlement, such as one
an action makes before its perform call returns, is judged when that work ends, in the same
turn. Either way, moving the clock straight afterwards changes nothing. A
take-back of the piece's own change,
after a failure or a supersession, counts as the piece's own progress. A
cancelled piece whose actions were all aborted no longer delays other work on
its sources while those aborted actions report back.
