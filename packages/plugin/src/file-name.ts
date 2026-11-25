/**
 * A user-chosen name reduced to a file name. The packer names the profile it
 * saves inside the plugin with it. Kept data uses an exact-name encoding;
 * this reduction identifies old data requiring manual recovery. The worker
 * must not pull in the packer to locate it.
 */

/**
 * A file name made from a name: every run of characters other than letters,
 * digits, `.`, `_`, `(`, `)`, space and `-` becomes `-`, surrounding spaces
 * are trimmed, and an empty result becomes `liquideck`.
 *
 * @param name - The name, such as a profile name.
 * @returns A name safe as one path segment's file name, for example
 * `-scope-deck` for `@scope/deck`.
 */
export function safeFileName(name: string): string {
  const safe = name.replaceAll(/[^A-Za-z0-9._() -]+/g, "-").trim();
  return safe === "" ? "liquideck" : safe;
}
