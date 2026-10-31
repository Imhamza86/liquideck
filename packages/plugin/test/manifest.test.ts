/**
 * The manifest's version comes from the package, in the four-part form the
 * Stream Deck app requires, and the manifest names the images the pack step
 * writes.
 *
 * @see https://docs.elgato.com/streamdeck/sdk/references/manifest
 */
import { describe, expect, it } from "vitest";

import { IMAGES, KEY_ACTION_UUID, PLUGIN_UUID, buildManifest, manifestVersion } from "../src/manifest.js";

describe("manifestVersion", () => {
  it("appends a zero build number to a three-part version", () => {
    expect(manifestVersion("0.0.0")).toBe("0.0.0.0");
    expect(manifestVersion("1.12.3")).toBe("1.12.3.0");
  });

  it("drops a prerelease suffix", () => {
    expect(manifestVersion("0.4.0-next.2")).toBe("0.4.0.0");
  });

  it("rejects anything that is not a three-part version", () => {
    expect(() => manifestVersion("1.0")).toThrow();
    expect(() => manifestVersion("1.0.0.0")).toThrow();
    expect(() => manifestVersion("v1.0.0")).toThrow();
    expect(() => manifestVersion("1.01.0")).toThrow();
  });
});

describe("buildManifest", () => {
  const manifest = buildManifest("0.0.0.0");

  it("identifies the plugin and its one key action in reverse-DNS form", () => {
    expect(PLUGIN_UUID).toMatch(/^([a-z0-9-]+)(\.[a-z0-9-]+)+$/);
    expect(KEY_ACTION_UUID).toBe(`${PLUGIN_UUID}.key`);
    expect(manifest.UUID).toBe(PLUGIN_UUID);
    expect(manifest.Actions.map((action) => action.UUID)).toEqual([KEY_ACTION_UUID]);
  });

  it("names images without extensions", () => {
    for (const image of [manifest.Icon, manifest.CategoryIcon, ...manifest.Actions.map((action) => action.Icon)]) {
      expect(image).not.toMatch(/\.(png|svg)$/i);
    }
    expect(manifest.Icon).toBe(IMAGES.plugin);
  });

  it("runs on the app's Node 24 from bin/plugin.js", () => {
    expect(manifest.Nodejs).toEqual({ Version: "24" });
    expect(manifest.CodePath).toBe("bin/plugin.js");
  });
});
