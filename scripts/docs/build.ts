/**
 * API Documenter's normal Markdown command with case-safe filename components.
 *
 * The installed renderer uses one exported utility for both page paths and every
 * link. Its page hook cannot change paths, and its filename methods are private.
 * Wrap that utility only for this command's lifetime: the renderer still owns
 * model loading, inherited docs, symbol resolution, content and output cleanup.
 * No model, installed module file or rendered Markdown is rewritten.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { ApiDocumenterCommandLine } from "@microsoft/api-documenter/lib/cli/ApiDocumenterCommandLine";
import { Utilities } from "@microsoft/api-documenter/lib/utils/Utilities";

/** Only names and containment are needed from Extractor's serialized API model. */
interface IModelItem {
  readonly name?: string;
  readonly members?: readonly IModelItem[];
}

/** The same built-model directory consumed by the repository's docs command. */
const inputFolder = "temp/api";
/** Generated reference pages are disposable and never part of package source. */
const outputFolder = "docs/api";
/** Preserve the installed sanitizer for every name outside a case-collision group. */
const originalFilenameUtility = Utilities.getSafeFilenameForName.bind(Utilities);
/** Exact spellings that are ambiguous after case folding within a single container. */
const ambiguousNames = new Set<string>();

/**
 * Discover case-only siblings, including same-kind exports and arbitrary group
 * sizes. Overloads of one spelling are one identity here; Documenter continues
 * to own their normal overload suffixes. Descendants inherit their parent's
 * encoded component through the renderer's ordinary hierarchy traversal.
 */
function collectCollisions(item: IModelItem): void {
  const groups = new Map<string, Set<string>>();
  for (const member of item.members ?? []) {
    if (member.name !== undefined) {
      const folded = member.name.toLowerCase();
      const group = groups.get(folded) ?? new Set<string>();
      group.add(member.name);
      groups.set(folded, group);
    }
    collectCollisions(member);
  }
  for (const group of groups.values()) {
    if (group.size > 1) {
      for (const name of group) { ambiguousNames.add(name); }
    }
  }
}

for (const file of readdirSync(inputFolder).sort()) {
  if (/\.api\.json$/i.test(file)) {
    // These files are produced by the installed Extractor, not an external input
    // protocol. Only its documented name/members containment is consumed here.
    const model = JSON.parse(readFileSync(join(inputFolder, file), "utf8")) as IModelItem;
    collectCollisions(model);
  }
}

/**
 * Keep readable base names and add the exact spelling as UTF-8 hex. This is
 * injective even for two functions or interfaces of the same kind, independent
 * of traversal order. A hyphenated suffix cannot be an exported TS identifier.
 * Every use of an ambiguous spelling receives the same component, including
 * members in other containers; this utility has no container parameter.
 */
function caseSafeFilename(name: string): string {
  const base = originalFilenameUtility(name);
  return ambiguousNames.has(name) ? `${base}--case-${Buffer.from(name, "utf8").toString("hex")}` : base;
}

Utilities.getSafeFilenameForName = caseSafeFilename;
try {
  const parser = new ApiDocumenterCommandLine();
  await parser.executeAsync(["markdown", "--input-folder", inputFolder, "--output-folder", outputFolder]);
} finally {
  // Leave the dependency's in-memory utility intact for any later consumer.
  Utilities.getSafeFilenameForName = originalFilenameUtility;
}
