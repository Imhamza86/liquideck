/**
 * Vitest configuration for the whole workspace.
 *
 * Each package under `packages/` and each sample user project under
 * `examples/` is its own Vitest project, and the workspace scripts under
 * `scripts/` form one more. Vitest only strips types; `tsc`
 * type-checks every test file through each project's `tsconfig.json`.
 *
 * The packages are built first, when they need it, because some tests run
 * them as a consumer does (see `scripts/vitest/ensure-built.ts`). A
 * project's own `test` script runs this configuration for just that project,
 * so a project and the root run alike.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["scripts/vitest/ensure-built.ts"],
    projects: [
      "packages/*",
      "examples/*",
      "fixtures/*",
      {
        test: {
          name: "workspace",
          include: ["scripts/**/*.test.ts"],
        },
      },
    ],
  },
});
