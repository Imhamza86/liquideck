/**
 * ESLint configuration for the whole workspace.
 *
 * Every TypeScript file, runtime or test, is linted with typescript-eslint's
 * strict type-checked rule set, and every doc comment must be valid TSDoc so
 * API Extractor and API Documenter can read it.
 *
 * `experiments/` holds the Phase 1 lab code and is not part of the build.
 * `scenarios/<name>/change/` holds recorded changes to fixture user projects: file
 * after-states that only make sense once applied to a fixture copy, which is
 * where the fixture runner type-checks and tests them.
 * `deck-kit/examples/` is the example project the plugin's skills quote. It
 * imports a package this repository does not install (`@ofocus/sdk`), so it
 * belongs to no project the type-aware rules can load. The deck-kit check
 * (`pnpm run check:deck-kit`) type-checks it through
 * `scripts/deck-kit/examples/`, with a stand-in for that package.
 */
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tsdoc from "eslint-plugin-tsdoc";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["**/dist/", "**/types/", "**/temp/", "docs/api/", "experiments/", "scenarios/*/change/", "deck-kit/examples/", "scripts/deck-kit/examples/"]),
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { tsdoc },
    rules: {
      "tsdoc/syntax": "error",
    },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
