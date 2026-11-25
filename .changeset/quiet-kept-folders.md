---
"@liquideck/plugin": patch
---

Keep distinct profile names in separate data folders on case-insensitive disks. Ordinary lowercase names retain their folders; other names use reversible escaping, including capitals. Existing data under a changed folder name stays untouched, with a warning naming both paths and a guide for recovering it manually.
