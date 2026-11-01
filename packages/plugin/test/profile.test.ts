/**
 * The profile generator writes the `.streamDeckProfile` format a Stream Deck
 * app 7.6 export has, as recorded in `findings/05-generated-profile.md`. The
 * expected values below are written from that note, not read back from the
 * generator.
 *
 * @see ../../../findings/05-generated-profile.md
 */
import { STREAM_DECK_MOBILE, STREAM_DECK_PLUS_XL, defineButton, defineFlow } from "@liquideck/core";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { generateProfile, profileFiles } from "../src/profile.js";
import type { ProfileOptions } from "../src/profile.js";

const button = defineButton({ initialState: 0, onInput: (n) => n + 1, render: (n) => ({ type: "text", text: String(n) }) });

/** A UUID source that hands out a fixed sequence, so paths are predictable. */
function fixedUuids(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `0000000${String(n)}-aaaa-bbbb-cccc-ddddddddddd${String(n)}`;
  };
}

const options: ProfileOptions = {
  layout: {
    device: STREAM_DECK_PLUS_XL,
    keys: [
      { slot: { row: 0, column: 0 }, button },
      { slot: { row: 3, column: 8 }, button },
    ],
  },
  name: "Sample deck",
  plugin: { uuid: "com.liquideck.plugin", name: "LiquiDeck", version: "0.0.0.0", actionUuid: "com.liquideck.plugin.key", actionName: "Key" },
  uuid: fixedUuids(),
};

const PROFILE_DIR = "Profiles/00000001-AAAA-BBBB-CCCC-DDDDDDDDDDD1.sdProfile";
const PAGE_DIR = `${PROFILE_DIR}/Profiles/00000002-AAAA-BBBB-CCCC-DDDDDDDDDDD2`;
const DEFAULT_PAGE_DIR = `${PROFILE_DIR}/Profiles/00000003-AAAA-BBBB-CCCC-DDDDDDDDDDD3`;

/** A file from the generated profile, parsed. */
function json(files: ReadonlyMap<string, string>, path: string): unknown {
  const text = files.get(path);
  expect(text, `${path} is in the profile`).toBeDefined();
  return JSON.parse(text ?? "");
}

describe("profileFiles", () => {
  const files = profileFiles({ ...options, uuid: fixedUuids() });

  it("lays out package.json beside one upper-case .sdProfile tree with a page and a default page", () => {
    expect([...files.keys()].sort()).toEqual(
      ["package.json", `${PROFILE_DIR}/manifest.json`, `${PAGE_DIR}/manifest.json`, `${DEFAULT_PAGE_DIR}/manifest.json`].sort(),
    );
  });

  it("writes package.json with the + XL model and the plugin as required", () => {
    expect(json(files, "package.json")).toEqual({
      AppVersion: "7.6.0.23012",
      DeviceModel: "20GBX9901",
      DeviceSettings: null,
      FormatVersion: 1,
      OSType: "macOS",
      OSVersion: "27.2.0",
      RequiredPlugins: ["com.liquideck.plugin"],
    });
  });

  it("writes the profile manifest for the model, with no device UUID, and lower-case page ids", () => {
    expect(json(files, `${PROFILE_DIR}/manifest.json`)).toEqual({
      Device: { Model: "20GBX9901" },
      Name: "Sample deck",
      Pages: {
        Current: "00000000-0000-0000-0000-000000000000",
        Default: "00000003-aaaa-bbbb-cccc-ddddddddddd3",
        Pages: ["00000002-aaaa-bbbb-cccc-ddddddddddd2"],
      },
      Version: "3.0",
    });
  });

  it("places the key action at each placement's column,row and leaves the encoders null", () => {
    const page = json(files, `${PAGE_DIR}/manifest.json`) as {
      Controllers: { Type: string; Actions: Record<string, Record<string, unknown>> | null }[];
      Icon: string;
      Name: string;
    };
    expect(page.Icon).toBe("");
    expect(page.Name).toBe("");
    expect(page.Controllers.map((controller) => controller.Type)).toEqual(["Keypad", "Encoder"]);
    expect(page.Controllers[1]?.Actions).toBeNull();
    const keys = page.Controllers[0]?.Actions ?? {};
    expect(Object.keys(keys).sort()).toEqual(["0,0", "8,3"]);
    expect(keys["8,3"]).toEqual({
      ActionID: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      LinkedTitle: true,
      Name: "Key",
      Plugin: { Name: "LiquiDeck", UUID: "com.liquideck.plugin", Version: "0.0.0.0" },
      Resources: null,
      Settings: {},
      State: 0,
      States: [
        {
          FontFamily: "",
          FontSize: 12,
          FontStyle: "",
          FontUnderline: false,
          OutlineThickness: 2,
          ShowTitle: true,
          TitleAlignment: "middle",
          TitleColor: "#ffffff",
        },
      ],
      UUID: "com.liquideck.plugin.key",
    });
    expect(keys["0,0"]?.["ActionID"]).not.toBe(keys["8,3"]?.["ActionID"]);
  });

  it("writes the hidden default page with both controllers empty", () => {
    expect(json(files, `${DEFAULT_PAGE_DIR}/manifest.json`)).toEqual({
      Controllers: [
        { Type: "Keypad", Actions: null },
        { Type: "Encoder", Actions: null },
      ],
      Icon: "",
      Name: "",
    });
  });

  it("writes an empty layout as a page with both controllers null, not an empty map", () => {
    const empty = profileFiles({ ...options, layout: { device: STREAM_DECK_PLUS_XL, keys: [] }, uuid: fixedUuids() });
    const page = json(empty, `${PAGE_DIR}/manifest.json`) as { Controllers: { Actions: unknown }[] };
    expect(page.Controllers[0]?.Actions).toBeNull();
  });

  it("places the same layout on another device when asked, and omits the model string when none is known", () => {
    const mobile = profileFiles({
      ...options,
      layout: { device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button }] },
      device: STREAM_DECK_MOBILE,
      uuid: fixedUuids(),
    });
    expect(json(mobile, "package.json")).not.toHaveProperty("DeviceModel");
    expect(json(mobile, `${PROFILE_DIR}/manifest.json`)).toMatchObject({ Device: {}, Version: "3.0" });
    const page = json(mobile, `${PAGE_DIR}/manifest.json`) as { Controllers: { Actions: Record<string, unknown> | null }[] };
    expect(Object.keys(page.Controllers[0]?.Actions ?? {})).toEqual(["0,0"]);
  });

  it("refuses a placement outside the target device's key grid", () => {
    expect(() => profileFiles({ ...options, device: STREAM_DECK_MOBILE, uuid: fixedUuids() })).toThrow(RangeError);
  });

  it("uses fresh ids by default", () => {
    const withoutUuid: ProfileOptions = { layout: options.layout, name: options.name, plugin: options.plugin };
    const first = [...profileFiles(withoutUuid).keys()];
    const second = [...profileFiles(withoutUuid).keys()];
    expect(first).not.toEqual(second);
  });
});

describe("generateProfile", () => {
  it("zips exactly the profile's files", () => {
    const zipped = unzipSync(generateProfile({ ...options, uuid: fixedUuids() }));
    const files = profileFiles({ ...options, uuid: fixedUuids() });
    expect(Object.keys(zipped).sort()).toEqual([...files.keys()].sort());
    expect(new TextDecoder().decode(zipped["package.json"])).toBe(files.get("package.json"));
  });
});

describe("profileFiles with a flow on a dial", () => {
  const flow = defineFlow({ initialState: 0, onEvent: (n) => n, surface: () => ({}) });
  const withDial: ProfileOptions = {
    ...options,
    layout: { device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button }], flows: [{ flow, dial: 2, actions: {} }] },
    uuid: fixedUuids(),
  };

  it("places the action at the dial's \"dial,0\" on the encoder controller, shaped as a key placement", () => {
    const page = json(profileFiles(withDial), `${PAGE_DIR}/manifest.json`) as {
      Controllers: { Type: string; Actions: Record<string, Record<string, unknown>> | null }[];
    };
    const dials = page.Controllers[1]?.Actions ?? {};
    expect(Object.keys(dials)).toEqual(["2,0"]);
    expect(dials["2,0"]).toEqual({
      ActionID: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      LinkedTitle: true,
      Name: "Key",
      Plugin: { Name: "LiquiDeck", UUID: "com.liquideck.plugin", Version: "0.0.0.0" },
      Resources: null,
      Settings: {},
      State: 0,
      States: [expect.any(Object) as unknown],
      UUID: "com.liquideck.plugin.key",
    });
    expect(page.Controllers[0]?.Actions?.["0,0"]).toBeDefined();
  });

  it("refuses a flow on a dial the target device lacks", () => {
    expect(() => profileFiles({ ...withDial, device: STREAM_DECK_MOBILE })).toThrow(RangeError);
  });
});

describe("profileFiles with a flow on keys", () => {
  const flow = defineFlow({ initialState: 0, onEvent: (n) => n, surface: () => ({}) });
  const onKeys: ProfileOptions = {
    ...options,
    layout: {
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: { row: 1, column: 5 }, button }],
      flows: [{ flow, home: { row: 1, column: 3 }, region: { from: { row: 1, column: 4 }, to: { row: 1, column: 6 } }, actions: {} }],
    },
    uuid: fixedUuids(),
  };

  it("places the action on the home key and every region slot, the key under the region once", () => {
    const page = json(profileFiles(onKeys), `${PAGE_DIR}/manifest.json`) as {
      Controllers: { Type: string; Actions: Record<string, Record<string, unknown>> | null }[];
    };
    // `"column,row"`: home at column 3, region columns 4 to 6, all on row 1.
    expect(Object.keys(page.Controllers[0]?.Actions ?? {}).sort()).toEqual(["3,1", "4,1", "5,1", "6,1"]);
    expect(page.Controllers[1]?.Actions).toBeNull();
  });

  it("refuses a region outside the target device's key grid", () => {
    expect(() => profileFiles({ ...onKeys, device: STREAM_DECK_MOBILE })).toThrow(RangeError);
  });
});
