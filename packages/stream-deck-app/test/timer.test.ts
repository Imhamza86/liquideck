/** The shared native default cannot be redirected by a consumer at runtime. */
import { expect, it } from "vitest";

import { nativeTimer } from "../src/index.js";

it.each(["now", "schedule"] as const)("rejects replacement of nativeTimer.%s", (member) => {
  const original = nativeTimer[member];
  try {
    const replacement = () => { throw new Error("A consumer must not replace the shared timer"); };
    expect(Reflect.set(nativeTimer, member, replacement)).toBe(false);
    expect(nativeTimer[member]).toBe(original);
  } finally {
    // Restore a writable implementation too, so a failing regression cannot
    // redirect other tests that use the same default in this process.
    Reflect.set(nativeTimer, member, original);
  }
});
