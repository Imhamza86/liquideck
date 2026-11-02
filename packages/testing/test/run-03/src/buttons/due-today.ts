/**
 * DUE TODAY: the count of tasks due today, in orange. Any press opens Forecast.
 */
import { defineDataButton } from "@liquideck/core";

import { countRing } from "./count-ring.js";

export const dueToday = defineDataButton({
  accepts: { dueToday: "integer" },
  actions: { openForecast: "none" },
  onPress: (_press, act) => {
    act.openForecast();
  },
  render: (counts, { stale }) => countRing(counts?.dueToday, "#ff9500", "due today", stale),
});
