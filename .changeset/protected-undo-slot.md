---
"@liquideck/core": minor
"@liquideck/plugin": minor
---

Add `defineUndo` for actions that need one saved undo record before their start callback runs. The plugin confirms a durable save after flushing the record and its directory entries. A missing save reply can leave the key showing saving indefinitely.

Issue undo explicitly. The `start` and `undo` callbacks share the saved record's ID. The service must reverse or confirm absence for that ID and reject a late start for the same ID after undo succeeds. The slot clears after the matching undo succeeds and its completion is durably saved.

Do not copy saved undo files between profiles or change which account a saved name means while an undo may be owed. Within one plugin process, the incoming build waits for earlier writers to release before reading or writing a protected slot. Cross-process locking, push and transfer refusal, automatic restart recovery, and upgrade cutover remain open.
