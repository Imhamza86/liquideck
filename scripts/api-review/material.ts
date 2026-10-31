/**
 * Command-line entry point that gathers the API review material for one pull
 * request on `mike-north/liquideck` and prints it as Markdown.
 *
 * Usage: `node scripts/api-review/material.ts --pr <number> [--repo owner/name]`
 *
 * Reads the pull request through `gh`, keeps only the diff of committed API
 * reports, and reads the reports and the changed symbols' source files at the
 * pull request's head commit through `git` (fetching the commit first when
 * the local clone lacks it). Prints nothing but a note, and exits 0, when the
 * pull request changes no API report; that is the reviewer's "nothing to
 * review" signal.
 */
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";

import {
  changedReports,
  closedIssue,
  findSymbolSources,
  packageOfReport,
  parseReportDiff,
  renderMaterial,
  type ReviewMaterial,
  type SymbolSource,
} from "./api-review.ts";

/** The subset of `gh pr view --json` this command reads. */
interface PullRequest {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly headRefOid: string;
  readonly files: readonly { readonly path: string }[];
}

/** The subset of `gh issue view --json` this command reads. */
interface Issue {
  readonly number: number;
  readonly title: string;
  readonly body: string;
}

const { values } = parseArgs({
  options: {
    pr: { type: "string" },
    repo: { type: "string", default: "mike-north/liquideck" },
  },
});

if (values.pr === undefined || !/^\d+$/.test(values.pr)) {
  console.error("usage: node scripts/api-review/material.ts --pr <number> [--repo owner/name]");
  process.exit(2);
}
const repo = values.repo;
const prNumber = Number(values.pr);

const run = (command: string, args: readonly string[]): string =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
const gh = (...args: string[]): string => run("gh", [...args, "--repo", repo]);
const git = (...args: string[]): string => run("git", args);

const pr = JSON.parse(gh("pr", "view", String(prNumber), "--json", "number,title,body,headRefOid,files")) as PullRequest;
const reports = changedReports(pr.files.map((file) => file.path));

if (reports.length === 0) {
  console.log(`api-review: #${String(prNumber)} changes no API report; nothing to review.`);
  process.exit(0);
}

try {
  git("cat-file", "-e", `${pr.headRefOid}^{commit}`);
} catch {
  git("fetch", "--quiet", "origin", pr.headRefOid);
}

/** Read one file at the head commit, or `undefined` when it is not there. */
const atHead = (path: string): string | undefined => {
  try {
    return git("show", `${pr.headRefOid}:${path}`);
  } catch {
    return undefined;
  }
};

/** Every path under a directory at the head commit. */
const listAtHead = (directory: string): string[] =>
  git("ls-tree", "-r", "--name-only", pr.headRefOid, "--", directory).split("\n").filter((line) => line !== "");

const fullDiff = gh("pr", "diff", String(prNumber));
const reportDiff = fullDiff
  .split(/^(?=diff --git )/m)
  .filter((section) => reports.some((report) => section.startsWith(`diff --git a/${report} b/${report}`)))
  .join("");

const changes = parseReportDiff(reportDiff);

const sources = new Map<string, SymbolSource | undefined>();
for (const change of changes) {
  const files = new Map<string, string>();
  for (const path of listAtHead(`packages/${change.packageName}/src`).filter((path) => path.endsWith(".ts"))) {
    const contents = atHead(path);
    if (contents !== undefined) {
      files.set(path, contents);
    }
  }
  for (const [name, source] of findSymbolSources(
    files,
    change.symbols.map((symbol) => symbol.name),
  )) {
    sources.set(name, source);
  }
}

const reportsAtHead = new Map<string, string>();
for (const path of listAtHead("packages").filter((path) => changedReports([path]).length === 1)) {
  const contents = atHead(path);
  if (contents !== undefined) {
    reportsAtHead.set(path, contents);
  }
}
for (const report of reports) {
  // A report deleted on the branch is still a change to review; name it.
  if (!reportsAtHead.has(report)) {
    reportsAtHead.set(report, `(deleted on this branch; package ${packageOfReport(report)})`);
  }
}

const ticketNumber = closedIssue(pr.body);
const ticket =
  ticketNumber === undefined
    ? undefined
    : (JSON.parse(gh("issue", "view", String(ticketNumber), "--json", "number,title,body")) as Issue);

const material: ReviewMaterial = {
  pr: pr.number,
  title: pr.title,
  body: pr.body,
  headSha: pr.headRefOid,
  ...(ticket === undefined ? {} : { ticket }),
  reportDiff,
  changes,
  sources,
  reportsAtHead,
};

console.log(renderMaterial(material));
