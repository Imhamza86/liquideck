/**
 * The deck: which button sits on which key of the Stream Deck + XL, which
 * source feeds which button or flow, which flow sits on which dial or home
 * key with which region to borrow, and which sink each button's and each
 * flow's actions reach.
 *
 * This is plain data. The simulator runs it (`pnpm run dev`), and the profile
 * generator reads the same object to place the same buttons and dials on the
 * real deck. To move a button, change its slot here. A key that shows data
 * names its source here and nowhere else; whatever mounts the layout
 * supplies the live source, so the tests feed the same key from a mock. A
 * button's and a flow's actions are bound here and nowhere else, so the
 * tests supply recorders where the audio and display controls and the
 * OmniFocus client would be.
 */
import { STREAM_DECK_PLUS_XL, defineLayout } from "@liquideck/core";

import { attention } from "./buttons/attention.js";
import { counter } from "./buttons/counter.js";
import { dueSoon } from "./buttons/due-soon.js";
import { dueToday } from "./buttons/due-today.js";
import { overdueCount } from "./buttons/overdue-count.js";
import { pastDue } from "./buttons/past-due.js";
import { avDial } from "./flows/av-dial.js";
import { taskCascade } from "./flows/task-cascade.js";
import { setVolume } from "./sources/audio.js";
import { setBrightness } from "./sources/display.js";
import { omnifocusCounts, openOmniFocus } from "./sources/omnifocus.js";
import { taskCounts } from "./sources/task-counts.js";
import { completeTask, taskList } from "./sources/tasks.js";
import { toggle } from "./buttons/toggle.js";

/**
 * The sample deck: the counter on the top-left key, the toggle beside it,
 * the attention key beside that, and the overdue count beside that, fed from
 * the task counts; on the second row a counter and a toggle, with the task
 * cascade's home key to their left and its region over them and the keys to
 * their right, fed from the task list, its `complete` bound to the task
 * action; on the third row the three OmniFocus rings, past due, due today
 * and due soon, all fed from the OmniFocus counts and each one's `open`
 * bound to the OmniFocus client; the AV dial on the first
 * dial, its volume level bound to the audio control and its brightness
 * level to the display control.
 */
export default defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: { row: 0, column: 0 }, button: counter },
    { slot: { row: 0, column: 1 }, button: toggle },
    { slot: { row: 0, column: 2 }, button: attention },
    { slot: { row: 0, column: 3 }, button: overdueCount, source: taskCounts },
    { slot: { row: 1, column: 4 }, button: counter },
    { slot: { row: 1, column: 6 }, button: toggle },
    { slot: { row: 2, column: 0 }, button: pastDue, source: omnifocusCounts, actions: { open: openOmniFocus } },
    { slot: { row: 2, column: 1 }, button: dueToday, source: omnifocusCounts, actions: { open: openOmniFocus } },
    { slot: { row: 2, column: 2 }, button: dueSoon, source: omnifocusCounts, actions: { open: openOmniFocus } },
  ],
  flows: [
    { flow: avDial, dial: 0, actions: { volume: { set: setVolume }, brightness: { set: setBrightness } } },
    {
      flow: taskCascade,
      home: { row: 1, column: 3 },
      region: { from: { row: 1, column: 4 }, to: { row: 1, column: 8 } },
      source: taskList,
      actions: { complete: completeTask },
    },
  ],
});
