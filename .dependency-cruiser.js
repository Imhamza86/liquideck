/**
 * dependency-cruiser rules for the workspace.
 *
 * These encode the three dependency rules from BRIEF.md so CI, not convention,
 * keeps the package graph honest:
 *
 * 1. Runtime code is test-free. Nothing under a package's `src/` may import
 *    test code (`test/` directories, Vitest) or `@liquideck/testing`. The
 *    sample user projects under `examples/` and the fixture user projects
 *    under `fixtures/` follow the same rule.
 * 2. The simulator is runtime. When a `simulator` package exists it must never
 *    depend on `@liquideck/testing`, even from its own tests.
 * 3. The Elgato SDK appears only in `plugin`.
 *
 * Workspace packages are resolved through their pnpm symlinks to their real
 * paths, so `@liquideck/testing` matches `packages/testing/`.
 */

export default {
  forbidden: [
    {
      name: "runtime-is-test-free",
      comment: "Runtime code (packages/*/src) must not import test code: test directories or Vitest.",
      severity: "error",
      from: { path: "^(packages|examples|fixtures)/[^/]+/src/" },
      to: { path: ["^(packages|examples|fixtures)/[^/]+/test/", "node_modules/(vitest|@vitest)/"] },
    },
    {
      name: "runtime-never-depends-on-testing",
      comment: "Only @liquideck/testing itself contains the test library; no other package's runtime code may depend on it.",
      severity: "error",
      from: { path: "^(packages/(?!testing/)|examples/|fixtures/)[^/]+/src/" },
      to: { path: ["^packages/testing/", "(^|node_modules/)@liquideck/testing(/|$)"] },
    },
    {
      name: "simulator-is-runtime",
      comment: "The simulator is a viewer, not a test tool. It never depends on @liquideck/testing, not even from its tests.",
      severity: "error",
      from: { path: "^packages/simulator/" },
      to: { path: ["^packages/testing/", "(^|node_modules/)@liquideck/testing(/|$)"] },
    },
    {
      name: "elgato-sdk-only-in-plugin",
      comment: "The Elgato SDK appears only in the plugin package.",
      severity: "error",
      from: { pathNot: "^packages/plugin/" },
      to: { path: "(^|node_modules/)@elgato/" },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: ["^packages/[^/]+/(types|temp)/", "^temp/"] },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "default", "types"],
      extensions: [".ts", ".js", ".cjs"],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
