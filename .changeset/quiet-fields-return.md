---
"@liquideck/core": patch
"@liquideck/testing": patch
---

Preserve unrelated kept-source writes when an action fails. Restore each changed top-level field only while it still equals the value the failed press wrote, comparing nested values whole. When the kept data as a whole is not a plain object, it retains whole-source write ownership. Use an exclusive group for actions that may be pressed again while running: an earlier failure can otherwise undo an equal later write that worked.
