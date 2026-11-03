/**
 * The check on the v2 deck-kit's two arms.
 *
 * Usage: `node deck-kit-next/check.ts [jsx|objects]`. With no argument both
 * arms are checked. It prints one line per finding and exits non-zero on any.
 *
 * What it proves, offline:
 *
 * 1. **Fresh.** Each arm on disk is exactly what `generate.ts` makes from
 *    `shared/`, so no arm was edited by hand and the two cannot drift.
 * 2. **Only the frame form differs.** Before they are rendered, the arms
 *    share one prose:
 *    - the template holds no hand-written code block, only quoted examples
 *      and shell commands;
 *    - a frame-free example file is shared, and draws nothing;
 *    - each example that draws exists in both arms, with the same comments,
 *      and only the JSX arm's has JSX.
 * 3. **A plugin.** Each arm passes the structural checks `deck-kit/` passes
 *    (`scripts/deck-kit/deck-kit.ts`): the manifest, every agent's and
 *    skill's frontmatter, the reader's read-only tools, and every relative
 *    link and `${CLAUDE_PLUGIN_ROOT}` path.
 * 4. **The roles' layers.** The designer and the curator each name the
 *    places of a v2 project they own and the ones they never touch, as the
 *    model assigns them.
 * 5. **The examples type-check** against the v2 contract the tsconfigs map
 *    `@liquideck/core/next` to. Where that contract is not on disk, this is
 *    reported as a skip, never as a pass.
 *
 * `claude plugin validate --strict` is run on each arm when the `claude`
 * command is present, and reported as a skip when it is not.
 */
import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { promisify } from "node:util";
import {
  NEVER_HEADING,
  OWNS_HEADING,
  READER,
  checkAgent,
  checkManifest,
  checkReaderTools,
  checkReferences,
  checkSkill,
  onPath,
  parseFrontmatter,
  type Finding,
} from "../scripts/deck-kit/deck-kit.ts";
import { ARMS, HERE, exampleProject, renderArm, type Arm } from "./generate.ts";

const run = promisify(execFile);

/** The workspace root. */
const ROOT = join(HERE, "..");

/** The places of a v2 user project, as `the-model` lays them out. */
export const V2_PLACES = ["src/sources/", "src/state/", "src/keys/", "src/roles.ts", "src/style.ts", "src/deck.ts"] as const;

/** Which role owns which places in a v2 project; each role never touches the rest. */
export const V2_ROLES: readonly { readonly name: string; readonly owns: readonly (typeof V2_PLACES)[number][] }[] = [
  { name: "designer", owns: ["src/state/", "src/keys/", "src/roles.ts", "src/style.ts", "src/deck.ts"] },
  { name: "curator", owns: ["src/sources/"] },
];

/** The plugin directory name the structural checks expect; each arm is checked as if it sat there. */
const AS_PLUGIN = "deck-kit";

/** Every file under a directory, relative to it, with `/` separators. */
async function filesUnder(dir: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else found.push(relative(dir, path).split(sep).join("/"));
    }
  }
  await walk(dir).catch(() => undefined);
  return found.sort();
}

/** 1. The arm on disk is what the generator makes. */
async function checkFresh(arm: Arm): Promise<Finding[]> {
  const expected = await renderArm(arm);
  const dir = join(HERE, arm);
  const onDisk = await filesUnder(dir);
  const findings: Finding[] = [];
  for (const path of onDisk) {
    const want = expected.get(path);
    if (want === undefined) findings.push({ file: `deck-kit-next/${arm}/${path}`, problem: "not made by generate.ts; run `node deck-kit-next/generate.ts`" });
    else if ((await readFile(join(dir, path), "utf8")) !== want) findings.push({ file: `deck-kit-next/${arm}/${path}`, problem: "differs from what generate.ts makes; run `node deck-kit-next/generate.ts`" });
  }
  for (const path of expected.keys()) {
    if (!onDisk.includes(path)) findings.push({ file: `deck-kit-next/${arm}/${path}`, problem: "missing; run `node deck-kit-next/generate.ts`" });
  }
  return findings;
}

/** A frame in a file: JSX, a framework part called, or an SVG node literal. A `<` straight after a name is a type argument. */
const DRAWS = /(?<![\w$.\]])<[A-Za-z][\w.]*[\s/>]|\b(?:Ring|Icon|Words|Lines|Animate|Breathe)\(\{|type: "(?:g|rect|circle|ellipse|line|path|polygon|text|tspan|defs|linearGradient|radialGradient|stop|clipPath|animate)"/;

/** A JSX element: an opening or closing tag. A `<` straight after a name is a type argument, never a tag. */
const JSX = /(?<![\w$.\]])<\/?[A-Za-z][\w.]*(?:\s[^<>]*)?\/?>/;

/** A file's comments, in order: what must read the same in both arms. */
const commentsOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("/**") || line.startsWith("*") || line.startsWith("//"));

/** Code with its comments and strings left out, so a word in either is not taken for a frame. */
const codeOf = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .replace(/"(?:[^"\\\n]|\\.)*"/g, '""');

/** 2. Before rendering, the arms share their prose; only examples that draw differ, and only in form. */
async function checkSharedProse(): Promise<Finding[]> {
  const findings: Finding[] = [];
  const template = join(HERE, "shared", "plugin");
  for (const path of await filesUnder(template)) {
    if (!path.endsWith(".md")) continue;
    const text = await readFile(join(template, path), "utf8");
    for (const match of text.matchAll(/^```(\S*)/gm)) {
      if (match[1] !== "bash" && match[1] !== "") findings.push({ file: `deck-kit-next/shared/plugin/${path}`, problem: `a hand-written \`\`\`${match[1] ?? ""} block; quote a type-checked example with <!-- example: … --> instead` });
    }
  }
  for (const path of await filesUnder(join(HERE, "shared", "examples", "common"))) {
    const text = await readFile(join(HERE, "shared", "examples", "common", path), "utf8");
    if (DRAWS.test(codeOf(text)) || path.endsWith(".tsx")) findings.push({ file: `deck-kit-next/shared/examples/common/${path}`, problem: "a shared file draws; move it to jsx/ and objects/" });
  }
  const [jsx, objects] = await Promise.all([exampleProject("jsx"), exampleProject("objects")]);
  for (const [stem, file] of jsx) {
    const other = objects.get(stem);
    if (other === undefined) {
      findings.push({ file: `deck-kit-next/shared/examples/jsx/${file.path}`, problem: "has no counterpart in objects/" });
      continue;
    }
    if (file.text === other.text) continue;
    if (commentsOf(file.text).join("\n") !== commentsOf(other.text).join("\n")) findings.push({ file: `deck-kit-next/shared/examples/objects/${other.path}`, problem: `its comments differ from ${file.path}'s; the arms differ only in frame form` });
    if (JSX.test(codeOf(other.text))) findings.push({ file: `deck-kit-next/shared/examples/objects/${other.path}`, problem: "has JSX" });
    if (!file.path.endsWith(".tsx")) findings.push({ file: `deck-kit-next/shared/examples/jsx/${file.path}`, problem: "draws, so it is a .tsx file in the JSX arm" });
  }
  for (const [stem, file] of objects) {
    if (!jsx.has(stem)) findings.push({ file: `deck-kit-next/shared/examples/objects/${file.path}`, problem: "has no counterpart in jsx/" });
  }
  return findings;
}

/** The text of one `## ` section of a body. */
function section(body: string, heading: string): string | undefined {
  const lines = body.split("\n");
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

/** 3 and 4. The arm as a plugin, and each role's places. */
async function checkPluginShape(arm: Arm): Promise<Finding[]> {
  const dir = join(HERE, arm);
  const paths = await filesUnder(dir);
  const label = (file: string) => file.replace(new RegExp(`^${AS_PLUGIN}/`), `deck-kit-next/${arm}/`);
  const findings: Finding[] = [];

  findings.push(...checkManifest(await readFile(join(dir, ".claude-plugin", "plugin.json"), "utf8").catch(() => undefined), `deck-kit-next/${arm}/.claude-plugin/plugin.json`));

  const markdown = new Map<string, string>();
  for (const path of paths.filter((each) => each.endsWith(".md"))) markdown.set(`${AS_PLUGIN}/${path}`, await readFile(join(dir, path), "utf8"));

  const agents = [...markdown].filter(([path]) => path.startsWith(`${AS_PLUGIN}/agents/`));
  for (const [path, text] of agents) findings.push(...checkAgent(path, text));
  const skills = new Set(paths.filter((path) => path.startsWith("skills/")).map((path) => path.split("/").slice(0, 2).join("/")));
  for (const skill of skills) findings.push(...checkSkill(`${AS_PLUGIN}/${skill}`, markdown.get(`${AS_PLUGIN}/${skill}/SKILL.md`)));

  const reader = markdown.get(`${AS_PLUGIN}/agents/${READER}.md`);
  const readerFields = reader === undefined ? undefined : parseFrontmatter(reader)?.fields;
  if (readerFields === undefined) findings.push({ file: `${AS_PLUGIN}/agents/${READER}.md`, problem: "the reader is missing or has no frontmatter" });
  else findings.push(...checkReaderTools(`${AS_PLUGIN}/agents/${READER}.md`, readerFields));

  const exists = new Set<string>([AS_PLUGIN]);
  for (const path of paths) {
    const parts = path.split("/");
    for (let depth = 1; depth <= parts.length; depth += 1) exists.add(`${AS_PLUGIN}/${parts.slice(0, depth).join("/")}`);
  }
  findings.push(...checkReferences(markdown, (path) => exists.has(path)));

  for (const role of V2_ROLES) {
    const file = `${AS_PLUGIN}/agents/${role.name}.md`;
    const body = parseFrontmatter(markdown.get(file) ?? "")?.body;
    const owns = body === undefined ? undefined : section(body, OWNS_HEADING);
    const never = body === undefined ? undefined : section(body, NEVER_HEADING);
    if (owns === undefined || never === undefined) {
      findings.push({ file, problem: `needs both \`${OWNS_HEADING}\` and \`${NEVER_HEADING}\`` });
      continue;
    }
    for (const place of V2_PLACES) {
      const mine = role.owns.includes(place);
      if (mine && (!owns.includes(place) || never.includes(place))) findings.push({ file, problem: `${place} is the ${role.name}'s, so it is named under \`${OWNS_HEADING}\` only` });
      if (!mine && (!never.includes(place) || owns.includes(place))) findings.push({ file, problem: `${place} is not the ${role.name}'s, so it is named under \`${NEVER_HEADING}\` only` });
    }
  }
  return findings.map((finding) => ({ ...finding, file: label(finding.file) }));
}

/** What a step that may not run came to. */
type Verdict = { readonly status: "ok" | "skipped"; readonly detail: string } | { readonly status: "failed"; readonly detail: string };

/** The output a failed child process printed. */
function outputOf(error: unknown): string {
  if (typeof error !== "object" || error === null) return String(error);
  const { stdout, stderr } = error as { readonly stdout?: unknown; readonly stderr?: unknown };
  return `${typeof stdout === "string" ? stdout : ""}${typeof stderr === "string" ? stderr : ""}`.trim();
}

/** 5. The arm's examples type-check against the contract its tsconfig maps to. */
async function typeCheck(arm: Arm): Promise<Verdict> {
  const tsconfig = join(HERE, "shared", "examples", `tsconfig.${arm}.json`);
  const config = JSON.parse(await readFile(tsconfig, "utf8")) as { readonly compilerOptions?: { readonly paths?: Readonly<Record<string, readonly string[]>> } };
  const contract = config.compilerOptions?.paths?.["@liquideck/core/next"]?.[0];
  if (contract === undefined || !(await stat(contract).then(() => true, () => false))) {
    return { status: "skipped", detail: `the v2 contract (${contract ?? "no path"}) is not on disk; the ${arm} examples were not type-checked` };
  }
  try {
    await run(join(ROOT, "node_modules", ".bin", "tsc"), ["-p", tsconfig], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    return { status: "ok", detail: `the ${arm} examples type-check against ${contract}` };
  } catch (error: unknown) {
    return { status: "failed", detail: `the ${arm} examples do not type-check:\n${outputOf(error)}` };
  }
}

/** The official validator on one arm, when `claude` is present. */
async function officialValidation(arm: Arm): Promise<Verdict> {
  if (!(await onPath("claude"))) return { status: "skipped", detail: "the `claude` command is not on the PATH; `claude plugin validate --strict` was not run" };
  try {
    await run("claude", ["plugin", "validate", "--strict", join(HERE, arm)], { cwd: ROOT, encoding: "utf8", timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    return { status: "ok", detail: `claude plugin validate --strict passed on deck-kit-next/${arm}` };
  } catch (error: unknown) {
    return { status: "failed", detail: `claude plugin validate --strict deck-kit-next/${arm}:\n${outputOf(error)}` };
  }
}

const requested = process.argv[2];
if (requested !== undefined && !(ARMS as readonly string[]).includes(requested)) {
  console.error(`deck-kit-next: no arm "${requested}"; the arms are ${ARMS.join(" and ")}`);
  process.exit(2);
}
const arms = ARMS.filter((arm) => requested === undefined || arm === requested);

const findings: Finding[] = [...(await checkSharedProse())];
const verdicts: Verdict[] = [];
for (const arm of arms) {
  findings.push(...(await checkFresh(arm)), ...(await checkPluginShape(arm)));
  verdicts.push(await typeCheck(arm), await officialValidation(arm));
}

for (const finding of findings) console.log(`deck-kit-next: ${finding.file}: ${finding.problem}`);
for (const verdict of verdicts) console.log(`deck-kit-next: ${verdict.status === "failed" ? "FAILED" : verdict.status}: ${verdict.detail}`);

const failed = findings.length + verdicts.filter((verdict) => verdict.status === "failed").length;
if (failed === 0) {
  const skipped = verdicts.some((verdict) => verdict.status === "skipped") ? " (with skips, see above)" : "";
  console.log(`deck-kit-next: ${arms.join(" and ")} sound${skipped}.`);
} else {
  console.error(`deck-kit-next: ${String(failed)} problem(s).`);
  process.exitCode = 1;
}
