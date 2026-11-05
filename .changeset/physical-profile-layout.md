---
"@liquideck/stream-deck-app": minor
"@liquideck/plugin": minor
"@liquideck/simulator": patch
---

Keep installed profiles reusable across same-count page renames and reorders and first/last dial or strip-layer changes. Profiles now place every physical dial and store physical page indices; the running deck maps those indices to current logical pages and clears unused slices. Page count, device, profile name and incompatible protocol still require reinstall. Name-based installed shells require reinstall under the new protocol identity.

Replace `ProfilePage.name` with `index`, `SlotAppearance.page` with `pageIndex`, and expose physical indices through the emulated app's `pages` and `shownPage()`. The simulator maps indices to the current deck's labels.

Validate changing cached appearances through mount, replay and acknowledgement publication. Pre-commit refusal restores the old deck; successful acknowledgement commits the replacement and immediately starts bounded, owned retirement. Later slot faults cannot roll back an accepted generation.

Keep animated reloads progressing by acknowledging a finite initial SDK replay while later frames continue normally. Preserve pending physical page requests across replay and metadata retries.
