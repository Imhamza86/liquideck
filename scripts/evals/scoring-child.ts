/**
 * The sealed child that runs a run's deck for the scorer (see
 * `sealed-runner.ts`, which starts it under `seal.ts`'s sandbox).
 *
 * It reads requests on file descriptor 3, one JSON line each (see
 * `wire.ts`), and answers each on the same descriptor: it loads the run's
 * deck with the project's own runtime, starts test decks on it, delivers
 * what the scorer sends, and after each step writes the deck's
 * {@link Snapshot}: its page, what every key on it shows (projected, as
 * the scorer would project it) and what it fired. It judges nothing and is
 * told nothing a verdict is made from: it never sees a scenario, only the
 * data to serve and the keys to press.
 *
 * The deck's own code runs in this process, so what it writes to standard
 * output and standard error is the deck's, and the scorer keeps it only to
 * explain a failure.
 */
import { Socket } from "node:net";

import { PAGE, firedJson, projectionJson } from "../fixtures/deck.ts";
import type { LoadedDeck, RuntimeTestDeck } from "../fixtures/deck.ts";
import { loadDeck } from "../fixtures/load-deck.ts";
import { encodeValue, parseRequest } from "./wire.ts";
import type { Request, Snapshot, WireKey, WireSource } from "./wire.ts";

const channel = new Socket({ fd: 3, readable: true, writable: true });
let loaded: LoadedDeck | undefined;
const decks: RuntimeTestDeck[] = [];

/** A failure's message. */
function why(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What one key shows, projected as the scorer projects it, or the error projecting it threw. */
function keyOf(deck: LoadedDeck, live: RuntimeTestDeck, row: number, column: number): WireKey {
  const key = live.key(row, column);
  const tree = key.shows;
  if (tree === null) {
    return { texts: [...key.texts], shows: null };
  }
  try {
    return {
      texts: [...key.texts],
      shows: { projection: projectionJson(deck.projectTree(tree)) },
    };
  } catch (error: unknown) {
    return { texts: [...key.texts], shows: { error: why(error) } };
  }
}

/** A started deck as it is now. */
function snapshot(deck: LoadedDeck, live: RuntimeTestDeck): Snapshot {
  const keys: WireKey[] = [];
  for (let row = 0; row < PAGE.rows; row++) {
    for (let column = 0; column < PAGE.columns; column++) {
      keys.push(keyOf(deck, live, row, column));
    }
  }
  return { page: live.page, keys, fired: live.fired.map(firedJson) };
}

/** The loaded deck, or fail. */
function theDeck(): LoadedDeck {
  if (loaded === undefined) {
    throw new Error("the deck has not been loaded.");
  }
  return loaded;
}

/** A started deck by number, or fail. */
function started(index: number): RuntimeTestDeck {
  const live = decks[index];
  if (live === undefined) {
    throw new Error(`no deck ${String(index)} was started.`);
  }
  return live;
}

/** A source of the loaded deck by its place in `load`'s list, or fail. */
function sourceAt(index: number): LoadedDeck["sources"][number] {
  const source = theDeck().sources[index];
  if (source === undefined) {
    throw new Error(`the deck has no source ${String(index)}.`);
  }
  return source;
}

/** Carry out one request. */
async function answer(request: Request): Promise<unknown> {
  switch (request.op) {
    case "load": {
      loaded = await loadDeck(request.project, request.bundleFile);
      const sources: WireSource[] = loaded.sources.map((source) => ({
        name: source.name,
        shape: source.shape,
        ...(source.keep === undefined ? {} : { keep: source.keep }),
      }));
      return { sources };
    }
    case "start": {
      const deck = theDeck();
      const live = await deck.startDeck(deck.deck, { at: request.at });
      decks.push(live);
      return { deck: decks.length - 1, snapshot: snapshot(deck, live) };
    }
    case "serve":
      await started(request.deck).serve(sourceAt(request.source), request.value);
      break;
    case "emit":
      await started(request.deck).emit(sourceAt(request.source), request.value);
      break;
    case "fail":
      await started(request.deck).fail(sourceAt(request.source), request.message);
      break;
    case "replug":
      await started(request.deck).replug();
      break;
    case "tap":
    case "hold":
      await started(request.deck).key(request.row, request.column)[request.op]();
      break;
  }
  return snapshot(theDeck(), started(request.deck));
}

/** Write one reply line. */
function reply(message: unknown): void {
  channel.write(`${JSON.stringify(message)}\n`);
}

let pending = "";
let queue = Promise.resolve();
channel.setEncoding("utf8");
channel.on("data", (chunk: string) => {
  pending += chunk;
  const lines = pending.split("\n");
  pending = lines.pop() ?? "";
  for (const line of lines) {
    // One request at a time, in order, as the scorer sends them.
    queue = queue.then(async () => {
      let id = -1;
      try {
        const request = parseRequest(line);
        id = request.id;
        reply({ id, value: encodeValue(await answer(request)) });
      } catch (error: unknown) {
        reply({ id, error: why(error) });
      }
    });
  }
});
channel.on("end", () => {
  process.exit(0);
});
