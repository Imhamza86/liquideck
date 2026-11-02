# LiquiDeck

A free, open Stream Deck plugin where the user's agent owns the deck: the
user asks their agent for a key and it appears, and the code behind it is
read by agents only.

- `BRIEF.md`: how the project is run.
- `docs/legibility-phase.md`: the current phase's design, with every decision and its reason.
- `docs/process.md`: the commands behind a ticket, from branch to `main`.
- `packages/`: the framework (`core`, `testing`, `simulator`, `plugin`, `layers`); `examples/sample-deck`: a user project.
- `deck-kit/`: the Claude Code plugin the user's agent works through: the
  designer and curator roles, the reader for the prediction check, the
  skills that order the work, and the
  [integrations guide](deck-kit/integrations/README.md), which says, for a
  Mac app, which route to take to its data and actions, in what order, and
  what the user will be asked to allow. This repository is its marketplace:
  `claude plugin marketplace add <path to this checkout>`, then
  `claude plugin install deck-kit@liquideck`.
- `findings/`: what the hardware and SDK experiments established.

macOS only.
