/**
 * The deck: which button sits on which key of the Stream Deck + XL.
 *
 * This is plain data. The simulator runs it (`pnpm run dev`), and the profile
 * generator reads the same object to place the same buttons on the real
 * deck. To move a button, change its slot here.
 */
import { STREAM_DECK_PLUS_XL, defineLayout } from "@liquideck/core";

import { counter } from "./buttons/counter.js";
import { dueSoon } from "./buttons/due-soon.js";
import { dueToday } from "./buttons/due-today.js";
import { pastDue } from "./buttons/past-due.js";
import { omnifocus, openForecast } from "./sources/omnifocus.js";

/**
 * The deck: the counter on the top-left key, then OmniFocus past due, due
 * today and due soon beside it. A press on any of the three opens Forecast.
 */
export default defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: { row: 0, column: 0 }, button: counter },
    { slot: { row: 0, column: 1 }, button: pastDue, source: omnifocus, actions: { openForecast: openForecast } },
    { slot: { row: 0, column: 2 }, button: dueToday, source: omnifocus, actions: { openForecast: openForecast } },
    { slot: { row: 0, column: 3 }, button: dueSoon, source: omnifocus, actions: { openForecast: openForecast } },
  ],
});
