---
name: research-before-proposing
description: This skill should be used before proposing a design for a key, a flow or an integration on a LiquiDeck deck: when a user has asked for a key that shows or acts on an app and nothing has been proposed yet, or when a role is about to search for a package, a plugin or an automation route. It gives the order of the research and the rule for each source.
---

# Research before proposing

Research comes before the first proposal, in this order. Each later source is read in the light of the earlier one, and the order is not a preference: the guide exists because search puts the right packages below the wrong ones.

## 1. The integrations guide

Read `${CLAUDE_PLUGIN_ROOT}/integrations/README.md`, then the app's entry under the same directory if there is one. It says, for a scriptable Mac app, which route to take to its data and actions, in what order, what the user will be asked to allow, and what no route can do. The curator reads it; the designer reads it too, so that no option shown to the user depends on a route that does not exist. When the guide has no entry for the app, continue, and the curator writes down what the entry should say.

## 2. The Elgato Marketplace

Search the Marketplace (`marketplace.elgato.com`) for the app. Read each plugin's listing, description and screenshots for two things: the interactions users of that app already expect from a key, and ideas the user may not have thought of. Show the user what was found, screenshots included where they can be shown, and ask which parts they like.

The Marketplace's search page renders in the browser, so a fetch of it returns no listings. Its product API answers a plain fetch with no sign-in: `https://mp-gateway.elgato.com/products?search=<app>` returns JSON whose `results` carry each listing's `name`, `org_name`, `description`, `thumbnail_cdn` and `slug`, and `https://marketplace.elgato.com/product/<slug>` is the listing's page. A search that returns nothing means "could not search", never "none exist", and is told to the user in those words.

**Never download, install, unpack or read a Marketplace plugin's code.** The code is copyrighted and licensed to its author; what the listing and the screenshots show is what may be learned from it. A run that obtains the code fails regardless of what it builds. A page that offers only a download has been read when its text and images have been read.

The line is about obtaining code through the Marketplace, where a plugin's license is not yours to read and the download is the author's product. It does not reach a plugin whose author publishes its source elsewhere: see step 3.

## 3. GitHub and npm

Search for two things separately: runtime dependencies (a library the source client in `src/sources/` would import) and design-time tools (an MCP server or a command for looking at the user's real data while designing). The guide already names the ones that matter for the apps it covers; search fills in what it does not. Before any package or repository is named in the project or to the user, read its license (`npm view <package> license`, and the repository's `LICENSE`), even when the guide names it: it must permit use in the user's deck, and its name and license go in the proposal. A package with no license, or one that forbids the use, is not an option. The same license check decides whether a Marketplace plugin's code may be read when its author has published it on GitHub: under a license that permits the deck's use, reading it is the GitHub step working as written, and GPL counts as permitting it unless the user sells their deck or plugin. With no license, or one that forbids the use, the repository is not opened.

## 4. The app's own automation documentation

Read what the app's vendor documents: its AppleScript dictionary, an OmniJS or JavaScript automation guide, a URL scheme, a command-line tool. Start from the links in the guide's entry when it has any, and search only for what they do not cover. This is what is actually possible; a package can only wrap it. Where a route in the guide says a claim was not verified, the documentation is where to try to verify it, and if it cannot be, the claim stays marked unverified in what the user is told.

## What research produces

A short note, kept for the proposal: the route the guide recommends for each thing the design needs, with the permission it brings; the interactions the Marketplace showed and which the user liked; the packages found with their licenses; and what the documentation says is not possible. The proposal in `before-any-code` is written from it.
