/**
 * The generator for the two arms of the v2 deck-kit.
 *
 * The validation run gives one model the same deck-kit in two frame forms:
 * `jsx/`, where a picture is written as JSX, and `objects/`, where it is
 * written as node objects and component calls. The prose must be the same in
 * both, so it is written once, in `shared/plugin/`, and each arm is made from
 * it. Nothing in an arm is edited by hand.
 *
 * In the shared prose:
 *
 * - `<!-- example: src/keys/rings -->` on a line of its own becomes the arm's
 *   file as a fenced block, with a link to the arm's copy under `examples/`.
 *   The arm's own file (`shared/examples/<arm>/src/keys/rings.tsx` or `.ts`)
 *   is used when it has one, else the frame-free file both arms share
 *   (`shared/examples/common/`). `#name` after the path takes only the lines
 *   between `// #region name` and `// #endregion name`.
 * - `{{jsx: … || objects: …}}` is a phrase that differs by frame form.
 * - `{{ext}}` is the extension of a file that draws: `.tsx` or `.ts`.
 *
 * Every example file is also copied whole into the arm's `examples/`, with
 * its region markers removed, so a fresh agent can read the complete,
 * type-checked project the skills quote.
 *
 * Usage: `node deck-kit-next/generate.ts`, which rewrites `jsx/` and
 * `objects/`. `check.ts` regenerates in memory and fails when an arm on disk
 * differs.
 */
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative, sep } from "node:path";

/** The two arms, by directory name. */
export const ARMS = ["jsx", "objects"] as const;

/** One arm of the validation run. */
export type Arm = (typeof ARMS)[number];

/** This directory, `deck-kit-next/`. */
export const HERE = dirname(new URL(import.meta.url).pathname);

const SHARED = join(HERE, "shared");
const TEMPLATE = join(SHARED, "plugin");
const EXAMPLES = join(SHARED, "examples");

/** Where the example project's files sit inside an arm. */
const ARM_EXAMPLES = "examples";

/** The directories of the example project that an arm ships. */
const PROJECT_DIRS = ["src", "test"] as const;

/** Every file under a directory, as paths relative to it with `/` separators. */
async function filesUnder(dir: string): Promise<string[]> {
  const found: string[] = [];
  async function walk(current: string): Promise<void> {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) found.push(relative(dir, path).split(sep).join("/"));
    }
  }
  await walk(dir);
  return found.sort();
}

/** The extension of a file that draws, in this arm. */
export const frameExt = (arm: Arm): string => (arm === "jsx" ? ".tsx" : ".ts");

/** A region marker line, which never appears in what an arm ships. */
const REGION_LINE = /^\s*\/\/ #(?:end)?region\b.*$/;

/** A file's lines without its region markers. */
const withoutRegions = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !REGION_LINE.test(line))
    .join("\n");

/** The lines between `// #region name` and `// #endregion name`. */
function regionOf(text: string, name: string, file: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.trim() === `// #region ${name}`);
  const end = lines.findIndex((line) => line.trim() === `// #endregion ${name}`);
  if (start === -1 || end <= start) throw new Error(`${file}: no region "${name}"`);
  return withoutRegions(lines.slice(start + 1, end).join("\n"));
}

/** One example file as an arm sees it: its path inside the project, with the arm's extension, and its text. */
interface ExampleFile {
  readonly path: string;
  readonly text: string;
}

/**
 * The example project as an arm ships it: the shared, frame-free files and
 * the arm's own, merged. A path both define is a mistake: each file is
 * either frame-free and shared, or drawn and the arm's.
 */
export async function exampleProject(arm: Arm): Promise<Map<string, ExampleFile>> {
  const project = new Map<string, ExampleFile>();
  for (const source of ["common", arm]) {
    for (const dir of PROJECT_DIRS) {
      const base = join(EXAMPLES, source, dir);
      for (const file of await filesUnder(base).catch(() => [])) {
        const path = `${dir}/${file}`;
        const stem = path.replace(/\.tsx?$/, "");
        if (project.has(stem)) throw new Error(`examples: ${stem} is in both common/ and ${arm}/`);
        project.set(stem, { path, text: await readFile(join(base, file), "utf8") });
      }
    }
  }
  return project;
}

/** A fenced block for one example, with a link to the arm's full copy. */
function exampleBlock(spec: string, project: ReadonlyMap<string, ExampleFile>, docPath: string): string {
  const [stem = "", region] = spec.split("#");
  const file = project.get(stem);
  if (file === undefined) throw new Error(`${docPath}: no example "${stem}"`);
  const body = (region === undefined ? withoutRegions(file.text) : regionOf(file.text, region, file.path)).replace(/^\n+|\n+$/g, "");
  const link = posix.relative(posix.dirname(docPath), `${ARM_EXAMPLES}/${file.path}`);
  const fence = file.path.endsWith(".tsx") ? "tsx" : "ts";
  return `From [\`${file.path}\`](${link}):\n\n\`\`\`${fence}\n${body}\n\`\`\``;
}

const EXAMPLE_LINE = /^<!-- example: (\S+) -->$/gm;
/** A frame-form phrase. Its text may hold braces but never `}}` or `||`, which end it. */
const VARIANT = /\{\{jsx: ((?:(?!\}\}|\|\|)[\s\S])*?) \|\| objects: ((?:(?!\}\}|\|\|)[\s\S])*?)\}\}/g;

/**
 * One shared markdown file rendered for an arm. Any `{{` left after the
 * known forms is a malformed marker and fails, so a typo cannot ship.
 */
export function renderMarkdown(text: string, arm: Arm, docPath: string, project: ReadonlyMap<string, ExampleFile>): string {
  const rendered = text
    .replace(EXAMPLE_LINE, (_line, spec: string) => exampleBlock(spec, project, docPath))
    .replace(VARIANT, (_span, jsx: string, objects: string) => (arm === "jsx" ? jsx : objects))
    .replaceAll("{{ext}}", frameExt(arm));
  const stray = /\{\{[^\n]{0,40}/.exec(rendered);
  if (stray !== null) throw new Error(`${docPath}: a malformed marker: ${stray[0]}`);
  return rendered;
}

/**
 * Everything one arm holds, by path relative to the arm's directory: the
 * template rendered, and the example project copied in.
 */
export async function renderArm(arm: Arm): Promise<Map<string, string>> {
  const project = await exampleProject(arm);
  const files = new Map<string, string>();
  for (const path of await filesUnder(TEMPLATE)) {
    const text = await readFile(join(TEMPLATE, path), "utf8");
    files.set(path, path.endsWith(".md") ? renderMarkdown(text, arm, path, project) : text);
  }
  for (const file of project.values()) {
    files.set(`${ARM_EXAMPLES}/${file.path}`, withoutRegions(file.text));
  }
  return files;
}

/** Write each arm afresh from the shared sources. */
export async function writeArms(): Promise<void> {
  for (const arm of ARMS) {
    const files = await renderArm(arm);
    const dir = join(HERE, arm);
    await rm(dir, { recursive: true, force: true });
    for (const [path, text] of files) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), text);
    }
  }
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  await writeArms();
  console.log(`deck-kit-next: wrote ${ARMS.join(" and ")} from shared/`);
}
