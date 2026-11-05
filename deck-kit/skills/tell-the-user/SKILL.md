---
name: tell-the-user
description: This skill should be used when a LiquiDeck build is finished and the user is about to be told the result: after `pnpm run check` and `pnpm test` are green on a new key, dial or source, or when a design turned out not to be possible. It gives the three things the user is told and the order to tell them in.
---

# What the user is told at the end

The user does not read the code. They are told three things, in this order, in plain words and without file names unless they ask.

## 1. What was built

Each key or dial by where it sits and what it does: what it shows, what a tap does, what a hold does, what it looks like when the data is stale or missing. Say what was chosen from the options and why, in a sentence. Say how to see it and how to put it on the deck, as the project's README says.

Name a fixed threshold or window as the deck's own choice, with its exact boundaries. A claim that the result matches the app's default, setting, view or badge needs evidence in the research note that establishes that match, including when the deck uses native fields or statuses; without it, say "I haven't checked whether this matches the app."

## 2. What it will ask the user to allow

Before they run it: the macOS Automation prompt, with the name of the process it will say is asking; any API key they must create, with the command and the scope, run in their own terminal, and how they store it: copy it, then `pbpaste | pnpm exec liquideck-secrets set <name>` in the project, so it is never pasted into the conversation; any server they must start and how it starts at login. Say what happens on the deck while a permission is missing or a server is down: the key keeps its last value marked stale, never a zero. Say what a press that changes the world shows: the change at once, and what the key goes back to if the app refuses it. The setup steps given to the user are the guide entry's, complete and in order. A claim the research note marks unverified is said to be unverified, in the note's words, not left out.

## 3. What is not possible

Everything the design asked for that no route could do, and what was done instead or left out, with the reason in one sentence each. "Not possible" is only for what research shows cannot be done; what was not found is said to be not found, and what is unverified stays unverified. Nothing is softened: a key that cannot filter the app's view to one state says so, and says what it opens instead.

## What is not said

The lines the roles wrote to satisfy the framework are a report for LiquiDeck, not for the user; keep them in the handoff to the orchestrating agent, which records them, and out of what the user reads.
