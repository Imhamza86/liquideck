/**
 * Device facts come from a lookup keyed on the device type the Stream Deck app
 * reports. The values below are hardware facts from the Phase 1 experiments
 * (`findings/02-slot-and-device-discovery.md`, `findings/03-dials-and-touch-strip.md`,
 * `findings/05-generated-profile.md`),
 * written here by hand, not read back from the lookup.
 */
import { describe, expect, it } from "vitest";

import { STREAM_DECK_MOBILE, STREAM_DECK_PLUS_XL, deviceFacts, isDeviceType } from "../src/device.js";

describe("deviceFacts", () => {
  it("knows the Stream Deck + XL as type 13", () => {
    expect(STREAM_DECK_PLUS_XL).toBe(13);
    expect(deviceFacts(STREAM_DECK_PLUS_XL).type).toBe(13);
    expect(deviceFacts(STREAM_DECK_PLUS_XL).name).toBe("Stream Deck + XL");
  });

  it("gives the + XL a 9 by 4 key grid of 144 px key images", () => {
    const facts = deviceFacts(STREAM_DECK_PLUS_XL);
    expect(facts.keys).toEqual({ columns: 9, rows: 4 });
    expect(facts.keyImageSize).toBe(144);
  });

  it("names the + XL's profile model string 20GBX9901, as the app exports it", () => {
    expect(deviceFacts(STREAM_DECK_PLUS_XL).profileModel).toBe("20GBX9901");
  });

  it("gives the + XL six dials and a strip of six 200 by 100 slices", () => {
    const facts = deviceFacts(STREAM_DECK_PLUS_XL);
    expect(facts.dials).toBe(6);
    expect(facts.strip).toEqual({ slices: 6, sliceWidth: 200, sliceHeight: 100 });
  });
});

describe("Stream Deck Mobile", () => {
  it("is type 3 with a 5 by 3 key grid, no dials and no strip", () => {
    expect(STREAM_DECK_MOBILE).toBe(3);
    const facts = deviceFacts(STREAM_DECK_MOBILE);
    expect(facts.name).toBe("Stream Deck Mobile");
    expect(facts.keys).toEqual({ columns: 5, rows: 3 });
    expect(facts.dials).toBe(0);
    expect(facts.strip.slices).toBe(0);
  });
});

describe("isDeviceType", () => {
  it("knows the + XL and Mobile and nothing else", () => {
    expect(isDeviceType(13)).toBe(true);
    expect(isDeviceType(3)).toBe(true);
    expect(isDeviceType(7)).toBe(false);
    expect(isDeviceType(-1)).toBe(false);
  });
});
