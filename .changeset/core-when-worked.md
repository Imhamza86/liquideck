---
"@liquideck/core": minor
---

Add `whenWorked` to the `Do` an action call makes, which is now an `ActionDo`. `leaveMeeting({ app }).whenWorked(meeting.end(id))` ends the mode once leaving has worked, and never when the run fails, is superseded in an exclusive group or never starts. A press can now wait on an action's run without the action carrying the press's message in its payload. The follow-on holds what a press holds and waits for the run however long it takes. Its pages and action names are checked with the press, whether the press is a value or a function: a bad follow-on refuses the whole press before any run starts. Once the run has worked, the follow-on is admitted after what the run resolves to and apart from it, so a refused follow-on is logged as `the follow-on of <action>: <why>` and never drops the run's own results.
