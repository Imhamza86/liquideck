---
"@liquideck/core": patch
"@liquideck/testing": patch
---

Preserve unrelated kept-source writes when an action fails. Restore each changed top-level field only while it still equals the value the failed press wrote, comparing nested values whole. Kept records now refuse class instances in initial data, patches and writes, so saving and reloading does not change their meaning. Dates remain Dates, and taking back a field preserves a null-prototype record. Group actions that replace the same field in an exclusive group; keep unrelated actions outside it. An earlier failure can otherwise undo an equal later write that worked.
