---
"@liquideck/core": minor
---

Add `whenWorked` to the `Do` an action call makes, which is now an `ActionDo`. `leaveMeeting({ app }).whenWorked(meeting.end(id))` ends the mode once leaving has worked, and never when the run fails, is superseded in an exclusive group or never starts. A press can now wait on an action's run without the action carrying the press's message in its payload. The follow-on holds what a press holds and is performed after what the run resolves to, checked with it as one set. A press written as a value has its follow-on checked at mount like the rest of the press.
