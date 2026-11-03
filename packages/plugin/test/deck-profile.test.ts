/**
 * The profile generator writes the `.streamDeckProfile` format a Stream Deck
 * app 7.6 export has, as recorded in `findings/05-generated-profile.md`,
 * with one page per page of the deck and the plugin's action at every key
 * and, when the deck draws on the strip, every dial, each carrying its
 * page's name in its settings. The expected values below are written from
 * that note and the surface contract, not read back from the generator.
 *
 * @see ../../../findings/05-generated-profile.md
 */
import { STREAM_DECK_PLUS_XL, deviceFacts } from "@liquideck/core";
import { at, defineDeck, describeDeck, dial, key, page, stripLayer } from "@liquideck/core/next";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { deckProfileFiles, generateDeckProfile } from "../src/deck-profile.js";
import type { DeckProfileOptions } from "../src/deck-profile.js";

/** A UUID source that hands out a fixed sequence, so paths are predictable. */
function fixedUuids(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `${String(n).padStart(8, "0")}-aaaa-bbbb-cccc-dddddddddddd`;
  };
}

const blank = () => key({ show: () => null });

const twoPages = defineDeck({ device: "stream-deck-plus-xl", pages: [page("work", []), page("home", [])] });
const withDial = defineDeck({ device: "stream-deck-plus-xl", pages: [page("p", [])], dials: { 3: dial({ slice: () => null }) } });
const withLayer = defineDeck({ device: "stream-deck-plus-xl", pages: [page("p", [])], strip: stripLayer({ draw: () => null }) });

const plugin = { uuid: "com.liquideck.plugin", name: "LiquiDeck", version: "0.0.0.0", actionUuid: "com.liquideck.plugin.key", actionName: "Key" };

const options = (deck: Parameters<typeof describeDeck>[0]): DeckProfileOptions => ({ deck: describeDeck(deck), name: "Sample deck", plugin, uuid: fixedUuids() });

const PROFILE_DIR = "Profiles/00000001-AAAA-BBBB-CCCC-DDDDDDDDDDDD.sdProfile";
const pageDir = (n: number) => `${PROFILE_DIR}/Profiles/${String(n).padStart(8, "0")}-AAAA-BBBB-CCCC-DDDDDDDDDDDD`;

/** A file from the generated profile, parsed. */
function json(files: ReadonlyMap<string, string>, path: string): unknown {
  const text = files.get(path);
  expect(text, `${path} is in the profile`).toBeDefined();
  return JSON.parse(text ?? "") as unknown;
}

interface PageManifest {
  readonly Controllers: readonly { readonly Type: string; readonly Actions: Record<string, { readonly ActionID: string; readonly Settings: unknown; readonly UUID: string; readonly Plugin: unknown }> | null }[];
}

describe("deckProfileFiles", () => {
  const files = deckProfileFiles(options(twoPages));

  it("lays out package.json beside one upper-case .sdProfile tree with one page per page of the deck and a default page", () => {
    // The profile takes the first id, then one per page in the deck's order, then the default page.
    expect([...files.keys()].sort()).toEqual(
      ["package.json", `${PROFILE_DIR}/manifest.json`, `${pageDir(2)}/manifest.json`, `${pageDir(3)}/manifest.json`, `${pageDir(4)}/manifest.json`].sort(),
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

  it("writes the profile manifest naming the profile, with the pages in the deck's order and a blank default page", () => {
    expect(json(files, `${PROFILE_DIR}/manifest.json`)).toEqual({
      Device: { Model: "20GBX9901" },
      Name: "Sample deck",
      Pages: {
        Current: "00000000-0000-0000-0000-000000000000",
        Default: "00000004-aaaa-bbbb-cccc-dddddddddddd",
        Pages: ["00000002-aaaa-bbbb-cccc-dddddddddddd", "00000003-aaaa-bbbb-cccc-dddddddddddd"],
      },
      Version: "3.0",
    });
  });

  it("places the plugin's action at every key of the grid on each page, carrying the page's name in its settings, and on no dial for a deck without a strip", () => {
    const { keys } = deviceFacts(STREAM_DECK_PLUS_XL);
    for (const [index, name] of [[2, "work"], [3, "home"]] as const) {
      const manifest = json(files, `${pageDir(index)}/manifest.json`) as PageManifest;
      const keypad = manifest.Controllers.find((controller) => controller.Type === "Keypad");
      const encoder = manifest.Controllers.find((controller) => controller.Type === "Encoder");
      expect(Object.keys(keypad?.Actions ?? {})).toHaveLength(keys.rows * keys.columns);
      expect(keypad?.Actions?.["8,3"]).toMatchObject({ UUID: "com.liquideck.plugin.key", Settings: { page: name }, Plugin: { UUID: "com.liquideck.plugin", Version: "0.0.0.0" } });
      expect(encoder?.Actions).toBeNull();
    }
  });

  it("places the action on every dial when the deck places one dial, or a strip layer", () => {
    for (const deck of [withDial, withLayer]) {
      const manifest = json(deckProfileFiles(options(deck)), `${pageDir(2)}/manifest.json`) as PageManifest;
      const encoder = manifest.Controllers.find((controller) => controller.Type === "Encoder");
      expect(Object.keys(encoder?.Actions ?? {}).sort()).toEqual(["0,0", "1,0", "2,0", "3,0", "4,0", "5,0"]);
      expect(encoder?.Actions?.["5,0"]).toMatchObject({ Settings: { page: "p" } });
    }
  });

  it("leaves the default page blank", () => {
    expect(json(files, `${pageDir(4)}/manifest.json`)).toEqual({
      Controllers: [
        { Type: "Keypad", Actions: null },
        { Type: "Encoder", Actions: null },
      ],
      Icon: "",
      Name: "",
    });
  });

  it("gives every placement its own lower-case ActionID", () => {
    const manifest = json(files, `${pageDir(2)}/manifest.json`) as PageManifest;
    const ids = Object.values(manifest.Controllers[0]?.Actions ?? {}).map((action) => action.ActionID);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id === id.toLowerCase())).toBe(true);
  });
});

describe("generateDeckProfile", () => {
  it("zips the same files, byte for byte", () => {
    const files = deckProfileFiles(options(twoPages));
    const zipped = unzipSync(generateDeckProfile(options(twoPages)));
    expect(Object.keys(zipped).sort()).toEqual([...files.keys()].sort());
    for (const [path, text] of files) {
      expect(new TextDecoder().decode(zipped[path])).toBe(text);
    }
  });

  it("places a deck with one empty page: a blank deck still takes the whole device", () => {
    const files = deckProfileFiles(options(defineDeck({ device: "stream-deck-plus-xl", pages: [page("p", [at(0, 0, blank())])] })));
    expect(files.size).toBe(4);
  });
});
