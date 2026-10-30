/**
 * Vitest configuration for the whole workspace.
 *
 * Each package under `packages/` is its own Vitest project, and the workspace
 * scripts under `scripts/` form one more. Vitest only strips types; `tsc`
 * type-checks every test file through each project's `tsconfig.json`.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/*",
      {
        test: {
          name: "workspace",
          include: ["scripts/**/*.test.ts"],
        },
      },
    ],
  },
});
