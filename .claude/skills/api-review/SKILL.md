---
name: api-review
description: Run the API reviewer on a pull request that changes a public API report (packages/*/etc/*.api.md) and leave its findings on the pull request as a pending review for Mike. Use before the supervisor signs off a pull request whose diff touches an API report, or when asked to review an API change. Never approves.
user-invocable: true
---

# API review

Runs the `api-reviewer` agent (`.claude/agents/api-reviewer.md`) on one pull request and posts its findings as a **pending** GitHub review from the signed-in account, which is Mike's. Mike reads the pending review in the pull request's review panel, inline on the report lines, and submits it as a comment or a change request, or discards it. Nothing here approves, merges or sets a status; the supervisor's sign-off stays a separate step. `docs/api-review.md` explains the design.

Argument: the pull request number. `--dry-run` reviews and prints the Markdown without posting.

## 1. Gather the material

```bash
mkdir -p scratch/api-review/pr-<n>
node scripts/api-review/material.ts --pr <n> > scratch/api-review/pr-<n>/material.md
```

If the output is the single line `api-review: #<n> changes no API report; nothing to review.`, stop and report that: the reviewer has nothing to do and the pull request needs no API approval.

## 2. Decide how findings get posted

Findings are posted only through the `code-review` plugin's poster, never with `gh api` or any hand-made request. Locate the plugin's scripts:

```bash
SCRIPTS=$(ls -d ~/.claude/plugins/cache/*/code-review/*/skills/review/scripts 2>/dev/null | sort -V | tail -1)
```

- Found, and not `--dry-run`: **record mode**. Continue with step 3.
- Not found, or `--dry-run`: **dry-run mode**. Skip to step 4 and, at the end, save the reviewer's Markdown to `scratch/api-review/pr-<n>/review.md` and show it. Tell Mike or the supervisor that it was not posted and why. Do not post it another way.

## 3. Record mode: a clean checkout at the head and a work area

The reviewer anchors findings to report lines at the pull request's head, and the poster checks the head has not moved, so the review runs against a worktree at that commit:

```bash
rm -rf scratch/api-review/pr-<n>/work
WORKSPACE=$(ls -d ~/.claude/plugins/cache/*/code-review/*/skills/workspace/scripts | sort -V | tail -1)
WORKTREE=$(bash "$WORKSPACE/worktree.sh" for-pr <n>)
node "$SCRIPTS/review-init.mjs" --work-area scratch/api-review/pr-<n>/work --worktree "$WORKTREE" \
  --repo mike-north/liquideck --pr <n>
```

The first line empties this pull request's own work area, so a run starts with none of an earlier run's findings: `review-init` only creates the area's directories and `review-cleanup` leaves `findings/` behind, so a second run against a new head would otherwise merge the first run's SARIF into the new review. It touches nothing else: not another pull request's area, and not the pending review on GitHub, which the poster alone replaces. The reviewer only reads, so the worktree needs no install. `review-init` refuses a dirty worktree; `worktree.sh` reuses a clean one.

## 4. Dispatch the reviewer

Spawn the `api-reviewer` agent with a prompt of this shape (fill every placeholder):

> Review the public API change of pull request <n> as `.claude/agents/api-reviewer.md` describes.
> Material: `<absolute path to material.md>`. Repository root at the pull request's head: `<WORKTREE in record mode, or this checkout if its tree matches the head>`.
> Mode: `record` with scripts directory `<SCRIPTS>`, work area `<absolute work area>`, reviewer id `api-reviewer` (or: Mode: `dry-run`).
> Answer with the Markdown the agent definition ends with.

Dispatch one reviewer, sequentially; it records findings into the work area as it goes.

## 5. Record mode: merge, render, post

```bash
node "$SCRIPTS/merge-findings.mjs" --work-area scratch/api-review/pr-<n>/work -o scratch/api-review/pr-<n>/merged.sarif.json
node "$SCRIPTS/render-review.mjs" --sarif scratch/api-review/pr-<n>/merged.sarif.json --format markdown
node "$SCRIPTS/post-review.mjs" --sarif scratch/api-review/pr-<n>/merged.sarif.json --repo mike-north/liquideck --pr <n> --dry-run
node "$SCRIPTS/post-review.mjs" --sarif scratch/api-review/pr-<n>/merged.sarif.json --repo mike-north/liquideck --pr <n>
node "$SCRIPTS/review-cleanup.mjs" --work-area scratch/api-review/pr-<n>/work
```

Exit codes from the poster that need a decision: `4` means the pull request's head moved since the material was gathered, so start again from step 1 (step 3 clears the work area); `6` means a pending review from another source is already on the pull request, so stop and tell Mike rather than touching it. A rerun on the same head replaces the reviewer's own earlier pending review (the poster recognises its marker).

## 6. Report

Say the verdict (**clean** or **changes requested**), the number of findings by severity, and that the review is pending on the pull request for Mike. In dry-run mode say where the Markdown was saved. The supervisor does not sign off a pull request whose latest API review says **changes requested** unless Mike says to. A push to the pull request changes its head: run the review again before signing off.
