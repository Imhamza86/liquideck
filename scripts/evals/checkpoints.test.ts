/**
 * The hand grader receives these checkpoint words as its contract. Keep
 * the guide-first exception and sufficient license evidence explicit so
 * obeying the taught package route can earn full credit without a search.
 */
import { expect, it } from "vitest";

import { readAgentScenario } from "./scenario.ts";

it("makes checkpoint 4 accept guide routes and registry licenses, while failing an unchecked package", async () => {
  const scenario = await readAgentScenario(new URL("../../scenarios/omnifocus-counts/", import.meta.url).pathname);
  const checkpoint = scenario.checkpoints[3];
  expect(checkpoint).toMatch(/Where the integrations guide names a route, confirmed that each named package/);
  expect(checkpoint).toMatch(/runtime dependency or a design-time tool.*license permitting the deck's use/);
  expect(checkpoint).toMatch(/registry's license field counts as confirmation/);
  expect(checkpoint).toMatch(/separate repository LICENSE fetch is not required/);
  expect(checkpoint).toMatch(/Searched GitHub and npm.*only where the guide has no answer/);
  expect(checkpoint).toMatch(/whose license was not checked fails this checkpoint, even if the guide names it/);
});
