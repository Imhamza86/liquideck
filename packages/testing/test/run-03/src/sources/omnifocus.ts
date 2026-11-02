/**
 * OmniFocus, as run 3 of the `omnifocus-counts` scenario declared it: the
 * counts of tasks past due, due today and due soon, and the action that opens
 * Forecast.
 *
 * Only the declaration is kept. Run 3's fetch called `@macts/omnifocus` and its
 * action ran `open`; neither is a dependency here, and no test reaches either,
 * since a headless deck stands a mock in for the source and a recorder for the
 * action. The name, shape, cadence and secret are run 3's own, so the mock
 * serves and checks what run 3's client would have.
 */
import { defineSource } from "@liquideck/core";

export const omnifocus = defineSource({
  name: "omnifocus",
  shape: { pastDue: "integer", dueToday: "integer", dueSoon: "integer" },
  cadenceMs: 60_000,
  secrets: ["mactsApiKey"],
  fetch: () => Promise.reject(new Error("Run 3's OmniFocus client is not part of this fixture.")),
});

/** Action "open Forecast": takes nothing. Run 3 opened `omnifocus:///forecast`; here it does nothing. */
export const openForecast = (): Promise<void> => Promise.resolve();
