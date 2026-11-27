---
"@liquideck/secrets": patch
---

Keep `apiToken` and `ApiToken` in separate files even on case-insensitive filesystems. To upgrade, update the deck project's LiquiDeck packages. If the secrets command is missing, run `pnpm add -D @liquideck/secrets` in the project. Verify and store each secret again with `liquideck-secrets set` using its exact declared name, then push the deck again and restart any running simulator. The installed deck keeps its bundled store code until a new build is pushed. Earlier secret files stay in the store and the new code ignores them.
