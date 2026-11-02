/**
 * DUE SOON: the count of tasks due in the next two days after today, in
 * yellow. Any press opens Forecast.
 */
import { defineDataButton } from "@liquideck/core";

import { countRing } from "./count-ring.js";

export const dueSoon = defineDataButton({
  accepts: { dueSoon: "integer" },
  actions: { openForecast: "none" },
  onPress: (_press, act) => {
    act.openForecast();
  },
  render: (counts, { stale }) => countRing(counts?.dueSoon, "#ffcc00", "due soon", stale),
});
