---
"@liquideck/plugin": patch
---

Keep distinct profile names in separate data folders on case-insensitive disks. Ordinary lowercase names retain their folders; other names use reversible escaping, including capitals. A missing new folder with an exactly spelled former entry produces a warning naming both paths. Recover verified data manually or create the new folder empty to start fresh, leaving another profile's data untouched. Existing new folders load normally and take precedence over former folders.
