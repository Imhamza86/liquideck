/** Unnamed definitions retain the author's call site after sharing stack parsing. */
import { expect, it } from "vitest";
import { reaction, state } from "../src/index.js";
import { reactionDefinition } from "../src/reaction.js";
import { stateDefinition } from "../src/state.js";

it("names unnamed state and reaction definitions for the caller, not their definer", () => {
  const ui = state({ initial: false, on: { on: () => true } });
  const entry = reaction({ read: () => undefined, enter: [] });
  expect(stateDefinition(ui).name).toMatch(/^test\/caller-location.test.ts:\d+$/);
  expect(reactionDefinition(entry).name).toMatch(/^test\/caller-location.test.ts:\d+$/);
});
