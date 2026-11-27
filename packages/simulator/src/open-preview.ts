/** Deliver the launch URL to the current macOS user's default browser. */

import { spawn } from "node:child_process";

/**
 * AppKit hands off the URL to the default browser through Launch Services.
 * The script is constant. Its private input is the pipe from the simulator.
 */
const OPEN_PREVIEW = `
ObjC.import("Foundation");
ObjC.import("AppKit");
const bytes = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
const target = $.NSString.alloc.initWithDataEncoding(bytes, $.NSUTF8StringEncoding);
if (!$.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString(target))) {
  throw new Error("No browser accepted the preview.");
}
`;

/**
 * Open a launch URL without placing its credential in arguments, the
 * environment, a file, or browser-launcher output.
 *
 * @param url - The loopback preview URL with a private fragment.
 * @internal
 */
export async function openPreview(url: URL): Promise<void> {
  if (process.env["BROWSER"] === "none") {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn("/usr/bin/osascript", ["-l", "JavaScript", "-e", OPEN_PREVIEW], { stdio: ["pipe", "ignore", "ignore"] });
    /** Report launch failure without interpolating any of the private input. */
    const failed = (): void => { reject(new Error("Could not open the simulator in the default browser.")); };
    child.on("error", failed);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        failed();
      }
    });
    child.stdin.on("error", failed);
    child.stdin.end(url.href);
  });
}
