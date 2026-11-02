/**
 * Command-line entry point for the fixture runner's prepare step alone.
 *
 * Usage: `node scripts/fixtures/prepare.ts <fixture> <name>`
 *
 * Copies `fixtures/<fixture>` to `temp/<name>` with the fixture's installed
 * `node_modules` linked in, and prints the path. This is how a run driven by
 * an agent, such as the deck-kit dry run, gets a fresh user project to work
 * in: the agent changes the copy, and the fixture is never touched. Any
 * previous copy at that name is removed first.
 */
import { join } from "node:path";

import { prepareWorkdir } from "./workdir.ts";

const root = new URL("../../", import.meta.url).pathname;
const [fixture, name] = process.argv.slice(2);

if (fixture === undefined || name === undefined || name.includes("/")) {
  console.error("usage: node scripts/fixtures/prepare.ts <fixture> <name>   (the copy goes to temp/<name>)");
  process.exitCode = 2;
} else {
  const workdir = join(root, "temp", name);
  await prepareWorkdir(join(root, "fixtures", fixture), workdir);
  console.log(workdir);
}
