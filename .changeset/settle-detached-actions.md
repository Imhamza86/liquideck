---
"@liquideck/plugin": patch
"@liquideck/stream-deck-app": minor
---

Let a committed replacement's detached predecessor finish its open action executions for up to one second before stopping its deck and terminating its worker. Idle predecessors stop immediately, and the replacement remains usable during settling. Shutdown and worker failure cancel the grace while preserving owned, bounded cleanup.

Relay core's read-only scalar `openRuns` through `HostedDeck`, and query fresh, correlated counts over the worker port so queued input, serial actions and stale reports cannot cause early retirement. Completed expectations, source operations and leaked timers do not prolong settling.

Advance the fixed-shell protocol to 3. Shells using the previous index-based protocol also need a reinstall to provide run reporting and bounded settling; deck-code replacement alone cannot update an installed shell's lifecycle behavior.
