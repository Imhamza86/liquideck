/**
 * The user project's layout, as the dev server exposes it to the page.
 *
 * `liquideck:layout` is not a real package: the dev server (`cli.ts`) aliases
 * it to the layout module path it was started with, so the bootstrap can
 * import the project's layout without knowing where it lives. The module's
 * default export must be a `DeckLayout`.
 */
declare module "liquideck:layout" {
  import type { DeckLayout } from "@liquideck/core";

  const layout: DeckLayout;
  export default layout;
}
