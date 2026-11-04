/**
 * `openUrl` and `openApp` on the live world: what they hand macOS's `open`,
 * what they refuse before it runs, and how a failure reaches the deck's
 * log. `node:child_process` is stood in for, so nothing is opened; each
 * test asserts the program, the arguments and the options the run passed.
 *
 * @see https://ss64.com/mac/open.html `open [-b bundle_identifier] [file | URL]`
 * @see https://url.spec.whatwg.org/#concept-basic-url-parser how a URL is parsed and serialised
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { key, liveWorld, mountDeck, openApp, openUrl, type Do } from "../../src/index.js";
import { MONDAY, flush, label, oneKey, tap } from "./helpers.js";

/** What a stood-in `execFile` is called back with: an error or none, and what `open` wrote. */
type Callback = (error: Error | null, stdout: string, stderr: string) => void;

const execFile = vi.hoisted(() => vi.fn<(file: string, args: readonly string[], options: { readonly signal?: AbortSignal; readonly shell?: unknown }, callback: Callback) => void>());
vi.mock("node:child_process", () => ({ execFile }));

afterEach(() => {
  execFile.mockReset();
});

/** `open` exits 0 having written nothing. */
const opens = () => {
  execFile.mockImplementation((_file, _args, _options, callback) => {
    callback(null, "", "");
  });
};

/** Tap a key firing `effect` on a deck mounted on the live world, and return what the deck logged. */
async function tapLive(effect: Do): Promise<readonly string[]> {
  const logged: string[] = [];
  const running = mountDeck(oneKey(key({ show: () => label("go"), tap: effect })), { at: MONDAY, world: liveWorld(), log: (line) => logged.push(line) });
  tap(running, 0, 0);
  // The run imports child_process, then waits on `open`'s callback.
  for (let i = 0; i < 3; i += 1) await flush();
  return logged;
}

describe("openUrl", () => {
  it("hands /usr/bin/open the URL as its one argument, with no shell, and the run's abort signal", async () => {
    opens();
    expect(await tapLive(openUrl("omnifocus:///forecast"))).toEqual([]);
    expect(execFile).toHaveBeenCalledTimes(1);
    const [file, args, options] = execFile.mock.calls[0] ?? [];
    expect(file).toBe("/usr/bin/open");
    expect(args).toEqual(["omnifocus:///forecast"]);
    expect(options?.shell).toBeUndefined();
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("keeps a value from data with shell syntax in it inside the one URL argument", async () => {
    opens();
    await tapLive(openUrl("x-test:$(touch%20/tmp/owned);echo"));
    expect(execFile.mock.calls[0]?.[1]).toEqual(["x-test:$(touch%20/tmp/owned);echo"]);
  });

  it("opens the URL as parsed, so a space in the path is sent as %20", async () => {
    opens();
    await tapLive(openUrl("omnifocus:///perspective/Due Soon"));
    expect(execFile.mock.calls[0]?.[1]).toEqual(["omnifocus:///perspective/Due%20Soon"]);
  });

  it.each([
    ["an option of open's", "-a Calculator"],
    ["a bare word", "omnifocus"],
    ["a path", "/Applications/Calculator.app"],
    ["the empty string", ""],
  ])("refuses %s, which is not a URL with a scheme, without running open, and the deck logs it", async (_what, url) => {
    const logged = await tapLive(openUrl(url));
    expect(execFile).not.toHaveBeenCalled();
    expect(logged).toEqual([`openUrl failed: ${JSON.stringify(url)} is not a URL with a scheme, such as "omnifocus:///forecast".`]);
  });

  it("refuses a value that is not a URL in the same words where URL.parse does not exist, as in an older browser (PR #186 review)", async () => {
    vi.stubGlobal("URL", Object.assign(class extends URL {}, { parse: undefined }));
    try {
      const logged = await tapLive(openUrl("-a Calculator"));
      expect(execFile).not.toHaveBeenCalled();
      expect(logged).toEqual(['openUrl failed: "-a Calculator" is not a URL with a scheme, such as "omnifocus:///forecast".']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("refuses a file URL, since opening a file could run it", async () => {
    const logged = await tapLive(openUrl("file:///Users/someone/run-me.command"));
    expect(execFile).not.toHaveBeenCalled();
    expect(logged).toEqual(['openUrl failed: "file:///Users/someone/run-me.command" is a file URL; opening a file could run it, so openUrl opens no file.']);
  });

  it("fails, and the deck logs what macOS said, when no app opens the URL", async () => {
    execFile.mockImplementation((_file, _args, _options, callback) => {
      callback(new Error("Command failed: /usr/bin/open nothing-handles-this:x"), "", "No application knows how to open URL nothing-handles-this:x.\n");
    });
    expect(await tapLive(openUrl("nothing-handles-this:x"))).toEqual(["openUrl failed: macOS could not open nothing-handles-this:x: No application knows how to open URL nothing-handles-this:x."]);
  });

  it("logs the process's own error when open said nothing", async () => {
    execFile.mockImplementation((_file, _args, _options, callback) => {
      callback(new Error("spawn /usr/bin/open ENOENT"), "", "");
    });
    expect(await tapLive(openUrl("https://example.com/"))).toEqual(["openUrl failed: macOS could not open https://example.com/: spawn /usr/bin/open ENOENT"]);
  });
});

describe("openApp", () => {
  it("hands /usr/bin/open -b and the bundle id as two arguments, with no shell", async () => {
    opens();
    expect(await tapLive(openApp("com.omnigroup.OmniFocus4"))).toEqual([]);
    const [file, args, options] = execFile.mock.calls[0] ?? [];
    expect(file).toBe("/usr/bin/open");
    expect(args).toEqual(["-b", "com.omnigroup.OmniFocus4"]);
    expect(options?.shell).toBeUndefined();
  });

  it.each([
    ["an option of open's", "-a"],
    ["shell syntax", "com.example.app; rm -rf ~"],
    ["one label", "OmniFocus"],
    ["a label starting with a hyphen", "com.-example.app"],
    ["the empty string", ""],
  ])("refuses %s, which is not a bundle id, without running open, and the deck logs it", async (_what, bundleId) => {
    const logged = await tapLive(openApp(bundleId));
    expect(execFile).not.toHaveBeenCalled();
    expect(logged).toEqual([`openApp failed: ${JSON.stringify(bundleId)} is not a bundle id, such as "com.omnigroup.OmniFocus4".`]);
  });

  it("fails, and the deck logs what macOS said, when no installed app has the id", async () => {
    execFile.mockImplementation((_file, _args, _options, callback) => {
      callback(new Error("Command failed"), "", "Unable to find application with bundle identifier com.example.missing\n");
    });
    expect(await tapLive(openApp("com.example.missing"))).toEqual(["openApp failed: macOS could not open com.example.missing: Unable to find application with bundle identifier com.example.missing"]);
  });
});
