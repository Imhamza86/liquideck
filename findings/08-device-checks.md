# Findings — 08 Device checks

**Hypothesis:** The pivoted runtime works on the real Stream Deck + XL. A device swipe brings `willAppear` with each slot's generated `Settings.page`, so the runtime can follow. The plugin can move the device to a page with `switchToProfile`. The 540 images/s, 16 fps and 33-moving-trees budget holds with no backlog. A dial's full-slice SVG draws through `layouts/slice.json` at full size, with and without a strip layer.

**Verdict:** partly. Swipes, the slice SVG, the strip layer and the image budget are all confirmed. `switchToProfile` works only for a profile declared in the plugin's manifest; a profile imported with `open` (today's install path) does nothing. So today a deck-side `showPage` moves the runtime but not the device.

## What we did
- **Hardware and software.** Stream Deck + XL (type 13), Stream Deck app 7.6.0.23012, `@elgato/streamdeck` 3.0.4, Elgato CLI 1.10.4. The plugin ran on the app's Node 24.22.1. Session ran 2026-11-03, 09:40–11:05 local time.
- **Plugin.** Removed the installed `com.liquideck.plugin` with `streamdeck unlink -d`, then linked a dev build under the same UUID with `streamdeck link`. **The original install is not restored.** The + XL's `sample-deck` profile shows "?" on its LiquiDeck keys until LiquiDeck is installed again.
- **Build (`experiments/08-device-checks/build.ts`).**
  - Runs the real `liquideck-plugin pack` on a deck.
  - Rebuilds `bin/` from `plugin-entry.ts`, an instrumented copy of `packages/plugin/src/plugin.ts`. Same `hostDeck`, `connectElgatoSdk` and `liveWorld`, but with a sentinel secret store that holds nothing.
  - The entry logs every SDK event, with raw settings and the runtime's page, plus every `setImage`/`setFeedback`, to `logs/devchecks.jsonl`.
  - The entry polls `control.json`, which drives the deck and can call `streamDeck.profiles.switchToProfile`.
  - Two expressions are patched so the ramp can raise the frame tick and the moving-tree cap. When `control.json` doesn't set them, the stock `FRAME_MS` and `MOVING_PER_FRAME` hold, so every "stock" row below is the shipped runtime.
  - `--declare-profile` adds the generated profile to the manifest's `Profiles` (`DeviceType` 13, `AutoInstall: false`, `DontAutoSwitchWhenInstalled: true`) and copies it into the plugin.
- **Decks.**
  - `experiments/08-device-checks/deck/devchecks.tsx`: 3 pages × 36 keys, 6 dials and a strip layer. It has orientation, label, bench (a 1 s linear opacity fade per control, optionally with a realistic ~1.4 KB SVG under it) and slice-pattern modes.
  - `fixtures/acceptance-deck` (pages `work`/`home`/`tasks`): all clients unwired and no secret, so it made no network calls.
- **Camera.** iPhone Continuity Camera into an OBS 33.0.1 preview.
  - **Orientation.** With only key (0,0) lit, it showed top-left (`evidence/00-orientation-r0c0-obs.jpg`).
  - **Recording.** `ffmpeg` captured the preview at about 29.3 fps with wall-clock frame times (`showinfo`).
  - **Analysis.** `analyze.ts` reads a centre patch per key and per slice. Per phase it reports images sent per second (from the plugin log), visible changes per control per second, and the drain: how long after "stop" each control kept changing. A drain beyond the 1-key baseline means a backlog. `desync.ts` measures how far apart neighbours are within a frame.
- **Ramp (`ramp.ts`).** Sets `stock`, `uncapped`, `long`, `heavy` and `load`, with 10 s or 30 s on-phases and off-gaps long enough to see a queue drain.
  - `load` ran with 18 `yes` burners on 18 cores.
  - Recording itself used about 25% of one core.

## What we learned

### Check 1 and check 4: page switching and `willAppear` on a flip
- **A swipe flips the page, and `willAppear` carries the new page** (high confidence: logs and camera, 4 real swipes by Mike).
  - Each swipe gave 42 `willDisappear` plus 42 `willAppear` within about 1 ms. Every appear carried the new page's `Settings.page`, and the runtime followed on the first appear (`runtimePage` in the log).
  - On camera (`evidence/60`–`66-flip-*.jpg`): 10:59:54 work→home, 10:59:58 home→tasks, 11:00:01 tasks→home, 11:00:12 home→tasks.
  - Right-to-left is next and left-to-right is previous; there was no wrap at either end in what we did.
- **Import fires `willAppear` with the page** (high). `open` on the generated profile gave 42 appears with `Settings.page "p0"` at 09:43:20.853. The import dialog appeared at about 09:43:1x and was answered by 09:43:20.853, likely by Mike (unconfirmed).
- **A deck-side `showPage` moves the runtime, not the device** (high).
  - At 11:00:08 a tap on home's "‹ Work" (r3c8) switched the runtime to `work`. Work's images were painted onto the device's home slots, and the device stayed on home.
  - The next swipe (R→L, 11:00:12) went device home→tasks. From what the user saw (work), R→L should have led to home. The runtime then followed to `tasks`.
  - So runtime and device diverge until the next flip, and the flip's direction is the device's, not the user's.
- **`switchToProfile` to an `open`-imported profile does nothing** (high). At 09:45:04, `switchToProfile(+XL, "devchecks", 1)` resolved and nothing appeared or disappeared.
- **`switchToProfile` to a declared profile works by page index** (high).
  - Calls at 10:02:55 (page 1), 10:03:53 (page 2) and 10:03:57 (page 0) each gave 42 disappear/appear with `p1`/`p2`/`p0`. The runtime followed every time.
  - Within a burst, some disappears arrived after appears. The surface handles that: it keys by context.
  - `Name` is the path inside the plugin without the extension (`profiles/devchecks`).
- **The first switch to a declared, not-yet-installed profile installs a plugin-owned copy and lands on page 0, ignoring the index** (medium).
  - 10:02:23.578: request for page 1. 10:02:25.695: 42 appears with `p0`.
  - An install prompt may have appeared and been answered (likely by Mike) in those 2.1 s; this is unconfirmed. So "ignores the index" may really be "the index is lost when a prompt intervenes".
  - The retry at 10:02:55 honoured page 1.
  - The installed copy sat beside the `open`-imported one as a second profile ("devchecks copy").
- **The app caches a plugin's declared `Profiles` until the plugin is relinked** (high).
  - After rebuilding with the acceptance deck declared, `streamdeck restart` did not refresh the list.
  - `switchToProfile("profiles/acceptance-deck")` at 10:04:18 did nothing, while the old `profiles/devchecks` still switched at 10:04:44.
  - `unlink` plus `link` refreshed the list. The next switch (10:05:09.925) raised the app's prompt: "The plugin "LiquiDeck" contains a/some preconfigured profile(s). Would you like to install the profile to your device?" (Cancel / Install Profile(s)), shown in `evidence/52-dialog-after-relink.jpg`.
  - A helper clicked Install Profile(s). The switch completed at 10:07:24.005, with 42 appears carrying `work`: **the app held the pending switch until the prompt was answered** and then honoured it (page 0 was what was asked). No device-choice dialog followed.
- **The runtime refuses a device page it doesn't know and keeps its own** (high). With the devchecks profile still on the device, the acceptance runtime logged "The device shows the page "p0", but no page has that name. The pages are "work", "home", "tasks"." once per slot (42 times) and stayed on `work`.
- **Unplanned replugs** at 10:25:43→10:25:56 and 10:26:02→10:26:16 (device disconnect/connect) produced no slot events and needed no handling, as finding 02 also found.
- **Unlinking leaves the plugin's installed profiles in place**, with "?" placeholders on the keys. The same is true of `open`-imported ones. Mike deleted them by hand.

**Recommendation for check 1:** use **one profile with one profile page per `page()`, and let the runtime follow device flips**; this is proven above. To make a deck-side `showPage` move the device too, **declare that profile in the plugin's manifest and have the surface call `switchToProfile(device, profile, pageIndex)`**. Reject one profile per page: a one-page profile swallows swipes (finding 03), so swipe navigation would break, and the user's profile list would fill with LiquiDeck profiles.

### Check 2: image budget
Camera latency on its own (the 1-key rows) is 180–270 ms of drain. Anything well above that is a backlog.

**Stock runtime (16 fps, cap 33)**, from `evidence/run1-stock-summary.md`:

| phase | moving | sent img/s | seen/s per control | drain median / max |
|---|---|---|---|---|
| k1 | 1 key | 16 | 17.9 | 183 / 183 ms |
| k18 | 18 keys | 286 | 18.9 | 222 / 246 ms |
| k33 | 33 keys | 521 | 18.3 | 240 / 274 ms |
| k27s6 | 27 keys + 6 slices | 524 | 19.2 | 244 / 279 ms |
| k36 | 36 keys (over cap → beat) | 288 | 12.3 | 286 / 286 ms |
| k36s6 | 42 controls (over cap → beat) | 336 | 12.7 | 267 / 302 ms |

**Realistic images (~1.4 KB SVG), cap lifted**, from `evidence/run4-heavy-summary.md`:

| phase | sent img/s | seen/s per control | drain median / max |
|---|---|---|---|
| stock k27s6 (cap 33) | 517 | 17.9 | 200 / 237 ms |
| 42 controls at 16 fps | 658 | 17.4 | 375 / 411 ms |
| 42 at 20 fps | 807 | 15.2 | 3035 / 6431 ms |
| 42 at 24 fps, 10 s | 975 | 14.4 | 5964 / 5964 ms |
| 42 at 24 fps, 30 s | 975 | 14.4 | 16227 / 16263 ms |
| 42 at 32 fps | 1269 | 11.1 | 11103 / 18361 ms |

- **What the app's queue does** (high confidence):
  - It's a FIFO that drops nothing. The backlog grows with phase length (6.0 s after 10 s, 16.2 s after 30 s at the same rate).
  - From sent ÷ (on time + drain), its throughput on realistic images is about **600–636 images/s** (≈1.6 ms each). Above that, each control's visible rate falls to throughput ÷ 42 (about 14/s).
- **Throughput depends on content** (high). With tiny SVGs (~370 B), the queue kept up at **1,303 images/s for 30 s** (run3: drain 0.3–0.7 s, slices lagging keys by about 0.3 s). Finding 01's "740–850 a second" sat between the two.
- **The shipped maximum holds under load** (high). `run5-load`: realistic images at 517–518 images/s with all 18 cores busy drained in 205–305 ms, including a 20 s phase.
- **Conclusion: keep `IMAGES_PER_SECOND` 540, `FRAME_MS` 62.5 and the cap at 33.**
  - 540 is about 15% under the measured ceiling for realistic images and far under the ceiling for small ones.
  - 16 fps × 33 = 528 is what the runtime actually sends at the cap.
  - Nothing measured calls for a change, so **no constant was changed on this branch**; only their docs need updating (see the code changes below).
- **Strip strobing (Mike's observation)** (medium).
  - Neighbouring slices fading together show a median spread of 0.10–0.14 of the fade's range in each camera frame, about one 62.5 ms frame apart.
  - That is expected, because every slice is a separate `setFeedback` painted in turn. It is visible as a slight shimmer between neighbours on a full-strip fade.
  - The multi-second single-slice drains in run2 (d1/d2 at 3.7 s and 4.5 s, with every other control near 250 ms) look like glare: Mike's face and hands are reflected in the strip glass in those frames. They are not counted as backlog.

### Check 3: full-slice SVG through `layouts/slice.json`
Confirmed (high confidence; `evidence/20-slice-pattern.jpg`, `21-slice-layer.jpg`, `22-slice-after-layer.jpg` and their `-strip-crop.jpg` crops).
- All six slices drew the 200 × 100 base64 SVG test pattern **border to border**: all four coloured corner squares, the full white border, the ruler ticks to both edges and the `dN` label. Nothing was cropped or scaled.
- With the 1200 × 100 strip layer showing, the layer drew **seamlessly across the six slices**. The "LAYER ACROSS SIX SLICES" text crossed slice seams intact, and the magenta boundary lines fell on the seams.
- When the layer was hidden, every slice went back to its own pattern.

### Simulator smoke test
**Passed** (high confidence; observed directly in the browser). The hardware session had no browser, so the lab manager ran the test afterwards from their desktop session, in a real Chromium pane. They used `experiments/08-device-checks/simulator-smoke.ts`, which serves the acceptance deck with a sentinel store that holds nothing.
- **The deck drew in full:** 36 keys, 6 strip slices and 6 dials, with the page bar showing `work home tasks`.
- **Dial turn:** two clockwise steps on dial 6 moved the focus timer from 25:00 to 35:00. Key row 3 column 5 and strip slice 6 changed together.
- **Key tap:** the "Home ›" key (row 3, column 8) flipped the page from `work` to `home`, and that key then read "‹ Work".
- **Page flip from the page bar:** clicking `tasks` showed the tasks page (its Done and Tomorrow keys).
- **Focus key:** tapping it changed nothing visible. That's consistent with its design, not a failure.
- **Minor layout issue:** at a 1024 px viewport the deck overflows the right edge (only 7 of 9 key columns visible) and nothing scales it down. At 1800 px it fits.
- **Console noise:** about 190 console errors, all of the form "<client> is not wired in this fixture". They come from the acceptance deck's unwired stand-in sources repeating on every retry, the same noise as on hardware, where they were 6,797 of the 8,195 non-image log lines.

## Prioritised code changes
None of these are made on this branch.
1. **Keep the device's page in step with the runtime.**
   - **Ship the profile inside the plugin and declare it.**
     - Have `buildManifest` (`packages/plugin/src/manifest.ts`) add `Profiles: [{ Name: "profiles/<name>", DeviceType: 13, … }]`.
     - Have `packDeck` (`packages/plugin/src/pack/pack-deck.ts`, staging in `pack/stage.ts`) write the generated profile into `<plugin>.sdPlugin/profiles/`.
     - An `open`-imported profile can never be switched, so declaring it is a precondition for everything below.
   - **Add a device page switch to the seam.**
     - Add `showDevicePage(device, pageIndex)` to `DeckSdk` in `packages/plugin/src/sdk.ts`.
     - Implement it in `elgato.ts` with `streamDeck.profiles.switchToProfile(device, "profiles/<name>", pageIndex)`, and correct the module doc that calls profile switching "out of reach … on purpose".
     - Add the device id to `SlotAppearance`; today it carries only `deviceType`.
   - **Call it from the surface.** In `packages/plugin/src/surface.ts`, call it when `running.page` changes for any reason other than a device flip. The flip's own `willAppear` then matches `running.page`, so `pageShown` isn't re-entered.
   - **Tests.** Model the call in `packages/plugin/test/fake-sdk.ts`, with tests in `surface.test.ts`:
     - A deck `showPage` asks the device for that page's index.
     - A device flip doesn't echo back.
     - A late `willAppear` for the old page (from a swipe racing the switch) doesn't drag the runtime back.
     - Add a regression test for the 11:00:08 divergence.
2. **Decide the install path to match.**
   - With the profile declared, `AutoInstall: true` installs it with the plugin. That's the two-click install from finding 04, and it avoids a first switch that installs a copy and lands on page 0.
   - Drop the separate `.streamDeckProfile` and its `open` step from `packages/plugin/src/cli.ts`'s output and `docs/process.md`. An opened copy would sit beside the plugin's copy as a second, unswitchable profile.
   - Verify `AutoInstall: true` and `DontAutoSwitchWhenInstalled: false` on hardware. Only `AutoInstall: false` was tried here.
3. **Document the dev loop's caching.** The app reads a plugin's declared `Profiles` only on link or install, not on `streamdeck restart`. A changed deck needs `unlink` plus `link`, or a reinstall, before a renamed profile can be switched. Add this to `docs/process.md`.
4. **Document uninstall.** Removing the plugin leaves its profiles behind with "?" keys (seen here and in finding 02). Say so wherever uninstall is described.
5. **Budget docs only, values unchanged.**
   - `packages/core/src/surface.ts` `IMAGES_PER_SECOND`: replace "it has not been measured again since" with finding 08's figures. About 600–636 images/s for realistic ~1.4 KB SVGs and over 1,300 for tiny ones, a FIFO with no drops, and the stock maximum holding with every core busy. Cost depends on image size.
   - `packages/core/src/clock.ts` `FRAME_MS`: cite the 16 fps rows.
   - `packages/core/src/runtime.ts` `MOVING_PER_FRAME`: cite the "over cap → beat" rows.
   - `packages/plugin/test/fake-sdk.ts`: needs no change. Its service time of 1/540 s (1.85 ms) is conservative against the measured ~1.6 ms.
6. **Simulator.**
   - Make the deck viewer (`packages/simulator/src/deck-viewer.ts`) scale the deck to the viewport. At 1024 px it overflows the right edge, showing only 7 of 9 key columns.
   - Consider a sentinel-store option on `packages/simulator/src/cli.ts`, which always uses `userSecrets`. The smoke test needed its own script to avoid reading the user's store.
7. **Quiet the repeated "not wired" warnings.**
   - **What happens:** the acceptance deck's unwired stand-ins (`fixtures/acceptance-deck/src/shared/clients.ts`) fail on every fetch or connect. The runtime logs each failure again: a polled source at every poll (`failed` in `poll`, `packages/core/src/runtime.ts`), and a connected feed at every reconnect (the `why` log beside the backoff).
   - **How much:** about 190 console errors in one simulator session, and 6,797 of the 8,195 non-image log lines on hardware.
   - **Fix:** in core, log a source's failure once, and again only when the reason changes or after the source has recovered. Then a real outage reads as one line instead of a flood. Test it in core's runtime tests: one line for repeated identical failures, a new line when the reason changes.

## Evidence
Everything is in `experiments/08-device-checks/`.
- **Code:** `build.ts`, `plugin-entry.ts`, `deck/devchecks.tsx`, `ramp.ts`, `analyze.ts`, `desync.ts`, `snap.sh`, `simulator-smoke.ts`.
- **Event log:** `evidence/events.jsonl` (1,410 lines) is every logged event except the image sends. Each acceptance-deck warning that a stand-in source is unwired, or a secret isn't stored, is kept once per plugin start rather than on every retry; those repeats were 6,797 lines.
- **Image sends:** the full log with sends (~280k lines, 16 MB) and the recordings (`evidence/video/*.mkv`, 4.1 GB) are kept locally, not committed. The per-run tables and analyses are committed.
- **Budget:** `evidence/run{1-stock,2-uncapped,3-long,4-heavy,5-load}-{phases.json,analysis.json,summary.md}`.
- **Stills** (JPEGs at most 1200 px wide and 150 KB each):
  - `00-orientation-r0c0-obs.jpg`: the orientation check.
  - `10-import-dialog.jpg`, `52-dialog-after-relink.jpg`: the app's prompts.
  - `20`–`22-slice-*.jpg`: check 3.
  - `30`–`34-*.jpg`: switches before and after declaring the profile.
  - `40-heavy-probe.jpg`: the realistic image.
  - `50`/`51-acceptance-*.jpg`: the acceptance deck.
  - `60`–`66-flip-*.jpg`: the swipes and the tap.
  - `70`–`72-*`: clean-up.
  - `99-deck-restored-obs.jpg`: the deck back on `sample-deck`.

## Surprises
- **The `open` install path, which findings 04 and 05 recommend, produces a profile the plugin can't switch to.** `switchToProfile` only knows profiles the plugin declares.
- **The app silently drops a switch to a declared profile it hasn't refreshed.** It holds a switch while its install prompt is open and then honours it, but the very first switch may land on page 0.
- **Throughput depends strongly on content:** above 1,300 images/s for tiny SVGs, about 620 for realistic ones. Finding 01's single figure hid that.
- **Disappear events can arrive after the new page's appears** within one switch.

## Open questions
- **`AutoInstall: true`.** Does the profile install with the plugin's own prompt? Does the first `switchToProfile` then honour its page index? Does `DontAutoSwitchWhenInstalled: false` put the device on the profile at install?
- **Prompt timing.** At 10:02:23, did a prompt appear in the 2.1 s before the switch landed on page 0? This would settle whether the index was ignored or lost to the prompt.
- **Mid-flip races.** What does a user swipe during a plugin-requested switch do? Neither raced on hardware.

## Session notes
- **Left installed.** OBS was launched for this session and left running. The four `exp0N` lab plugins stayed linked, as asked.
- **Clean-up.** The dev plugin is unlinked. Mike and a helper deleted the test profiles and put the + XL back on `sample-deck`.
- **Ground rules.** Nothing under `~/Library/Application Support` was read or written by the agent. No secret store was read: both builds used a sentinel store. Only the + XL was touched.
