/**
 * Type tests for `SourceData`: the data a `Source` delivers, named without a
 * deck writing its own conditional type.
 */
import { describe, expectTypeOf, it } from "vitest";
import { defineFeed, defineSource, type Reading, type Source, type SourceData, type Stamped, type View } from "../src/index.js";

const overdue = defineSource({
  name: "overdue",
  shape: { count: "integer", label: "string" },
  fetch: () => Promise.resolve({ count: 1, label: "one" }),
});

const arrivals = defineFeed({
  name: "arrivals",
  shape: { id: "string" },
  keep: 10,
  connect: () => Promise.resolve(),
});

const unavailable = defineSource({
  name: "unavailable",
  shape: { on: "boolean" },
  fetch: () => Promise.reject(new Error("unavailable")),
});

// Never called: `expectTypeOf(...).returns` asserts the inferred return type without running them.
const readOverdue = (view: View) => view.data(overdue);
const readArrivals = (view: View) => view.data(arrivals);
const readUnavailable = (view: View) => view.data(unavailable);

describe("SourceData", () => {
  it("accepts a fetch that always rejects without an explicit promise type", () => {
    expectTypeOf<Pick<SourceData<typeof unavailable>, "on">>().toEqualTypeOf<{ readonly on: boolean }>();
    expectTypeOf(readUnavailable).returns.toEqualTypeOf<Reading<SourceData<typeof unavailable>>>();
  });

  it("is the data a defined source delivers", () => {
    expectTypeOf<keyof SourceData<typeof overdue>>().toEqualTypeOf<"count" | "label">();
    expectTypeOf<Pick<SourceData<typeof overdue>, "count" | "label">>().toEqualTypeOf<{ readonly count: number; readonly label: string }>();
  });

  it("is the stamped list of a feed's events", () => {
    type Actual = SourceData<typeof arrivals>;
    type Expected = readonly Stamped<{ readonly id: string }>[];
    expectTypeOf<Actual>().toExtend<Expected>();
    expectTypeOf<Expected>().toExtend<Actual>();
    expectTypeOf<Pick<Actual[number], "id">>().toEqualTypeOf<{ readonly id: string }>();
  });

  it("is unknown for a source of unknown data", () => {
    expectTypeOf<SourceData<Source<unknown>>>().toBeUnknown();
  });

  it("is the union of their data for a union of sources", () => {
    expectTypeOf<SourceData<typeof overdue | typeof arrivals>>().toEqualTypeOf<
      SourceData<typeof overdue> | SourceData<typeof arrivals>
    >();
  });

  it("rejects something that is not a source", () => {
    // @ts-expect-error a string is not a source
    type FromString = SourceData<string>;
    // @ts-expect-error a shape is not a source
    type FromShape = SourceData<{ readonly count: "integer" }>;
    expectTypeOf<[FromString, FromShape]>().not.toBeAny();
  });

  it("agrees with the value type of the reading view.data gives for the same source", () => {
    expectTypeOf(readOverdue).returns.toEqualTypeOf<Reading<SourceData<typeof overdue>>>();
    expectTypeOf(readOverdue).returns.toHaveProperty("value").toEqualTypeOf<SourceData<typeof overdue> | undefined>();
    expectTypeOf(readArrivals).returns.toHaveProperty("value").toEqualTypeOf<SourceData<typeof arrivals> | undefined>();
  });
});
