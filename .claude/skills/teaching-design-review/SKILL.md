---
name: teaching-design-review
description: Review a pull request that changes deck-kit/ teaching or a docs/research/ proposal. Select the teaching reviewer, the design reviewer or both, and leave one pending review for Mike. Never approves.
user-invocable: true
---

# Teaching and design review

Argument: a pull request number in `mike-north/liquideck`. `--dry-run` saves
Markdown without posting. This review judges teaching and proposed concepts;
[API review](../api-review/SKILL.md) still covers public API reports separately.
A clean verdict is not API approval or permission to merge.

## 1. Gather committed material and select

```bash
mkdir -p scratch/teaching-design-review/pr-<n>
node scripts/teaching-design-review/material.ts --pr <n> > scratch/teaching-design-review/pr-<n>/material.md
```

The collector uses the complete local git diff and checks its file count against
the PR's metadata, as the API material collector does. It emits separate deck-kit
and research diffs, numbered changed files, the description and closing ticket,
`BRIEF.md` and every API report at one frozen head. It never fetches missing
commits: a command failure is a stop, not evidence of nothing to review. Have the
operator prepare the missing revisions, then gather again.

When the output is exactly
`teaching-design-review: #<n> changes no deck-kit files or surviving research documents; nothing to review.`,
report it and stop. Otherwise read the selection and all research candidates in
full, including the diff, because a path or a keyword cannot settle intent:

- Any change under `deck-kit/`, including a deletion or an example, selects
  `.claude/agents/teaching-reviewer.md`.
- A new or changed document under `docs/research/` selects
  `.claude/agents/design-reviewer.md` when it proposes an API or concept, even
  inside an existing evidence note. A spelling edit to a proposal still selects
  it; a report of observations with no proposal does not. Record each included
  and excluded candidate, with the sentence that establishes its purpose, in
  `selection.md` beside the material. Include an ambiguous candidate so uncertainty
  is reviewed rather than silently skipped.
- When both apply, select both. If neither applies after reading, save the
  reasons in `selection.md`, report nothing to review and stop without posting.

Do not send a reviewer earlier findings or a predicted verdict: it must discover
mistakes from the diff and the head's evidence. For teaching, supply the normal
pre-merge build, deck-kit check and example-test receipts for that exact head,
with their commands and exits; label any absent evidence as absent. Never reuse
a receipt from another revision. The reviewer only reads; it does not build.

## 2. Choose the recording mode

Find the installed `code-review` plugin's scripts, the same pipeline used by API
review, so findings have one SARIF form and one route to a pending review:

```bash
SCRIPTS=$(ls -d ~/.claude/plugins/cache/*/code-review/*/skills/review/scripts 2>/dev/null | sort -V | tail -1)
```

With `--dry-run`, or if these scripts are absent, use dry-run mode and skip step
3. Save each selected reviewer's returned Markdown beside the material as
`teaching-review.md` or `design-review.md`, and show it. State why it was not
posted; never substitute a comment or a hand-made API request.

## 3. Bind a fresh work area to a clean head

Use a clean checkout at the material's frozen head because the recorder and
poster bind findings to that tree. Obtain it with the plugin's workspace helper:

```bash
WORKSPACE=$(ls -d ~/.claude/plugins/cache/*/code-review/*/skills/workspace/scripts | sort -V | tail -1)
WORKTREE=$(bash "$WORKSPACE/worktree.sh" for-pr <n>)
rm -rf scratch/teaching-design-review/pr-<n>/work
node "$SCRIPTS/review-init.mjs" --work-area scratch/teaching-design-review/pr-<n>/work --worktree "$WORKTREE" --repo mike-north/liquideck --pr <n>
```

Compare the initializer's `headSha` with the material's `Head`. On any difference,
start again at step 1 and clear this PR's work area again before initialization.
Do not override the initializer's head: its tree must match the evidence. If no
clean checkout or helper is available, use dry-run mode, reading committed
objects with `git show`. The deletion above clears only this PR's scratch work
area: initialization does not clear old findings and cleanup leaves them behind,
so retaining it would mix findings from different heads. The material and saved
Markdown remain beside it for review.

## 4. Dispatch each selected reviewer

Dispatch the teaching reviewer first when selected, then the design reviewer
when selected. Sequential dispatch keeps the record and each verdict easy to
attribute; both write into the **same** fresh work area so neither review erases
the other's findings. For each, fill this prompt:

> Review <PR number> using `.claude/agents/<teaching-reviewer or design-reviewer>.md`.
> Material: <absolute material path>. Repository: <absolute repository path>.
> Base and immutable head: <material's Base and Head>.
> Scope: <teaching, or the selected research document paths and selection reasons>.
> Teaching check receipts: <absolute receipt paths and their head, or explicitly absent>.
> Mode: <dry-run, or record with scripts directory, absolute work area and reviewer id>.
> Return the definition's Markdown. Read any additional evidence with git show
> at the supplied head, not from a different working tree.

Use reviewer ids `teaching-reviewer` and `design-reviewer`. Each definition
records its own findings and PR-scoped verdict in record mode. Save the returned
Markdown outside the work area. Never dispatch the API reviewer as a substitute:
TSDoc review cannot establish the usability of teaching or the case for a concept.

## 5. Merge, inspect and leave pending

Before posting, open the PR's Files changed tab in the signed-in browser and
inspect any draft in the Review changes panel. The poster shares its ownership marker with API and code reviews; it does not know
which workflow created a draft. Only replace a draft known to be this skill's
earlier output and untouched by Mike. If an API, code or personal draft exists,
or its origin cannot be established, keep this result as a dry run until Mike
submits or discards that draft. Do not erase it or combine it by hand.

```bash
node "$SCRIPTS/merge-findings.mjs" --work-area scratch/teaching-design-review/pr-<n>/work -o scratch/teaching-design-review/pr-<n>/merged.sarif.json
node "$SCRIPTS/render-review.mjs" --sarif scratch/teaching-design-review/pr-<n>/merged.sarif.json --format markdown
node "$SCRIPTS/post-review.mjs" --sarif scratch/teaching-design-review/pr-<n>/merged.sarif.json --repo mike-north/liquideck --pr <n> --dry-run
node "$SCRIPTS/post-review.mjs" --sarif scratch/teaching-design-review/pr-<n>/merged.sarif.json --repo mike-north/liquideck --pr <n>
node "$SCRIPTS/review-cleanup.mjs" --work-area scratch/teaching-design-review/pr-<n>/work
```

Run these commands one at a time and inspect each result before continuing. The
poster creates a **pending** review, never a submitted review, approval or status.
If its dry run reports an invalid anchor (exit 3), return to step 3 to rebuild
the work area and repeat both selected reviews with the anchoring problem named.
Use a surviving file's scope for an issue outside changed lines and PR scope for
a deletion. Do not append a replacement finding beside the invalid one, or edit
the SARIF by hand. Head drift (exit 4) means restart at step 1. A partial post (exit 5) means report what
landed and stop; a foreign pending review (exit 6) means stop and tell Mike. Never
use `--force-recreate` or another posting route. Clean up only after a successful
post, preserving material and findings when a failure needs inspection.

## 6. Report the result

Give each selected verdict and finding counts by severity (excluding the
`teaching-verdict` and `design-verdict` summary records), the selection reasons
and any missing evidence. The combined verdict is **changes requested** if either
reviewer requests changes, otherwise **clean**. Say where the Markdown was saved
or that one review is pending for Mike, who submits or discards it. Neither this
skill nor its reviewers approve, edit, merge or set a status. The supervisor does
not sign off while either required review requests changes unless Mike says to.
A push invalidates the old head's review: gather and review again before merge.

For an offline historical trial, use
`node scripts/teaching-design-review/material.ts --base <revision> --head <revision>`
in step 1 and dispatch in dry-run mode. The packet freezes both revisions and
requires no hosting access. Use the current reviewer definitions with evidence
read at the historical head; a local trial never posts a review on a merged PR.
