/**
 * ESLint configuration for the whole workspace.
 *
 * Every TypeScript file, runtime or test, is linted with typescript-eslint's
 * strict type-checked rule set, and every doc comment must be valid TSDoc so
 * API Extractor and API Documenter can read it.
 *
 * `experiments/` holds the Phase 1 lab code and is not part of the build.
 */
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tsdoc from "eslint-plugin-tsdoc";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores(["**/dist/", "**/types/", "**/temp/", "docs/api/", "experiments/"]),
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
