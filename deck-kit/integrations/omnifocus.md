# OmniFocus

OmniFocus 4 for Mac (bundle `com.omnigroup.OmniFocus4`). Written against the
routes as published on 2026-11-01 and against the design in
`docs/legibility-phase.md`. Where a claim could not be checked without a
running OmniFocus or a plugged-in deck it says so.

## What this entry covers

1. **Three counts**: tasks past due, due today, due soon.
2. **Opening OmniFocus on one of those states**, from a hold on the key that
   shows it.
3. **Completing a task** by its id, for a cascade that shows one key per
   task.

## Route table

| Route | Kind | Name | At least | Role |
| --- | --- | --- | --- | --- |
| macts | npm | `@macts/cli` | 0.2.0 | design time: the `macts` command, server and keys |
| macts | npm | `@macts/omnifocus-server` | 0.2.0 | design time: lets the server serve OmniFocus |
| macts | npm | `@macts/omnifocus` | 0.2.0 | runtime library: the OmniFocus HTTP client |
| macts | npm | `@macts/sdk` | 0.2.0 | runtime library: re-exports every app client |
| ofocus | npm | `@ofocus/sdk` | 0.8.0 | runtime library: in-process OmniJS client |
| ofocus | npm | `ofocus` | 0.7.0 | design time: the `ofocus` command |
| ofocus | npm | `@ofocus/cli` | 0.7.0 | design time: the same command as `ofocus-cli` |
| ofocus | npm | `@ofocus/mcp` | 0.5.3 | design time: MCP server over OmniFocus |
| hand-written | command | `osascript` | - | last resort: AppleScript or OmniJS from the project |

Every package in the table is published under the MIT license, read on
2026-11-02 from the registry (`npm view <package> license`) and from the
`LICENSE` file of each repository, `github.com/mike-north/macts` and
`github.com/mike-north/ofocus`.

## Omni's own documentation

What OmniFocus can do is written here, and a package can only wrap it.
Each link was fetched on 2026-11-02 and resolved.

- Omni Automation, the OmniJS that `@ofocus/sdk` evaluates:
  <https://omni-automation.com/omnifocus/index.html>, written and
  maintained with The Omni Group; Omni's own site and manual have no
  automation page.
- The AppleScript dictionary, which the `macts` server drives: it ships in
  the app, opened from Script Editor's File › Open Dictionary, as Omni's
  manual says at
  <https://support.omnigroup.com/documentation/omnifocus/mac/2.7/en/scripting>
  (the OmniFocus 4 manual has no scripting chapter).
- The URL scheme route 3 uses: <https://inside.omnifocus.com/url-schemes>,
  The Omni Group's page.

## Route 1: `macts`

What exists today is an HTTP client to a local server. The server is a
Node process on the user's Mac that holds the Automation permission for
OmniFocus and runs the app's AppleScript dictionary on the client's behalf;
every call carries an API key and is checked against the key's grants.

**Setting it up** (the user, once, at design time):

```bash
npm install -g @macts/cli
macts mcp install omnifocus          # installs @macts/omnifocus-server for the server to load
macts service install                # launchd agent, starts at login; or `macts --serve` for one session
macts api-key create --name liquideck --permission omnifocus:tasks:list
```

The key is printed once and cannot be shown again, so the user runs that
last command in their own terminal, copies the key, and stores it in the
secret store with `pbpaste | pnpm exec liquideck-secrets set mactsApiKey`
in the deck's project (see the README). The source declares
`secrets: ["mactsApiKey"]` and constructs the client with
`apiKey: secrets.mactsApiKey`. The port is 8372 unless the user chose
another: the client's default base URL is `http://localhost:8372`, and the
published 0.2.0 `macts --serve` and `macts service install` listen on 8372
when given no `--port` (read in the published code on 2026-11-03: the
client's `baseUrl` option is documented in its typings as defaulting to that
URL, and the server's own default is the constant `DEFAULT_PORT = 8372`; the launchd
agent passes `--port` only when `service install` was given one). The
CLI's README says `--port` defaults to 3000 and uses 3000 and 8080 in its
examples; that is wrong for 0.2.0, so do not pass `baseUrl` for it. Pass
`baseUrl` only when the user started the server with `--port`; the server's
`GET /health` endpoint confirms the port.

**The client** is `OmniFocusClient` from `@macts/omnifocus`, constructed
with `{ apiKey, baseUrl? }`; `@macts/sdk` re-exports the same class beside
every other app's client. Its resources are `tasks`, `inboxtasks`,
`projects`, `folders`, `tags` and `perspectives`, each with `list()`,
`get(id)` and `create(input)`, plus the app's own commands as methods:
`markComplete`, `markIncomplete`, `markDropped`, `synchronize`, `compact`,
`archive`.

**For the counts.** `tasks.list()` returns every task, each with `completed`,
`dropped`, `effectivelyCompleted`, `effectivelyDropped`, `dueDate` and
`effectiveDueDate`. There is no filter and no count operation on this
route, so the source client fetches the whole list on every refresh and
counts in the project:

- past due: `effectiveDueDate` before now, not effectively completed or
  dropped;
- due today: `effectiveDueDate` within the current calendar day,
  `within(due, days(now))` with `days` and `within` from LiquiDeck's core;
- due soon: `effectiveDueDate` within a window the deck chooses, such as
  the three days after today, `within(due, days(now, 1, 3))`. OmniFocus
  has its own Due Soon setting (Settings › Dates & Times). The published
  `@macts/omnifocus` 0.2.0 typings have no operation that reads a setting
  or runs a script (read on 2026-11-04), so this route does not expose it
  as far as the typings show; the server package was not read, so whether
  the server can is unverified. Route 2 may reach it (below). Unless the
  user follows that setting, the window is written in the source client
  and said to the user.

Cost to state plainly: one request per refresh carrying every task in the
database, at the source's cadence (30 s unless the client says otherwise).
The key needs `omnifocus:tasks:list` and nothing else.

**For completing a task.** `markComplete(targets)` exists and needs the
grant `omnifocus:app:markComplete`. Its `targets` parameter is a string;
the form the server expects for a task id is not documented in the
published package and was not verified here. Treat completing through
`macts` as unverified until it is tried against a real OmniFocus at design
time; the `ofocus` route below is verified by its own documentation.

**For opening the app on a state: not possible on this route.** No
operation activates OmniFocus, opens a perspective or opens an item.
Opening on a state is route 3, with that reason.

**Permissions the user sees.** The scope of the key when they create it,
and macOS's Automation prompt for the server process the first time it
talks to OmniFocus (which name the prompt shows depends on how the server
was started, and was not verified here). The deck's own process is never
asked, because it only speaks HTTP to localhost.

**When the server is down** the client's request fails and the source's
refresh rejects. The deck then keeps the last counts, and a key reads them
with `stale` set (`view.data(source).stale`); it draws nothing of its own.
The key's `show` says what stale looks like, with the last counts still
shown, never a zero the source did not deliver. The
user is the one who starts the server; `macts service install` makes it
start at login, `macts service status` says whether it is running.

**Design time.** With `@macts/omnifocus-server` installed, `macts --mcp`
serves the same operations as MCP tools under a key, so the designer can
look at real tasks with a key that grants only `omnifocus:tasks:list`.
That is the one design-time route whose read-only scope is enforced by the
tool rather than promised by the agent.

## Route 2: `@ofocus/sdk`

An in-process library with no server and no key. Each call runs
`osascript` to evaluate an OmniJS script inside OmniFocus and parses the
JSON it returns. OmniFocus must be running; otherwise the call fails with
the error code `OMNIFOCUS_NOT_RUNNING`.

**For the counts.** `queryTasks(options)` takes due-date predicates
(`dueBefore`, `dueAfter`, `dueOn`, `dueWithin` such as `"2d"`; these are in
the published 0.8.0 typings, read on 2026-11-04, though its README shows
only a `dueBefore` example), a `status`
of `active`, `completed`, `dropped` or `deferred`, and `count: true`,
which returns only the number of matching tasks. Each count is one call
that moves one integer, and the filter runs inside OmniFocus.
`queryForecast({ days })` is the same window as the Forecast perspective.

**OmniFocus's own Due Soon setting.** Omni Automation's settings page
(<https://omni-automation.com/omnifocus/settings.html>, fetched on
2026-11-04) lists `DueSoonInterval` and `DueSoonGranularity` among
"the resulting keys in OmniFocus 4.3", and shows a script reading
`DueSoonGranularity` with `settings.integerForKey` (default 1). It states
no unit or meaning for either key and shows no example for
`DueSoonInterval`. So a script looks able to read the setting, and this
package's `evaluateScript` (inline OmniJS, result `unknown`) looks able to
run it. Not verified: that a script reads either key in OmniFocus 4, the
unit of each, and whether `Task.Status.DueSoon` (which OmniJS has, beside
`Task.Status.Overdue`) follows the setting; the page does not mention it.
A deck that follows the user's setting needs this route, and says that the
unit is unverified. Otherwise the deck chooses the window.

**For completing a task.** `completeTask(taskId)` returns the task's id,
name and `completed`.

**For opening the app.** `openItem(id)` activates OmniFocus and opens one
task, project, folder or tag by id (it opens an `omnifocus:///` URL for the
item). That serves the cascade, which knows the task it shows. There is no
call that opens a perspective such as Forecast, so opening on a *state* is
route 3 here too. `focusOn(name)` narrows the window to a project or
folder and is not that.

**Permissions the user sees.** macOS's Automation prompt, naming the
process that runs the deck, the first time it talks to OmniFocus. On the
deck the plugin is a Node process started by the Stream Deck app, and the
prompt is expected to name the Stream Deck app. Not verified on a deck.
The grant is for the whole app: there is no scope narrower than
"control OmniFocus".

**What this route cannot do.** Nothing when OmniFocus is not running (the
`macts` server has the same dependency on the app, since it drives the
same dictionary); no push, so counts are polled at the source's cadence;
no scope narrower than the app.

**Design time.** `@ofocus/mcp` (`npx @ofocus/mcp`) serves OmniFocus to an
MCP client and lists write tools (`task_complete`, `task_delete`, …) beside
the read ones, with no read-only mode in its documentation. The `ofocus`
command (`npm install -g ofocus`, also `@ofocus/cli` as `ofocus-cli`) is
the same SDK at the shell, with the library's filters. Neither enforces a
read scope, so neither is the design-time look at real data the README
allows; that is route 1's scoped key.

## Route 3: hand-written, for opening on a state

Neither package opens OmniFocus on a perspective, so opening on a state
is `openUrl`, the framework's own action, on OmniFocus's URL
scheme, named in the source with this paragraph as its reason:

- `omnifocus:///forecast` opens Forecast, which shows past due and due
  today together, on the Mac.
- `omnifocus:///perspective/<name>` opens a custom perspective by name
  (spaces as `%20`); custom perspectives need OmniFocus Pro. A deck that
  wants "past due only" or "due soon only" asks the user for, or proposes,
  a perspective per state.
- `omnifocus:///past`, `omnifocus:///today` and `omnifocus:///soon` are
  documented for iOS only; do not rely on them on the Mac.
- `omnifocus:///task/<id>` opens one task; `@ofocus/sdk`'s `openItem`
  wraps this.

`openUrl` hands the URL to `/usr/bin/open`, which goes through Launch
Services, not an Apple event, so no Automation prompt is expected for it;
that was not verified here. Anything
beyond opening a URL on this route is `osascript` from the project, which
is the whole-app Automation grant of route 2 without its types or its
error shape.

## Due dates, by route

A source hands a key a due date as a `Date`, or `undefined` for a task with
none (`"due?": "date"` in the shape). What each client returns, as its
published package says:

- **`@macts/omnifocus` 0.2.0.** Its typings disagree: the `Task`
  interface types `dueDate` and `effectiveDueDate` as `Date`, the exported
  `TaskSchema` types them as strings, and neither has a task with none. The
  client's code settles it (read in the published package on 2026-11-03):
  it returns the server's `response.json()` and converts nothing, so a
  `Date` never arrives. What arrives is JSON: an ISO 8601 string for a task
  with a due date, and `null` or no field at all for one without (the
  server's script reads a task's properties, where OmniFocus's
  `missing value` is `null`, and leaves out a property it could not read;
  which of the two a real OmniFocus sends was not verified, and the line
  below takes either).
  Read the field as `unknown`, so the `Date` the interface promises cannot
  hide the string, and convert only a string:
  `const raw: unknown = task.effectiveDueDate;` then
  `typeof raw === "string" ? new Date(raw) : undefined`. A string that is
  not a date, the empty string among them, becomes an invalid `Date`. In a
  `"date"` field of the shape the deck refuses it, so the key shows stale;
  but a count made in the fetch would silently leave that task out, since
  it is in no `days` span and not before now, so the fetch throws on it
  (`Number.isNaN(due.getTime())`) and the key shows stale instead of a
  wrong count. No design-time look at real tasks is needed for this.
- **`@ofocus/sdk` 0.8.0.** `OFTask.dueDate` is `string | null`, with no
  format stated. The fetch writes
  `due: task.dueDate === null ? undefined : new Date(task.dueDate)`. A
  string that is not a date becomes an invalid `Date`, which the framework
  refuses, so the key shows stale rather than a wrong date.

## Not possible on any route

- Opening Forecast filtered to one state on the Mac. Forecast shows past
  due and today together; one state per key needs a custom perspective.
- Being told when a task changes. Every route polls.
- Anything while OmniFocus is not running.

## Which route suits which job

- **Counts:** route 1 with a key scoped to `omnifocus:tasks:list`, the count
  computed in the source client; or route 2 when the user will not run a
  server, one `count: true` query per state.
- **Opening on a state:** route 3's URL scheme, with the reason above.
- **Completing a task,** when a cascade is built: route 2's `completeTask`,
  or route 1's `markComplete` once its target form has been verified at
  design time.

Whichever is chosen, the source client's test drives its counting on data
the test writes; no test touches the user's OmniFocus.
