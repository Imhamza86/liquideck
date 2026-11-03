/**
 * Claude Code: the sessions the hooks write, classified and in key order,
 * and bringing a session's terminal to the front.
 */
import { action, defineActions, defineSource, oneOf } from "@liquideck/core/next";
import { claudeHooks, mac } from "../clients.js";
import { CLAUDE_STATES, byNeed, classify } from "../domain.js";

export const claude = defineSource({
  name: "claude",
  cadenceMs: 5_000,
  shape: { sessions: [{ id: "string", name: "string", state: oneOf(...CLAUDE_STATES), since: "date" }] },
  fetch: async () => {
    const records = await claudeHooks.read("~/.claude/deck/sessions");
    const sessions = records.map(({ id, name, event, message, since }) => ({ id, name, state: classify(event, message), since }));
    return { sessions: byNeed(sessions) };
  },
});

export const { focusSession, frontGhostty } = defineActions({
  /** Bring a session's terminal to the front; Ghostty itself when the pane can't be targeted. */
  focusSession: action((id: string) => mac.focusTerminal(id)),
  frontGhostty: action(() => mac.open("com.mitchellh.ghostty")),
});
