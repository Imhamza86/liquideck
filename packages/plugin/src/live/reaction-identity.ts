/**
 * Build-time identities for reaction reads. Runtime function text loses captured
 * helpers and constants; hashing a whole deck would instead reset an unchanged
 * reading whenever an unrelated key or entry action changes. The compiler's
 * symbols let this module follow just the definitions a reading refers to.
 * No user module is executed here, and the compiler stays in the build tool.
 */
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { dirname, relative } from "node:path";
import ts from "typescript";

/** One build's syntax and symbols, reused for every module esbuild loads. */
interface ReadingIdentities {
  /** Stamp the read identity and authored default name, or return undefined without a reaction. */
  stamp(path: string): string | undefined;
}

/** Resolve an authored callable without executing factories or property getters. */
function callable(node: ts.Node, checker: ts.TypeChecker, seen = new Set<ts.Node>()): ts.Node | undefined {
  if (seen.has(node)) return undefined;
  seen.add(node);
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return node;
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return callable(node.expression, checker, seen);
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    let symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
    if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
    const declaration = symbol?.valueDeclaration;
    if (declaration !== undefined) {
      if ((ts.isVariableDeclaration(declaration) || ts.isPropertyAssignment(declaration)) && declaration.initializer !== undefined) return callable(declaration.initializer, checker, seen);
      return callable(declaration, checker, seen);
    }
  }
  return undefined;
}

/** Follow a spec variable without executing factories; unresolved reads carry no identity. */
function readOf(node: ts.Expression, checker: ts.TypeChecker, seen = new Set<ts.Node>()): ts.Node | undefined {
  if (seen.has(node)) return undefined;
  seen.add(node);
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return readOf(node.expression, checker, seen);
  if (ts.isObjectLiteralExpression(node)) {
    const property = [...node.properties].reverse().find(part => ts.isSpreadAssignment(part) || ((ts.isIdentifier(part.name) || ts.isStringLiteral(part.name)) && part.name.text === "read"));
    if (property !== undefined && !ts.isSpreadAssignment(property)) {
      if (ts.isPropertyAssignment(property)) return callable(property.initializer, checker);
      if (ts.isShorthandPropertyAssignment(property)) return callable(property.name, checker);
      return callable(property, checker);
    }
  }
  if (ts.isIdentifier(node)) {
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (declaration !== undefined && ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) return readOf(declaration.initializer, checker, seen);
  }
  return undefined;
}

/**
 * Make identities for a build's reaction reads, including local/imported
 * helpers and captured constants. Imported package declarations remain an
 * opaque boundary identified by their resolved package path and declaration.
 *
 * @param deckModule - The build's absolute entry path.
 * @returns A source stamper sharing one compiler program.
 *
 * @internal
 */
export function readingIdentities(deckModule: string): ReadingIdentities {
  const options: ts.CompilerOptions = { allowJs: true, noLib: true, types: [], target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext };
  const program = ts.createProgram([deckModule], options);
  const checker = program.getTypeChecker();
  const printer = ts.createPrinter({ removeComments: true });
  const core = ts.resolveModuleName("@liquideck/core", deckModule, options, ts.sys).resolvedModule?.resolvedFileName;
  const corePath = core === undefined ? undefined : realpathSync(core);
  const deckDir = dirname(deckModule);

  /** Local parameter bindings are already represented by the enclosing syntax. */
  const contains = (outer: ts.Node, inner: ts.Node): boolean => outer.getSourceFile() === inner.getSourceFile() && outer.pos <= inner.pos && inner.end <= outer.end;
  const print = (node: ts.Node): string => printer.printNode(ts.EmitHint.Unspecified, node, node.getSourceFile());
  /** Only direct core factories have known contract fields; authored wrappers retain their implementation identity. */
  const isSource = (node: ts.Node): boolean => {
    const symbol = checker.getTypeAtLocation(node).getSymbol();
    return symbol !== undefined && ["Source", "Feed", "KeptSource"].includes(symbol.getName())
      && symbol.declarations?.some(declaration => realpathSync(declaration.getSourceFile().fileName) === corePath) === true;
  };

  /** Hash dependency definitions independently of their declaration order or offsets. */
  function identity(root: ts.Node): string {
    const definitions = new Set<string>();
    const visited = new Set<ts.Symbol>();
    const follow = (node: ts.Node): void => {
      const walk = (part: ts.Node): void => {
        if (ts.isIdentifier(part)) {
          const parent = part.parent;
          const propertyName = (ts.isPropertyAccessExpression(parent) && parent.name === part) || (ts.isPropertyAssignment(parent) && parent.name === part);
          let symbol = propertyName ? undefined : ts.isShorthandPropertyAssignment(parent) ? checker.getShorthandAssignmentValueSymbol(parent) : checker.getSymbolAtLocation(part);
          if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
          if (symbol !== undefined && !visited.has(symbol)) {
            visited.add(symbol);
            for (const declaration of symbol.declarations ?? []) {
              if (contains(node, declaration)) continue;
              const file = declaration.getSourceFile();
              if (isSource(declaration) && ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined && ts.isCallExpression(declaration.initializer)) {
                const factory = checker.getResolvedSignature(declaration.initializer)?.declaration;
                const factoryName = factory !== undefined && ts.isFunctionDeclaration(factory) ? factory.name?.text : undefined;
                const coreFactory = factory !== undefined && realpathSync(factory.getSourceFile().fileName) === corePath
                  && factoryName !== undefined && ["defineSource", "defineFeed", "defineKeptSource"].includes(factoryName);
                const spec = declaration.initializer.arguments[0];
                if (coreFactory && spec !== undefined && ts.isObjectLiteralExpression(spec)
                  && !spec.properties.some(property => ts.isSpreadAssignment(property) || ts.isComputedPropertyName(property.name))) {
                  const fields = ["name", "shape", ...(factoryName === "defineFeed" ? ["keep"] : []), ...(factoryName === "defineKeptSource" ? ["initial"] : [])];
                  const contract = spec.properties.filter(property => property.name !== undefined && fields.includes(property.name.getText(file).replaceAll(/["']/gu, "")));
                  definitions.add(JSON.stringify([relative(deckDir, file.fileName), checker.getTypeAtLocation(declaration).getSymbol()?.getName(), contract.map(print)]));
                  for (const property of contract) follow(property);
                  continue;
                }
                // Unresolved contract construction is conservatively part of
                // the reading rather than silently losing its source identity.
              }
              definitions.add(JSON.stringify([relative(deckDir, file.fileName), print(declaration)]));
              if (!file.isDeclarationFile) follow(declaration);
            }
          }
        }
        ts.forEachChild(part, walk);
      };
      walk(node);
    };
    follow(root);
    return createHash("sha256").update(JSON.stringify([print(root), [...definitions].sort()])).digest("hex");
  }

  return {
    stamp(path) {
      const source = program.getSourceFile(path);
      if (source === undefined || source.isDeclarationFile || corePath === undefined) return undefined;
      const edits: { readonly at: number; readonly text: string }[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
          const declaration = checker.getResolvedSignature(node)?.declaration;
          const spec = node.arguments[0];
          if (declaration !== undefined && ts.isFunctionDeclaration(declaration) && declaration.name?.text === "reaction" && realpathSync(declaration.getSourceFile().fileName) === corePath && spec !== undefined) {
            const read = readOf(spec, checker);
            const fingerprint = read === undefined ? undefined : identity(read);
            // Chunk paths include the build hash. The authored call site is
            // the stable default diagnostic name, as in an unbundled mount.
            const name = `${source.fileName.split(/[\\/]/).slice(-2).join("/")}:${String(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)}`;
            edits.push({ at: spec.end, text: `, /*liquideck.reaction-reading*/ ${fingerprint === undefined ? "undefined" : JSON.stringify(fingerprint)}, ${JSON.stringify(name)}` });
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
      if (edits.length === 0) return undefined;
      let text = source.text;
      for (const edit of edits.sort((a, b) => b.at - a.at)) text = text.slice(0, edit.at) + edit.text + text.slice(edit.at);
      return text;
    },
  };
}
