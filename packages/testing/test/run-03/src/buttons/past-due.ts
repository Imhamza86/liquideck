/**
 * PAST DUE: the count of tasks past due, in red. Any press opens Forecast.
 */
import { defineDataButton } from "@liquideck/core";

import { countRing } from "./count-ring.js";

export const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  actions: { openForecast: "none" },
  onPress: (_press, act) => {
    act.openForecast();
  },
  render: (counts, { stale }) => countRing(counts?.pastDue, "#ff3b30", "past due", stale),
});
