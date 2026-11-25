/**
 * Finds recognizable references to Stream Deck app storage in package source.
 * Literal path separators and adjacent quoted path arguments cover ordinary
 * path strings and path.join calls, including arguments on separate lines.
 * Versioned profile names are distinctive on their own; an unversioned
 * Profiles segment requires at least two parent segments to avoid flagging
 * ordinary local profile paths. Dynamic or deliberately obfuscated paths
 * cannot be resolved by this text check.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";

// A separator can be part of a path literal or separate literal arguments.
const separator = String.raw`(?:[/\\]|["'\x60]\s*,\s*["'\x60])`;
const patterns = [
  new RegExp(String.raw`Application Support${separator}com\.elgato\.StreamDeck`, "gi"),
  /ProfilesV[23]\b/g,
  new RegExp(String.raw`(?:\.\.${separator}){2,}Profiles\b`, "g"),
];

/** Return one actionable diagnostic per source line containing a reference. */
export function storageReferences(file: string, contents: string): string[] {
  const lines = new Set<number>();
  for (const pattern of patterns) {
    for (const match of contents.matchAll(pattern)) {
      lines.add(contents.slice(0, match.index).split("\n").length);
    }
  }
  return [...lines].sort((a, b) => a - b).map((line) => `${file}:${String(line)}: Do not access Stream Deck app storage; communicate with the app only through the SDK.`);
}

/** Enumerate files beneath each package's src directory without following links. */
export async function findSourceFiles(root: string): Promise<string[]> {
  const packages = join(root, "packages");
  const files: string[] = [];
  async function visit(dir: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile()) files.push(path);
    }
  }
  for (const entry of await readdir(packages, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(packages, entry.name);
    const children = await readdir(dir, { withFileTypes: true });
    if (children.some((child) => child.name === "src" && child.isDirectory())) await visit(join(dir, "src"));
  }
  return files.sort();
}
