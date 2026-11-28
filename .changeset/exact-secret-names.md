---
"@liquideck/secrets": patch
---

Keep `apiToken` and `ApiToken` in separate files even on case-insensitive filesystems. To upgrade, update the deck project's LiquiDeck packages. If the secrets command is missing, run `pnpm add -D @liquideck/secrets` in the project. Verify each secret and store it again with `pbpaste | pnpm exec liquideck-secrets set <name>` using its exact declared name. Push the deck again and restart any running simulator. The installed deck keeps its bundled store code until a new build is pushed.

After storing each secret again, delete the old files from `~/.config/liquideck/secrets/`. Old files have the secret name as the entire filename, such as `mactsApiKey`. Keep the current files, whose names start with `v1-` followed by lowercase hex digits. If a credential may have appeared in a log, replace it with its provider and store the replacement using the same command.
