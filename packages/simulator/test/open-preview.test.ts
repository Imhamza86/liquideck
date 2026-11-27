/** The desktop launch must use a private pipe, never command-line arguments. */

import { text } from "node:stream/consumers";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

import { afterEach, expect, it, vi } from "vitest";

import { openPreview } from "../src/open-preview.js";

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn }));

afterEach(() => {
  spawn.mockReset();
  vi.unstubAllEnvs();
});

it("delivers the URL on stdin without putting the credential in any spawn parameter", async () => {
  vi.stubEnv("BROWSER", "");
  const credential = "synthetic-preview-credential";
  const url = new URL(`http://127.0.0.1:4567/#preview=${credential}`);
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough() });
  spawn.mockReturnValue(child);

  const opened = openPreview(url);
  expect(await text(child.stdin)).toBe(url.href);
  child.emit("close", 0);
  await opened;

  expect(spawn).toHaveBeenCalledOnce();
  expect(JSON.stringify(spawn.mock.calls)).not.toContain(credential);
});

it("honors the headless browser setting", async () => {
  vi.stubEnv("BROWSER", "none");
  await openPreview(new URL("http://127.0.0.1:4567/"));
  expect(spawn).not.toHaveBeenCalled();
});
