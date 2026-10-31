---
"@liquideck/core": minor
"@liquideck/testing": minor
"@liquideck/simulator": minor
"@liquideck/plugin": patch
---

Effects and the render scheduler. A button can now emit an
`EffectDescription`: an `Effect` (a pure function of parameters and time that
produces frames; core ships `pulse`, a project writes its own with
`defineEffect`) plus its parameters. Every surface routes descriptions through
`createRenderScheduler`, which holds the whole deck's frame budget
(`KEY_IMAGE_MS`, `MAX_BACKLOG_MS`), paces and coalesces frames, and never lets
a backlog build. `renderKeyImage` draws the new `IconDescription` (an icon in
a colour with a glow) as well as text. The headless surface gains `frames`,
`now` and `advance(ms)` on a clock the test owns; the simulator's `displayed`
now returns frames and it gains `isAnimating`; the plugin redraws animating
keys at the scheduler's pace.
