/**
 * ESLint configuration for `deck-kit-next/`: the workspace's own rules, for
 * the generator and the check, with the example projects left out.
 *
 * The examples (`shared/examples/`, and the copies each arm ships under
 * `<arm>/examples/`) are written against the v2 contract, which this
 * repository does not build yet, so type-aware linting cannot resolve their
 * imports. `node deck-kit-next/check.ts` type-checks them against the
 * contract instead, where the contract is present.
 */
import { globalIgnores } from "eslint/config";
import workspace from "../eslint.config.ts";

export default [...workspace, globalIgnores(["shared/examples/", "jsx/examples/", "objects/examples/"])];
