---
"@liquideck/core": patch
"@liquideck/testing": patch
---

Preserve unrelated kept-source writes when an action fails. Restore each changed top-level field only while it still equals the value the failed press wrote, comparing nested values whole. Non-plain values retain whole-source write ownership.
