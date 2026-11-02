/**
 * The mock source: a stand-in for any client built on the source base.
 *
 * A user project's tests never reach a real app. They mount the mock in place
 * of the client, and because the mock is just another definition on the same
 * base, the schema, the failure shape, the logging and the `Source` interface
 * are the real ones: nothing downstream can tell the two apart. Its log is
 * quiet unless a test asks for it, since a test makes it fail on purpose. The mock's
 * data is generated from the client's published JSON Schema, so no fixture
 * is written by hand, and generated deterministically from a seed, so a test
 * that passed once passes again. Told to fail, it fails the way a real client
 * does: its fetch rejects, and the base turns that into a failure event. It
 * keeps the client's cadence too, so a deck polls the mock exactly as it
 * would the client. A test that must know the data (which task is on which
 * key) hands the mock fixed data to serve instead, and can hand it new data
 * mid-test to see a key change; the schema check stays. Generated data
 * covers every kind a shape can name: a date is a `Date`, and a field that
 * may be missing is sometimes missing, so a key meets both cases from the
 * mock alone.
 */

import { createSource } from "@liquideck/core";
import type { DataSchema, Source, SourceDefinition, SourceLog } from "@liquideck/core";

/**
 * Choices for a mock source.
 *
 * @public
 */
export interface MockSourceOptions<Data = unknown> {
  /**
   * The seed the generated data is derived from; an integer. The same seed
   * on the same schema always gives the same sequence of events. Defaults to
   * `0`.
   */
  readonly seed?: number;

  /**
   * Where the base's log lines go, for a test that asserts a failure was
   * logged. Defaults to nowhere: a mock told to fail is a test doing what it
   * meant to, and its failure is not news for the console.
   */
  readonly log?: SourceLog;

  /**
   * Data to serve on every refresh in place of generated data, for a test
   * that must know what a key will show: the tasks whose titles it asserts
   * on, say. Still checked against the client's schema by the base, so a
   * fixture the client could not have served fails as a client's bad data
   * would. Absent, data is generated from the schema and the seed.
   */
  readonly data?: Data;
}

/**
 * A mock standing in for one client: a live `Source` with a control the
 * test holds.
 *
 * @typeParam Data - The type of the data, as the client's shape describes it.
 *
 * @public
 */
export interface MockSource<Data> extends Source<Data> {
  /**
   * Make every refresh from now on fail, as a client whose app has gone away
   * would. The next event is the base's failure shape, carrying `message`.
   *
   * @param message - Why the mock is failing; defaults to naming the mock.
   */
  fail(message?: string): void;

  /**
   * Serve this data on every refresh from now on, as a client whose app's
   * numbers have moved would: in place of the generated data or the fixed
   * data it was created with, and in place of a failure it was told to
   * produce, so a mock told to fail answers again. Still checked against
   * the client's schema by the base.
   *
   * @param data - The data the next refreshes deliver.
   */
  serve(data: Data): void;
}

/**
 * Mount a mock in place of a client.
 *
 * @example
 * ```ts
 * const mock = mockSource(taskCounts, { seed: 1 });
 * mock.subscribe((event) => events.push(event));
 * await mock.refresh();          // a data event conforming to taskCounts.schema
 * mock.fail("OmniFocus is not running");
 * await mock.refresh();          // { type: "failure", message: "OmniFocus is not running" }
 * mock.serve({ overdue: 0, dueToday: 2 });
 * await mock.refresh();          // { type: "data", data: { overdue: 0, dueToday: 2 } }
 * ```
 *
 * @param definition - The client to stand in for; only its name, schema and
 * cadence are used, never its fetch.
 * @param options - The seed, fixed data to serve instead, and where the log
 * goes.
 * @returns A live source serving generated or fixed data, with `fail`
 * beside it.
 *
 * @public
 */
export function mockSource<Data>(definition: SourceDefinition<Data>, options: MockSourceOptions<Data> = {}): MockSource<Data> {
  const random = seededRandom(options.seed ?? 0);
  let fixed = options.data;
  let failure: string | undefined;

  const source = createSource<Data>(
    {
      name: definition.name,
      schema: definition.schema,
      cadenceMs: definition.cadenceMs,
      // A mock serves data of its own, so it needs none of the client's secrets.
      secrets: [],
      // The generator follows the schema, which is exactly what `Data` describes;
      // the base checks the result against the schema before delivering it.
      fetch: () => {
        if (failure !== undefined) {
          return Promise.reject(new Error(failure));
        }
        return Promise.resolve(fixed ?? (generate(definition.schema, random) as Data));
      },
    },
    { log: options.log ?? quiet },
  );

  return {
    ...source,
    fail(message = `${definition.name} was told to fail`) {
      failure = message;
    },
    serve(data) {
      fixed = data;
      failure = undefined;
    },
  };
}

/** The default log: a mock's lines go nowhere unless a test asks for them. */
function quiet(): void {
  // Nothing: see `MockSourceOptions.log`.
}

/** The most items a generated list holds; the fewest is one, so a list key always has something to show. */
const MAX_LIST_ITEMS = 4;

/**
 * How often a field that may be missing is left out of generated data: one
 * draw in four, so a few refreshes show a key both with the field and
 * without it.
 */
const MISSING_CHANCE = 0.25;

/**
 * The moment generated dates are spread around, fixed rather than the
 * clock's, so the same seed gives the same dates on every run: midnight UTC
 * at the start of 2026.
 */
const DATES_AROUND_MS = Date.UTC(2026, 0, 1);

/** How far either side of {@link DATES_AROUND_MS} a generated date may fall: thirty days, so it reads as a due date would. */
const DATES_SPREAD_MS = 30 * 24 * 60 * 60 * 1000;

/** Generated dates fall on a whole minute, as a date a person set would. */
const MINUTE_MS = 60 * 1000;

/** A few short words, so generated text reads on a key. */
const WORDS = ["alpha", "bravo", "cedar", "delta", "ember", "fjord", "gamma", "haven", "iris", "jade", "kite", "lumen"] as const;

/**
 * Generate one value conforming to a schema. Each field draws from the random
 * sequence in schema order, so the output depends only on the schema and the
 * seed. Integers are small and non-negative and numbers have two decimals,
 * since generated data ends up on keys and should read as a count would; a
 * list holds one to a few items, so a row of keys made from it is neither
 * empty nor overflowing. A date is a `Date` within a month of a fixed
 * moment, and a field that may be missing is left out now and then. A
 * schema with no such field draws exactly as it did before they existed, so
 * a seed keeps its data.
 */
function generate(schema: DataSchema, random: () => number): unknown {
  switch (schema.type) {
    case "object": {
      const value: Record<string, unknown> = {};
      for (const [field, property] of Object.entries(schema.properties)) {
        if (schema.required.includes(field) || random() >= MISSING_CHANCE) {
          value[field] = generate(property, random);
        }
      }
      return value;
    }
    case "array": {
      const count = 1 + Math.floor(random() * MAX_LIST_ITEMS);
      return Array.from({ length: count }, () => generate(schema.items, random));
    }
    case "integer":
      return Math.floor(random() * 100);
    case "number":
      return Math.round(random() * 10_000) / 100;
    case "string":
      if ("format" in schema) {
        const offset = Math.round(((random() * 2 - 1) * DATES_SPREAD_MS) / MINUTE_MS) * MINUTE_MS;
        return new Date(DATES_AROUND_MS + offset);
      }
      return WORDS[Math.floor(random() * WORDS.length)];
    case "boolean":
      return random() < 0.5;
  }
}

/**
 * A small deterministic pseudo-random sequence in `[0, 1)` from an integer
 * seed (the mulberry32 generator). Quality is beside the point; being the
 * same every run is the point.
 */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
