# Elgato hardware and prior-art research

Desk research for the five Phase 1 experiments in `experiments/`. Compiled 2026-10-30 from
web sources only; no hardware or Stream Deck app state was touched. Every claim carries a
source. Confidence marks: **high** = stated by Elgato or read directly from an official
package; **medium** = consistent across two or more independent third parties; **low** =
single third-party source or inferred.

Official packages inspected directly (downloaded with `npm pack`, not installed):
`@elgato/streamdeck@3.0.4` (published 2026-10-29), `@elgato/schemas@0.6.0`,
`@elgato/mcp-server@0.1.8`, `@elgato/cli@1.10.4`.

---

## 1. Elgato device matrix

### 1.1 SDK `DeviceType` enum (what a plugin sees)

Read from `@elgato/schemas@0.6.0` `dist/streamdeck/plugins/device-type.d.ts`, re-exported by
`@elgato/streamdeck`; identical to the table in the
[manifest reference](https://docs.elgato.com/streamdeck/sdk/references/manifest) and the
[devices guide](https://docs.elgato.com/streamdeck/sdk/guides/devices). **High.**

| Value | Enum member | Elgato's doc-comment |
|---|---|---|
| 0 | `StreamDeck` | 15 LCD keys, 5 × 3 (also used for MK.2 and Scissor Keys) |
| 1 | `StreamDeckMini` | 6 keys, 3 × 2 |
| 2 | `StreamDeckXL` | 32 keys, 8 × 4 |
| 3 | `StreamDeckMobile` | iOS/Android, up to 64 keys |
| 4 | `CorsairGKeys` | 6 macro keys |
| 5 | `StreamDeckPedal` | 3 pedals |
| 6 | `CorsairVoyager` | up to 10 capacitive keys |
| 7 | `StreamDeckPlus` | 8 keys 4 × 2, touch strip, 4 dials |
| 8 | `SCUFController` | 5 macro buttons |
| 9 | `StreamDeckNeo` | 8 keys 4 × 2, info bar, 2 touch points |
| 10 | `StreamDeckStudio` | 32 keys 16 × 2, 2 dials (one each side) |
| 11 | `VirtualStreamDeck` | 1–64 on-screen actions, max 8 × 8 (Stream Deck 7.0+) |
| 12 | `Galleon100SD` | keyboard with 12 keys 3 × 4, LCD, 2 dials |
| 13 | `StreamDeckPlusXL` | 36 keys 9 × 4, touch strip, 6 dials |

Notes:
- The Stream Deck Module (6/15/32-key OEM boards) and Scissor Keys MK.2 have **no distinct
  `DeviceType`**; they report as Mini / Stream Deck / XL. Stream Deck 7.1 "fixed device type
  mapping for Scissor Keys" ([app changelog](https://docs.elgato.com/streamdeck/sdk/references/changelog)). **High.**
- The SDK's `DeviceInfo` is `{ id, name, size: { columns, rows }, type }` only
  (`dist/api/device.d.ts`); there is no model/part-number string, firmware or serial. **High.**
- From Stream Deck 7.0 "device size now reflects the visual size" and a `deviceDidChange`
  event fires when name or size changes ([changelog](https://docs.elgato.com/streamdeck/sdk/references/changelog)). **High.**

### 1.2 Hardware table

Sources: Elgato's official HID protocol docs ([index](https://docs.elgato.com/streamdeck/hid),
[general](https://docs.elgato.com/streamdeck/hid/general), [Classic](https://docs.elgato.com/streamdeck/hid/stream-deck-classic),
[XL](https://docs.elgato.com/streamdeck/hid/stream-deck-xl), [Neo](https://docs.elgato.com/streamdeck/hid/stream-deck-neo),
[+](https://docs.elgato.com/streamdeck/hid/stream-deck-plus), [+ XL](https://docs.elgato.com/streamdeck/hid/stream-deck-plus-xl),
[Mini](https://docs.elgato.com/streamdeck/hid/mini)); Elgato's [+ XL spec sheet](https://help.elgato.com/hc/en-us/articles/44835542537617-Elgato-Stream-Deck-XL-Technical-Specifications);
[python-elgato-streamdeck `ProductIDs.py`](https://raw.githubusercontent.com/abcminiuser/python-elgato-streamdeck/master/src/StreamDeck/ProductIDs.py)
and [`StreamDeckPlusXL.py`](https://raw.githubusercontent.com/abcminiuser/python-elgato-streamdeck/master/src/StreamDeck/Devices/StreamDeckPlusXL.py) /
[`StreamDeckStudio.py`](https://raw.githubusercontent.com/abcminiuser/python-elgato-streamdeck/master/src/StreamDeck/Devices/StreamDeckStudio.py);
[node-elgato-stream-deck `definitions.ts`](https://raw.githubusercontent.com/Julusian/node-elgato-stream-deck/main/packages/core/src/models/definitions.ts);
[elgato-streamdeck Rust crate `info.rs`](https://docs.rs/crate/elgato-streamdeck/0.13.0/source/src/info.rs).
USB vendor id is `0x0FD9` for everything (Elgato HID docs). **High** unless marked.

| Model | Elgato part no. (HID docs) | USB PID | Key grid | Key image px | Key format / rotation (HID) | Dials | Strip / LCD | SDK type |
|---|---|---|---|---|---|---|---|---|
| Stream Deck (2017 original) | — | 0x0060 | 5 × 3 | 72 × 72 | BMP, legacy protocol (HID docs: "not supported by this protocol") | 0 | — | 0 |
| Stream Deck (2019 / V2) | 20GAA9902 | 0x006D | 5 × 3 | 72 × 72 | JPEG, rotate 180° | 0 | — | 0 |
| Stream Deck MK.2 | 20GBA9901 | 0x0080 | 5 × 3 | 72 × 72 | JPEG, rotate 180° | 0 | — | 0 |
| Stream Deck MK.2 Scissor Keys | 20GBL9901 | 0x00A5 | 5 × 3 | 72 × 72 | JPEG, rotate 180° | 0 | — | 0 |
| Stream Deck 15-key Module | 20GBA9901 (sic, HID docs) | 0x00B9 | 5 × 3 | 72 × 72 | JPEG, rotate 180° | 0 | — | 0 |
| Stream Deck Mini | 20GAI9901 | 0x0063 | 3 × 2 | 80 × 80 | BMP (not JPEG), rotate 90° CW | 0 | — | 1 |
| Stream Deck Mini 2022 (MK.2) | 20GAI9902 | 0x0090 | 3 × 2 | 80 × 80 | BMP, rotate 90° CW | 0 | — | 1 |
| Stream Deck Mini Discord | 20GAI9901 | 0x00B3 | 3 × 2 | 80 × 80 | BMP | 0 | — | 1 |
| Stream Deck 6-key Module | 20GAI9901 | 0x00B8 | 3 × 2 | 80 × 80 | BMP | 0 | — | 1 |
| Stream Deck XL | 20GAT9901 | 0x006C | 8 × 4 | 96 × 96 | JPEG, rotate 180° | 0 | — | 2 |
| Stream Deck XL 2022 | 20GAT9902 | 0x008F | 8 × 4 | 96 × 96 | JPEG, rotate 180° | 0 | — | 2 |
| Stream Deck 32-key Module | 20GAT9902 (sic) | 0x00BA | 8 × 4 | 96 × 96 | JPEG | 0 | — | 2 |
| Stream Deck Neo | 20GBJ9901 | 0x009A | 4 × 2 | 96 × 96 | JPEG, rotate 180° | 0 | Infobar 248 × 58 px (no touch); 2 capacitive touch keys, 96 × 16 px each | 9 |
| Stream Deck Pedal | — | 0x0086 | 3 pedals | none | — | 0 | — | 5 |
| Stream Deck + | 20GBD9901 | 0x0084 | 4 × 2 | 120 × 120 | JPEG, no rotation | 4 | Touch strip 800 × 100 px (panel 800 × 480) | 7 |
| **Stream Deck + XL** | 20GBD9901 per HID page (**likely a doc copy error; see below**) | **0x00C6** | **9 × 4** | **112 × 112** | JPEG, rotate 90° CCW | **6** | **Touch strip 1200 × 100 px** (panel 1280 × 800, screensaver 1280 × 800) | **13** |
| Stream Deck Studio | — | 0x00AA (python lib) | 16 × 2 | 144 × 112 (Julusian) / 80 × 120 (python lib) — **conflict, unconfirmed** | JPEG | 2 | — | 10 |
| Stream Deck Mobile | — | — | up to 8 × 8 | n/a (phone) | — | 0 | — | 3 |
| Galleon 100 keyboard | — | — | 3 × 4 | 160 × 160 (Julusian, **low**) | — | 2 | 720 × 384 LCD (Julusian, **low**) | 12 |

Things to flag:
- **+ XL key image size**: Elgato HID docs, python-elgato-streamdeck and node-elgato-stream-deck
  all say **112 × 112**; the Rust `elgato-streamdeck` crate says 120 × 120. Treat 112 as
  correct (**high**). This matters for Experiment 1's frame encoder: a 112 px JPEG is the
  native key size, so sending 144 × 144 means the app downsamples.
- **+ XL part number**: Elgato's HID page lists `20GBD9901` for both + and + XL, which is almost
  certainly a copy error; the retail MPN is `10GBX9901` (PB Tech, Euronics listings) and the
  one community profile tool that has probed the hardware uses **`20GBX9901`** as the profile
  `Device.Model` string ([verygoodplugins/streamdeck-mcp PR #18](https://github.com/verygoodplugins/streamdeck-mcp/pull/18), April 2026). **Medium** — Experiment 5 must confirm from a real export.
- **Studio** key size is contested between the two direct-HID libraries; nobody in this project
  owns one, so leave it unconfirmed.
- The physical strip is 161 × 14 mm on the + XL vs 108 × 14 mm on the + ([spec sheet](https://help.elgato.com/hc/en-us/articles/44835542537617-Elgato-Stream-Deck-XL-Technical-Specifications)), so the per-dial slice is physically the same size as on the +.

### 1.3 Profile `Device.Model` strings (community, not Elgato)

From the DeckMate skill mirror ([eliteai.tools](https://eliteai.tools/agent-skills/deckmate-2)) and
[verygoodplugins/streamdeck-mcp](https://github.com/verygoodplugins/streamdeck-mcp): 15-key
`20GBD9901`, Mini `20GAT9901`, XL `20GAV9901`, + `20GBA9901`, Mobile `20GAA9901`,
+ XL `20GBX9901`. These **disagree** with Elgato's HID part numbers above (e.g. HID says XL is
20GAT9901, DeckMate says XL is 20GAV9901 and Mini is 20GAT9901). **Low.** The profile export in
Experiment 5 is the only reliable source; do not bake any of these in without checking.

---

## 2. SDK capabilities and limits

**Versions (high):** `@elgato/streamdeck` latest is **3.0.4** (2026-10-29; 3.0.0 shipped
2026-09-22; 2.1.2 on 2026-08-17 — from the npm registry `time` field). It requires Node ≥ 20.5.1
and depends on `@elgato/schemas@0.6.0`, `@elgato/utils@0.6.2`, `ws@^8.19`. The CLI is
`@elgato/cli@1.10.4` (bins `streamdeck` and `sd`). The getting-started guide now asks for
**Node 24+ and Stream Deck app 7.1+** ([getting started](https://docs.elgato.com/streamdeck/sdk/introduction/getting-started/)).
The manifest schema accepts `Software.MinimumVersion` from `"6.4"` through `"7.6"` and
`Nodejs.Version` `"20" | "24" | "26"`; the app bundles its own Node (7.6 ships Node 20.20.2,
24.22.1, 26.12.1 and Chromium 140) ([plugin environment](https://docs.elgato.com/streamdeck/sdk/introduction/plugin-environment),
[manifest](https://docs.elgato.com/streamdeck/sdk/references/manifest)). Plugins run with
`--enable-source-maps --no-global-search-paths`. Current app is **7.6** (released
2026-09-22 per [mobiflip](https://www.mobiflip.de/?p=490882); it adds Neo Infobar actions and a
`"Neo"` controller per the [changelog](https://docs.elgato.com/streamdeck/sdk/references/changelog)).

**Registration / transport (high):** The app launches the plugin's `CodePath` with
`-port -pluginUUID -registerEvent -info`; the plugin opens a WebSocket to `127.0.0.1:<port>`
and sends the register event (`dist/api/registration/parameters.js`). `-info` carries
`application {font, language, platform "mac"|"windows", platformVersion, version}`,
`colors`, `devicePixelRatio`, and `devices[]` — which "may include devices that are not
currently connected" (`dist/api/registration/info.d.ts`). The SDK's `connection.send()` is a
plain `JSON.stringify` + `ws.send` with **no queue, throttle or backpressure**
(`dist/plugin/connection.js`).

**setImage / setTitle (high):**
- `setImage(image?, { target?, state? })`. `image` is a path inside the plugin folder, a
  `data:<mime>;base64,` URL, or a raw SVG string; `undefined` reverts to the manifest image.
  Formats: SVG (recommended), PNG, JPEG, WEBP. **GIF/animated formats are not supported via
  setImage** ([keys guide](https://docs.elgato.com/streamdeck/sdk/guides/keys)).
- `Target` enum: `HardwareAndSoftware=0`, `Hardware=1`, `Software=2` (`dist/api/target.d.ts`).
  Hardware-only skips the app's canvas; worth measuring in Experiment 1.
- The promise "resolves when the request ... has been sent to Stream Deck" — **confirms the
  brief's fire-and-forget assumption; there is no paint callback** (`dist/plugin/actions/key.d.ts`).
- Precedence: user-set image/title > runtime setImage/setTitle > manifest. The plugin cannot
  override a user-chosen image ([keys guide](https://docs.elgato.com/streamdeck/sdk/guides/keys)).
  Plugin-set images **do not persist** across app restart; user ones do
  ([Elgato discussion #106](https://github.com/orgs/elgatosf/discussions/106)).
- Only one raster size can be sent programmatically; Elgato recommends 144 × 144 and lets the
  app downscale ([image guidelines](https://docs.elgato.com/guidelines/streamdeck/plugins/images-and-layouts)).
- `context` is "not guaranteed to persist across app cycles"
  ([plugin commands](https://docs.elgato.com/streamdeck/sdk/references/websocket/plugin)).

**Touch strip layouts (high):** canvas is **200 × 100 px per dial slice** on both Stream Deck +
and **Stream Deck + XL**; Neo Infobar is 232 × 50. "Plugins cannot render across the entire
touch strip" ([layouts reference](https://docs.elgato.com/streamdeck/sdk/references/layouts);
schema `layout.json` caps `rect` at 200/100). Item types: `text`, `pixmap`, `bar`, `gbar`.
`key`, `type`, `rect` are immutable at runtime; `zOrder` 0–700; overlapping items need distinct
zOrder or the layout **fails to render**. `pixmap.value` accepts a plugin-relative path, base64
data URL or SVG string. Built-ins: `$X1` (title+icon), `$A0` (full-canvas pixmap + title +
canvas), `$A1` (title, icon, value), `$B1` (+ bar), `$B2` (+ gbar), `$C1` (two icons, two bars)
([dials guide](https://docs.elgato.com/streamdeck/sdk/guides/dials)). Set with
`setFeedbackLayout` and update with `setFeedback`; `title` and `icon` keys are reserved for
user overrides.

**Encoder/touch events (high, from `dist/api/events/encoder.d.ts` and the
[events reference](https://docs.elgato.com/sdk/plugins/events-received)):**
- `dialRotate`: `{ controller: "Encoder", coordinates {column,row}, ticks (±int, +=CW),
  pressed: boolean, settings, resources }`.
- `dialDown` / `dialUp`: coordinates, settings. (`dialPress` was removed in 6.5.)
- `touchTap`: `{ tapPos: [x, y] relative to the action's canvas, hold: boolean }`.
- **No swipe event exists in the plugin API.** At the HID layer the device does emit a FLICK
  report with start/end coordinates ([+ XL HID](https://docs.elgato.com/streamdeck/hid/stream-deck-plus-xl)),
  and the app consumes it for page switching ("two or more pages are required for swiping",
  [Elgato help](https://help.elgato.com/hc/en-us/articles/10567698991629)). **Confirms
  Experiment 3's swipe hypothesis.** Touch reports fire only after the gesture ends, so there is
  no touch-down/up pair even in HID.
- HID encoder rotation is one signed byte per dial per report, so fast spins arrive as larger
  `ticks` values rather than more events (**medium**, inferred from the HID format).

**Key events:** `willAppear`/`willDisappear` payload `{ controller: "Keypad"|"Encoder"|"Neo",
coordinates, isInMultiAction, settings, state?, resources }`; `keyDown`/`keyUp`;
`titleParametersDidChange`. The docs **do not describe** what fires when a user drops a
different action onto an occupied key; the lifecycle text only mentions profile/folder
switches. Expect `willDisappear` for the old instance (**low**, inferred).

**Device events (high):** `deviceDidConnect {device, deviceInfo}`, `deviceDidDisconnect`,
`deviceDidChange` (7.0+). The devices guide notes keys "may stay visible in the app while the
hardware is disconnected" ([devices guide](https://docs.elgato.com/streamdeck/sdk/guides/devices)).
`systemDidWakeUp` exists; a July 2026 report found that after Windows sleep/wake the app can
keep the socket open yet stop delivering action events, with `setImage` writes consumed
silently — closed "not planned" ([elgatosf/streamdeck #157](https://github.com/elgatosf/streamdeck/issues/157)).
The reporter's workaround was `process.exit(0)` on wake; the app respawns plugins in ~2 s.

**Deep links (high):** `streamdeck://plugins/message/<PLUGIN_UUID>[/path][?query][#fragment]`,
received via `streamDeck.system.onDidReceiveDeepLink` (6.5+); `?streamdeck=hidden` makes it
passive (7.0+); keep under 2,000 chars; local only
([deep linking](https://docs.elgato.com/streamdeck/sdk/guides/deep-linking)).

**Profiles (high):** `Profiles[]` in the manifest: `Name` (path without extension),
`DeviceType` 0–13, `Readonly`, `DontAutoSwitchWhenInstalled`, `AutoInstall` (6.6+). "By default,
Stream Deck prompts the user to install bundled profiles when the plugin is first installed";
with `AutoInstall:false` the prompt moves to the first `switchToProfile`. Plugins can only
switch to their own bundled profiles, never user profiles; `switchToProfile(deviceId, name?,
page?)` with `undefined` name returning to the previous profile
([profiles guide](https://docs.elgato.com/streamdeck/sdk/guides/profiles), `dist/plugin/profiles.d.ts`).

**Where the docs are silent (high that they are silent):** no rate limits, no max image bytes,
no max message size, no frame-rate guidance, no paint/ack event, no statement about the plugin
process environment (PATH), no description of the `.streamDeckProfile` internals, no install
URL scheme (the 6.4 changelog says installing plugins via a `streamdeck://` scheme was
**deprecated**). Plugin logs go to `<plugin>.sdPlugin/logs/`, app logs to
`~/Library/Logs/ElgatoStreamDeck/` ([logging](https://docs.elgato.com/streamdeck/sdk/guides/logging)).

---

## 3. Prior art on animation and frame rate

- **No Elgato guidance exists.** Searches of docs.elgato.com and elgatosf GitHub issues turned
  up nothing on `setImage` throughput, throttling or fps. **High.**
- **"30 fps hardware cap" claim:** the `streamdeck-react` hooks docs state "The actual frame
  rate is capped at 30fps ... Stream Deck hardware refreshes at max 30Hz" and that real
  throughput is 10–30 fps depending on render cost, but give **no source**
  ([streamdeckreact animation hooks](https://streamdeckreact.fcannizzaro.com/hooks/animation)). **Low.**
  The python library's animated example also targets 30 fps and pre-encodes frames
  ([python-elgato-streamdeck animated example](https://python-elgato-streamdeck.readthedocs.io/en/stable/examples/animated.html)). **Medium** that ~30 fps is the community's working ceiling.
- **The app itself paces updates.** Hellgato (Windows, Oct 2026) patches the running Stream Deck
  7.6 process so that "feedback checks run on a 16 ms interval" while updates are arriving,
  falling back to "Stream Deck's original idle wait" after 2 s; the author measured four
  simultaneous 30 fps touch-strip animations holding ~30 fps per region after the patch, with
  no gap over 80 ms ([hellgato v0.0.3-beta](https://github.com/restarea92/hellgato/releases/tag/v0.0.3-beta)).
  This is the strongest evidence that **jank on the strip is caused by the app's polling
  cadence, not USB bandwidth**. The idle interval value is not published. **Medium** (one
  author, Mirabox N4 Pro not Elgato hardware, Windows only).
- **Many dynamic keys degrade together.** A C# plugin maintainer found that pushing updates
  every 10 ms to several keys made them "slow updates until they stop updating entirely";
  20–30 ms helped only with few dynamic keys; the suspected bottleneck was image generation,
  not the device ([streamdeck-color-picker #8](https://github.com/VictorGrycuk/streamdeck-color-picker/issues/8)). **Low.**
- **Re-sending resets animation.** A plugin that re-sent its image every second made a
  manifest GIF restart from frame 1 ([streamdeck-roon-dialed-up #1](https://github.com/Vulkandr/streamdeck-roon-dialed-up/issues/1)). **Low.** Relevant only if Experiment 1 relies on manifest GIFs as a control.
- **Only-changed-tiles is the standard mitigation.** `streamdeck_flutter` renders Flutter to
  keys over the plugin WebSocket as base64 JPEG, hashes tiles (FNV) and sends only changed
  ones, encoding on a background isolate ([pub.dev](https://pub.dev/documentation/streamdeck_flutter/0.4.0/)). BarRaider's C# tools dedupe identical images before `SetImage` ([streamdeck-tools](https://github.com/BarRaider/streamdeck-tools)). **Medium.**
- **USB-layer throughput facts (direct-HID libraries, for context only):**
  - Output reports are 1024 bytes with an 8-byte key-image header (1016 B payload) and a
    16-byte strip header (1008 B); input reports up to 512 B; recommended HID poll 50 ms
    ([HID general](https://docs.elgato.com/streamdeck/hid/general), [+ XL HID](https://docs.elgato.com/streamdeck/hid/stream-deck-plus-xl), python `StreamDeckPlusXL.py`). A 112 × 112 JPEG of a few KB is therefore 3–6 reports per key; 36 keys × 30 fps ≈ 5,000 reports/s, plausible on USB 2.0 HID but not measured anywhere public. **Medium** (arithmetic on documented numbers).
  - The 2021 reverse-engineering write-up confirms the JPEG-over-1024-byte-report scheme on the
    XL but measured no frame rates ([den.dev](https://den.dev/blog/reverse-engineering-stream-deck/)).
  - node-elgato-stream-deck recommends `@julusian/jpeg-turbo` because the pure-JS `jpeg-js`
    encoder is the CPU bottleneck for XL-class devices ([package README](https://raw.githubusercontent.com/Julusian/node-elgato-stream-deck/main/packages/node/README.md)). In the plugin model the **app** does the final JPEG encode, so the plugin's cost is producing PNG/SVG/JPEG bytes plus base64 — **the app's decode + re-encode is an extra hop the direct-HID libraries don't have** (**medium**, inferred from the architecture).
- **Unknown and worth measuring:** whether `Target.Hardware` is cheaper than
  `HardwareAndSoftware`; whether JPEG input avoids a re-encode in the app; whether the app
  coalesces back-to-back `setImage` for the same context.

---

## 4. Profile file format prior art

Elgato does **not** document the format; its only official statements are that a profile is
exported from Preferences → Profiles → right-click → Export, is device-specific, and is bundled
by path in `Profiles[]` ([profiles guide](https://docs.elgato.com/streamdeck/sdk/guides/profiles)).
Elgato's "profiles at scale" page describes copying `.streamDeckProfile` files named
`StreamDeck`, `StreamDeckNeo`, `StreamDeckMini`, `StreamDeckXL`, `StreamDeckPlus` into a
`custom_default_profiles` path (`defaults write com.elgato.StreamDeck custom_default_profiles`)
with the app closed, and labels it "not officially supported and may break"
([Elgato explorer](https://www.elgato.com/us/en/explorer/products/stream-deck/stream-deck-profiles-at-scale/)). **High.**

Community-documented structure (consistent across DeckMate and streamdeck-mcp; **medium**):

```
Name.streamDeckProfile            (ZIP)
└── {UUID}.sdProfile/
    ├── manifest.json             { "Device": {"Model": "<code>", "UUID": ""},
    │                               "Name": "...", "Pages": {"Current": "<pageId>", "Pages": ["<pageId>", ...]},
    │                               "Version": "2.0" }   (+ "AppIdentifier" per streamdeck_prof gem)
    └── Profiles/{PAGE_ID}/
        ├── manifest.json         { "Controllers": [ { "Type": "Keypad", "Actions": { "c,r": {...} } },
        │                                            { "Type": "Encoder", "Actions": { "c,0": {...} }, "Background": ... } ] }
        └── Images/*.png
```

Action object: `ActionID` (uuid v4, unique per placement), `LinkedTitle`, `Name`,
`Plugin {Name, UUID, Version}`, `Settings {}`, `State`, `States[] {Image, Title, FontFamily,
FontSize, FontStyle, FontUnderline, ShowTitle, TitleAlignment, TitleColor, OutlineThickness}`,
`UUID` (action id, e.g. `com.elgato.streamdeck.system.hotkey`). Encoder extras:
`Controllers[Encoder].Background` (full strip 1200 × 100 on the + XL), `Actions[pos].Encoder.Icon`
(72/144 px) and `Actions[pos].Encoder.background` (200 × 100 / 400 × 200)
([streamdeck-mcp SKILL.md](https://raw.githubusercontent.com/verygoodplugins/streamdeck-mcp/main/skills/streamdeck-profile/SKILL.md),
[DeckMate mirror](https://eliteai.tools/agent-skills/deckmate-2)).

Caveats and disagreements:
- **Position key order**: streamdeck-mcp says native keys are `col,row` and verified `8,0` is the
  + XL's rightmost top key by hardware probe ([PR #18](https://github.com/verygoodplugins/streamdeck-mcp/pull/18)); DeckMate's text reads them as `row,col`. Trust the hardware-probed one (**medium**) but confirm from the export.
- **On-disk store vs export**: the app keeps `ProfilesV2`/`ProfilesV3` under
  `~/Library/Application Support/com.elgato.StreamDeck/` and **rewrites manifests from memory on
  quit**, so on-disk edits require quitting the app first; V3 names page dirs by UUID, V2 uses
  opaque names ([streamdeck-mcp](https://github.com/verygoodplugins/streamdeck-mcp), [PyPI 0.3.0](https://pypi.org/project/streamdeck-mcp/0.3.0/)). This does **not** apply to Experiment 5, which imports a file; but it explains why the brief forbids reading those folders.
- The app rewrites `Device.UUID` to the connected unit on startup; removing it is the folklore
  fix for moving profiles between units ([vMix forum](https://forums.vmix.com/posts/t25227-Transferring-button-IDs-from-one-Streamdeck-to-another)). An export with `"UUID": ""` should import onto any device of the same model (**low**).
- Imports happen via Preferences → Profiles → ⌄ → Import, or by opening the file; no official
  text on prompts ([Streamdeck-Profiles README](https://www.github.com/danexrc/Streamdeck-Profiles)). An imported profile is added but not activated (Aputure guide, **low**).
- Tools: [verygoodplugins/streamdeck-mcp](https://github.com/verygoodplugins/streamdeck-mcp)
  (Python, MIT, 54★, beta, writes ProfilesV3, has + XL fixture); [hugoacfs/elgatostreamdeck-mcp](https://github.com/hugoacfs/elgatostreamdeck-mcp) (fork, 1 commit); DeckMate skill (MIT, zip generator in Python, no + XL); [streamdeck_prof](https://www.rubydoc.info/gems/streamdeck_prof/StreamdeckProf/Profile) Ruby gem (reads/writes `.sdProfile` manifest); [tuxcast](https://github.com/achedon12/tuxcast/wiki/tuxcast-convert) (reads `.streamDeckProfile`/`ProfilesV2`/backups, skips dials); [opendeck-factory](https://github.com/thisis-romar/opendeck-factory/releases/tag/v2.2.0) (Windows installer into ProfilesV3). None has a published JSON schema; all are reverse-engineered and may lag app releases.

---

## 5. Install and distribution prior art

- **Packaging**: `streamdeck pack <uuid>.sdPlugin` validates and emits a `.streamDeckPlugin`;
  `.sdignore` excludes files ([distribution guide](https://docs.elgato.com/streamdeck/sdk/guides/distribution)). **High.**
- **Opening a `.streamDeckPlugin`**: Elgato's docs say nothing about the install dialog.
  Community install notes uniformly say "double-click to install"; on macOS a misassociated
  file can open as text, fixed with Open With → Elgato Stream Deck ([PTZOptics PDF](https://ptzoptics.com/wp-content/uploads/2024/04/InstallingStreamDeckPluginMac.pdf), [dygma-sd releases](https://github.com/crimsonvspurple/dygma-sd/releases/tag/v1.5.0)). Whether a confirmation sheet appears is **unverified** — Experiment 4 step 1 is still needed. The Marketplace flow ends with "a message that the Plugin has been installed" ([Elgato help](https://help.elgato.com/hc/en-us/articles/33589587352337)).
- **Marketplace URL scheme**: not documented. The 6.4.0 changelog "deprecated installing plugins
  via the `streamdeck://` scheme" ([changelog](https://docs.elgato.com/streamdeck/sdk/references/changelog)), so an install scheme existed and may still be wired but is unsupported. Marketplace's "Open in Stream Deck" triggers a browser "open this app?" prompt, i.e. a custom scheme or universal link, but the product page HTML exposes only `https://` hrefs; the handoff happens after login/cart in client JS ([Companion plugin listing](https://marketplace.elgato.com/product/companion-button-a7db5477-c76c-49b1-bce1-b6039f2d41d2), [Elgato help](https://help.elgato.com/hc/en-us/articles/33589587352337)). **Medium** that it is undocumented and deprecated; Experiment 4 step 5 would need to capture the actual URL from a browser, which the brief treats as optional.
- **Developer path**: `streamdeck link [dir]` installs a dev folder (must be named
  `<uuid>.sdPlugin`), `streamdeck unlink` reverses it, `streamdeck restart <uuid>` reloads code
  and manifest, `streamdeck dev` enables developer mode (debugger attach, PI at
  `localhost:23654`) ([link](https://docs.elgato.com/streamdeck/cli/commands/link), [dev](https://docs.elgato.com/streamdeck/cli/commands/dev), [restart](https://docs.elgato.com/streamdeck/cli/commands/restart)). Stream Deck 7.0 "fixed linked plugins not running on first launch". The app can run with elevated privileges and then hide freshly installed plugins until restart ([getting started](https://docs.elgato.com/streamdeck/sdk/introduction/getting-started/)). **High.**
- **Bundled profile prompt**: documented as a prompt on first install unless `AutoInstall:false`
  (§2). **High.**
- **Plugin process environment on macOS**: undocumented. Evidence it is minimal: the third-party
  SDPL "environment launcher" exists specifically to launch plugins "via PATH variables"
  ([SReject/sdpl](https://www.github.com/SReject/sdpl)); the generic GUI-launched-process PATH
  problem is well known ([fix-path #3](https://github.com/sindresorhus/fix-path/issues/3)).
  **Low/inferred**: expect `/usr/bin:/bin:/usr/sbin:/sbin`, no Homebrew, no nvm. Experiment 4
  step 4 remains necessary; the plan should assume absolute paths or a login-shell PATH probe.
- **Open-source onboarding patterns**: Marketplace-listed plugins (e.g. Companion plugin 3.4,
  min app 7.1; cgiesche/streamdeck-homeassistant) rely on Marketplace install plus a property
  inspector for credentials; none found uses deep links for onboarding.

---

## 6. Existing agent, MCP and automation integrations

| Project | Approach | What it can do | Maturity | License |
|---|---|---|---|---|
| **Elgato MCP Server** `@elgato/mcp-server` 0.1.8 (2026-10-01) | Official; bridges MCP ⇄ Stream Deck app over a Unix socket/named pipe; stdio or HTTP (port 9090), optional ngrok | Discovers and **triggers actions placed on a dedicated "MCP Actions" profile** (app 7.4+, Preferences → General → Enable MCP Deck). Cannot draw, lay out or own keys. | Shipped April 2026 with app 7.4; `.mcpb` for Claude Desktop | MIT ([README](https://www.npmjs.com/package/@elgato/mcp-server), [Elgato setup](https://www.elgato.com/us/en/explorer/products/stream-deck/sd-mcp-setup/)) |
| verygoodplugins/streamdeck-mcp 0.3.0 | Profile-file editing (ProfilesV3/V2) + app restart; legacy direct-USB mode via python-elgato-streamdeck | Agent writes pages/buttons, script-backed "Open" actions, icons; has + XL 9×4 fixture; touch-strip rendering unhandled | Beta, 54★, 4 open issues | MIT ([repo](https://github.com/verygoodplugins/streamdeck-mcp)) |
| hugoacfs/elgatostreamdeck-mcp | Fork of above + HTTP transport | Same | 1 commit | MIT upstream ([repo](https://github.com/hugoacfs/elgatostreamdeck-mcp)) |
| DeckMate (Claude skill) | Generates `.streamDeckProfile` zips in Python | Static layouts; no dials | Skill text only | MIT ([mirror](https://eliteai.tools/agent-skills/deckmate-2)) |
| Bitfocus Companion 5.x | Direct HID via `@elgato-stream-deck/node`; recommends running **without** the Elgato app; separate Marketplace "Companion plugin" (3.4, min app 7.1) for coexistence | Full key drawing, swipe→page, vertical swipe→rotate on +; supports 15-key, Mini, XL, MK.2, Pedal, +, Neo, Studio; `plus-xl` model exists in the underlying library | Mature, large | MIT + CLA ([LICENSE](https://raw.githubusercontent.com/bitfocus/companion/main/LICENSE.md), [surfaces guide](https://companion.free/user-guide/v4.2/surfaces/elgato-streamdeck), [DeviceModelId](https://raw.githubusercontent.com/Julusian/node-elgato-stream-deck/main/packages/core/src/id.ts)) |
| Home Assistant: cgiesche/streamdeck-homeassistant | Official-SDK plugin on Marketplace | Entity control / sensor display via HA WebSocket, long-lived token | Mature | see repo ([repo](https://github.com/cgiesche/streamdeck-homeassistant)) |
| Home Assistant add-on: basnijholt/home-assistant-streamdeck-yaml | Direct HID on the HA host (Linux only) | YAML-defined keys | Niche | see repo ([repo](https://github.com/basnijholt/home-assistant-streamdeck-yaml-addon)) |
| OpenDeck (ninjadev64) | Alternative host that reimplements the plugin protocol and runs Elgato SDK plugins (Node plugins need native Node; Windows ones need Wine) | Replaces the Elgato app | 2.4k★, Rust/Tauri | GPL-3.0 ([repo](https://github.com/ninjadev64/OpenDeck)) |
| streamdeck_flutter | Official-SDK plugin that rasterises Flutter widgets to keys | Changed-tile JPEG push | Early | see pub.dev ([pub.dev](https://pub.dev/documentation/streamdeck_flutter/0.4.0/)) |
| Hellgato | Memory-patches the Windows Stream Deck app to raise its feedback cadence | Smoother strip animation on Mirabox hardware | 0.0.3-beta, Windows only | MIT ([repo](https://github.com/restarea92/hellgato)) |

Takeaways: nothing public lets an LLM **own** a deck through the official SDK (draw, lay out,
react) — the official MCP server is trigger-only, and the profile-editing MCPs bypass the SDK
and require app restarts. LiquiDeck's combination (SDK plugin + agent) has no direct precedent.

---

## 7. Recommendations for the five experiments

### 01 — Animation stress
- Prior art answers: `setImage` is confirmed fire-and-forget with no paint event (SDK typings);
  GIFs cannot be pushed; the app does its own JPEG encode for the device, so plugin-side cost is
  rasterise + encode + base64 only. The community's working ceiling is ~30 fps; one patched-app
  measurement suggests the **app's idle polling cadence**, not USB, is the limiter on the strip.
- Watch out for: measuring on the strip and keys separately (different app code paths per
  hellgato); CPU-load runs should load the Stream Deck app's host, since encode happens there;
  the SDK has no send queue, so a tight loop can grow the `ws` buffer unbounded — log
  `bufferedAmount` or count outstanding sends.
- Shortcuts: render frames at the native **112 × 112** (not 144) and try JPEG input and
  `Target.Hardware` as variables; pre-encode the frame set once and only send changed tiles;
  if Step 2 is needed, the HID report maths (3–6 reports per key frame) gives a theoretical USB
  bound to compare against.

### 02 — Slot and device discovery
- Prior art answers: `willAppear` gives `coordinates {column,row}` and `controller`
  (`Keypad`/`Encoder`), `deviceDidConnect`/`-info` give `size {columns,rows}` and the
  `DeviceType` enum (13 for + XL) — **no model string, serial or firmware**, so the
  type→model lookup in the brief is required. `deviceDidChange` (7.0+) exists for size changes.
  Plugin-set images are not persisted by the app, so redraw on `willAppear`.
- Watch out for: `-info.devices[]` lists devices that are not connected; dial slots report as
  `Encoder` with their own column index (0–5) and row 0 — verify the exact coordinates since
  Companion maps Studio dials unusually; the replace-a-key case is undocumented, so Step 4 is
  genuinely new evidence; the Windows sleep/wake silent-stall report (#157) argues for logging
  whether events resume after replug and, if not, testing a self-exit.
- Shortcut: log the raw `-info` JSON once at startup; it answers most of Step 1 before any key
  is touched.

### 03 — Dials and touch strip
- Prior art answers: slice canvas on the + XL is **200 × 100** (Elgato docs + schema), six
  slices over a 1200 × 100 strip; a `$A0` full-canvas pixmap or a custom one-item pixmap layout
  covers a slice; `touchTap` carries `tapPos` and `hold`; **no swipe event** reaches plugins
  (the app uses flicks for paging and only with ≥ 2 pages). `dialRotate` carries `ticks` and
  `pressed`.
- Watch out for: overlapping items at equal `zOrder` make the whole layout fail to render;
  `rect` cannot change at runtime, so a "full-slice pixmap" layout must be its own file;
  the HID layer delivers rotation as one signed byte per report, so expect batched `ticks`
  rather than lost events when spinning fast.
- Shortcut: Step 2 (each item type) is fully specified by the layouts reference; one layout
  file with all four types at distinct zOrders answers it in a single look.

### 04 — Install path
- Prior art answers: `pack` → `.streamDeckPlugin`; bundled profiles prompt on first install
  by default (`AutoInstall:false` defers); deep links are `streamdeck://plugins/message/<uuid>…`,
  ≤ 2,000 chars, `?streamdeck=hidden` keeps the app in the background; `streamdeck link/restart`
  are the no-package dev route.
- Watch out for: the install URL scheme is **deprecated** per the 6.4 changelog, so a found
  scheme may work today and vanish; Marketplace install needs a logged-in browser session, so
  it cannot be fully headless; the app may run elevated and hide new plugins until restart.
- Shortcut: the plugin environment is undocumented, so Step 4 is the only source — log
  `process.env` and `process.execPath` to confirm the bundled Node is used; design for
  absolute binary paths regardless.

### 05 — Generated profile
- Prior art answers: the zip layout, root/page manifest shapes and action object fields are
  community-documented and consistent across three tools; `Version` is `"2.0"`; positions are
  `col,row` strings (hardware-probed on a + XL as 0–8 × 0–3); encoders live under a second
  `Controllers` entry of `Type: "Encoder"`; the + XL model string is most likely `20GBX9901`.
- Watch out for: Elgato's own HID page mislabels the + XL part number, and the community model
  lists disagree with each other, so the exported template is authoritative; leave
  `Device.UUID` empty; an imported profile is added but not switched to; `ActionID` must be a
  fresh UUID per placement.
- Shortcut: diff the export against the schema above rather than reverse-engineering from
  scratch; include one built-in action (`com.elgato.streamdeck.system.hotkey` style UUID) and
  one dial action to exercise both controllers in one import.
