#!/usr/bin/env node
/**
 * The `liquideck-secrets` command: store a secret in the user's store.
 *
 * Usage: `pbpaste | liquideck-secrets set <name>`
 *
 * The value comes from standard input and only from there, so it never
 * appears on a command line, in a shell history or in an agent's
 * transcript: the user copies it, and the command reads the clipboard
 * through a pipe. The command says what it stored by name and never prints
 * the value. Run in a terminal with nothing piped in, it says how to pipe
 * one instead of asking for it to be typed where it would show.
 *
 * Exits 0 once stored; 1 when the name is not a secret's name, the value is
 * empty or more than one line, or the store cannot be written; and 2 for a
 * usage mistake.
 */

import { userSecrets } from "./user-secrets.js";

const USAGE = "Usage: pbpaste | liquideck-secrets set <name>\n  Stores the value piped in as the secret <name>, such as mactsApiKey, in ~/.config/liquideck/secrets/.";

const [verb, name, ...rest] = process.argv.slice(2);
if (verb !== "set" || name === undefined || rest.length > 0) {
  console.error(USAGE);
  process.exit(2);
}
if (process.stdin.isTTY) {
  console.error(`Nothing was piped in. Copy the secret, then run: pbpaste | liquideck-secrets set ${name}`);
  process.exit(2);
}

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) {
  chunks.push(chunk as Buffer);
}

try {
  await userSecrets.store(name, Buffer.concat(chunks).toString("utf8"));
} catch (error: unknown) {
  console.error(`secrets: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
console.log(`Stored the secret ${name}. A deck whose source declares it reads it from the next refresh.`);
