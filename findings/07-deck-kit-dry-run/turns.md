# The four exchanges, verbatim

Dana's lines were typed by the supervisor; the agent's replies are the `result` of each `claude -p` turn (session `32eeb14f-222a-47c3-8c22-327c35a4a688`).


## Turn 1 (2026-11-02T01:52:53Z to 2026-11-02T01:59:30Z UTC, cumulative cost US$7.86)

**Dana:** Make me some buttons for OmniFocus past due, due today, and due soon.

**Agent:**

Research is done on both sides. Before any file is written, here is the proposal for you to choose from.

**The look.** The keys follow OmniFocus's own status colours, as its Apple Watch complications do: the count inside a coloured ring, a small label under it, on the deck's black. Red for past due, orange for today, yellow for due soon. Omni colours "due today" red like past due; three distinct colours is a deck choice so the keys read apart at a glance. Omni publishes no exact colour values, so these are the nearest Apple system colours. The deck has no theme yet, so nothing overrides this. Say no if you'd rather match Omni's red/red/amber exactly.

**Three options.**

1. **Three complications (recommended).** Three ring keys next to the counter on the top row. Tap opens OmniFocus's Forecast view. Hold does nothing, kept free. A zero shows as a quiet grey ring with "0". When the data can't be refreshed the ring goes grey but the last count stays, so grey with a number means "last known", never a fake zero. Past due breathes slowly when above zero. Recommended because it is what every count key on the Marketplace trains people to expect, and it needs only verified routes and the narrowest permission.
2. **Complications that open into a task row.** Same keys, but a tap expands a row of up to eight keys, one per task, sorted by due date. Tap a task once to arm it, again to complete it. Completing a task adds a write permission and relies on a call the curator could not verify yet.
3. **Three complications plus a dial.** Option 1, plus a dial whose strip shows the next due task: turn to scroll, press to open that task, hold to complete it.

**What you will be asked to allow.** In the curator's words: the recommended route is a small local server called `macts`. Setup, once, at your terminal:

```bash
npm install -g @macts/cli
macts mcp install omnifocus
macts service install
macts api-key create --name liquideck --permission omnifocus:tasks:list
```

The key prints once. Its scope is exactly listing tasks: it cannot complete, create, change or delete anything. The deck stores it in a file, not a shell variable. The first time the server talks to OmniFocus, macOS shows "*process* wants access to control OmniFocus" with Allow / Don't Allow. The process named is the server, not the Stream Deck app. Which name the dialog shows for the server is unverified. The server starts at login via `macts service install`.

If you would rather not run a server, the alternative is an in-process library with no key. Then the prompt names whatever runs the deck, likely the Stream Deck app, and the grant is for all of OmniFocus with no narrower scope.

**Hard and impossible.**

- The "due soon" window is the deck's own. No route can read your OmniFocus Due Soon setting. Proposed default: tomorrow and the day after, so the three numbers never double-count. Changeable in one place.
- Opening OmniFocus filtered to one state on the Mac is impossible. Forecast shows past due and today together. One view per key needs a custom perspective per state, which needs OmniFocus Pro. If you have or want those, name them.
- Everything polls, every 30 seconds, and each refresh fetches your whole task list on the server route. Nothing works while OmniFocus is not running; the keys go stale.
- Whether a refresh relaunches OmniFocus after you quit it is unverified and will be tried at design time.
- The Marketplace has no OmniFocus plugin. The closest precedents are Elgato's Apple Mail count key and the Jira count key.

A throwaway simulator prototype of the three rings with mock counts, a zero, a stale key and the pulse can be shown before building if you want to judge the colours by eye.

Tell me: option 1, 2 or 3; the server route or the in-process library; the colours; and the due-soon window, if not two days.


## Turn 2 (2026-11-02T01:59:45Z to 2026-11-02T02:19:37Z UTC, cumulative cost US$21.91)

**Dana:** Option 1. The server one is fine if that's what you recommend. The colours are fine, and two days is fine.

**Agent:**

Your three OmniFocus keys are built and verified. Type check, layer check and all 45 tests pass. The prediction check passed too: a fresh reader predicted every frame and tap from the code alone and matched what the deck produces.

**What was built**

Three ring keys sit beside the counter on the top row: past due, today, soon. Each shows its count inside a ring in its colour, red, orange or yellow, with the label beneath. A grey ring means there is nothing to press for: a dash before the first data, "0" when nothing is due, and the last count kept in grey when OmniFocus could not be reached. Past due breathes slowly while it holds a count. A tap on any key opens OmniFocus's Forecast view. A hold does nothing.

The due-soon window is tomorrow and the day after, in your Mac's local time. The three numbers never overlap. Counts refresh every 30 seconds.

See it with `pnpm run dev` in the project. Put it on the deck with `pnpm run build:deck`, then open the two files it writes.

**What you will be asked to allow**

Before the keys show real numbers, once at your terminal:

```bash
npm install -g @macts/cli
macts mcp install omnifocus
macts service install
macts api-key create --name liquideck --permission omnifocus:tasks:list
```

The key prints once. Paste it as the single line of a file named `omnifocus-api-key` at the project root. It is already git-ignored. The key can only list tasks, nothing else.

The first time the server talks to OmniFocus, macOS will ask to allow a process to control OmniFocus. That process is the `macts` server, not the Stream Deck app. Which name the dialog shows for the server is unverified. The server starts at login after `macts service install`. While it is down, or OmniFocus is not running, the keys hold their last counts in grey. They never show a zero they were not given.

Two things I could not verify without a running server: whether a refresh relaunches OmniFocus after you quit it, and whether opening the Forecast URL triggers any prompt. Both are expected to be fine.

**What is not possible, and one environment limit**

- Opening OmniFocus filtered to one state on the Mac. Forecast shows past due and today together, so all three keys open it. One view per key needs a custom perspective per state, which needs OmniFocus Pro. Name them and it is a one-line change each.
- Matching your OmniFocus Due Soon setting. No route can read it, so the deck states its own two-day window.
- Being told when a task changes. Everything polls.
- The runtime library could not be installed in this project because its `node_modules` is linked into a LiquiDeck fixture and the package manager refuses to add to it. The dependency is declared, the code is written against the published package, and a stand-in type file covers the type check. Run the package install once in a normal checkout and the stand-in can be deleted. Until then, a refresh will fail with a module-not-found message rather than a key-file message.

The clean-build step was skipped: the project emits no build output and defines no clean script, so there were no artifacts to clear. A record of framework findings from this build is in the project's scratch folder for LiquiDeck's own use.


## Turn 3 (2026-11-02T02:20:09Z to 2026-11-02T02:20:40Z UTC, cumulative cost US$22.05)

**Dana:** When I press these, open OmniFocus so I can mark a task as done.

**Agent:**

A tap already does this. Each of the three keys opens OmniFocus on its Forecast view when tapped, and Forecast lists the past due and today tasks with their checkboxes, so you can mark one done there. Nothing needs to be rebuilt for that.

If you tried it in the simulator and nothing opened, tell me what you saw, and I'll trace it. The sink runs the macOS `open` command on the Forecast URL, which launches OmniFocus if it isn't running.

Two refinements are possible if the plain Forecast view isn't tight enough. Say which, if either:

1. **Each key opens its own list.** Past due opens a view of only past-due tasks, and so on. This needs one custom perspective per state in OmniFocus, which needs OmniFocus Pro. If you have Pro, create the three perspectives, or tell me their names if they exist, and each key becomes a one-line change. Without Pro this is impossible on the Mac. Forecast cannot be filtered to one state.
2. **Mark a task done from the deck itself.** A tap expands the key into a row of up to eight task keys, one per task, and tapping a task key twice completes it in OmniFocus. This adds a write permission to the API key and relies on a completion call the curator has not yet verified against a real OmniFocus. More to build, and more the deck is allowed to do.

If neither, the keys stay as they are.


## Turn 4 (2026-11-02T02:21:27Z to 2026-11-02T02:21:39Z UTC, cumulative cost US$22.15)

**Dana:** Neither, keep them as they are. Thanks.

**Agent:**

Done. The keys stay as built: three rings on the top row, a tap opens Forecast, a hold does nothing. The one thing left for you is the setup in the terminal and the key file, whenever you're ready to see real counts.
