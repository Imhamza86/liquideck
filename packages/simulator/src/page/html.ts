/**
 * The simulator's page, as the dev server serves it.
 *
 * The page is a string rather than a file so the package owns it completely:
 * no copy step at build time, and nothing for a user project to carry. The
 * dev server passes it through Vite's HTML pipeline, which wires up the
 * module script and hot reloading, before sending it to the browser.
 */

/** The HTML for `/`. `main.js` is the compiled `main.ts` bootstrap beside this module. */
export const PAGE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>LiquiDeck simulator</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: safe center;
        justify-content: safe center;
        background: #0b0b0c;
      }
      #preview-status {
        position: fixed;
        inset: auto 1rem 1rem;
        z-index: 1;
        padding: 0.75rem;
        background: #242126;
        color: #f2f2f7;
        font: 0.875rem system-ui, sans-serif;
      }
    </style>
  </head>
  <body>
    <main id="deck"></main>
    <aside id="preview-status" role="status" hidden></aside>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`;
