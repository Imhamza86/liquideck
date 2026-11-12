# One pending specialist review

API, teaching and design reviews keep their own criteria and verdicts. They
record into `scratch/pr-review/pr-<n>/work` for one pull request and head, then
use the code-review plugin to merge and post **once**. Code review is unchanged:
its work areas and findings are not cleared or imported by this procedure.

## Select the complete set before recording

The runner reads the current PR head before and after gathering both packets:

```bash
gh pr view <n> --repo mike-north/liquideck --json headRefOid
```

Gather with `scripts/api-review/material.ts` and
`scripts/teaching-design-review/material.ts`, keeping packets in their existing
material directories. Both head reads and every nonempty packet must agree;
a difference requires fresh material. A nothing-to-review packet excludes its
scope rather than supplying a head. This lets an API-only or teaching-only
change use the same procedure without inventing an empty review.
Use the teaching/design skill's research-selection rule to read candidate
proposals. Select `api-reviewer` for changed API reports, `teaching-reviewer` for
any deck-kit change and `design-reviewer` for a changed research proposal.

Before the first reviewer records, write `scratch/pr-review/pr-<n>/required.json`
with the exact head and selected ids, for example:

```json
{"headSha":"<full head SHA>","reviewers":["api-reviewer","teaching-reviewer","design-reviewer"]}
```

Include only applicable ids; save the selection reasons beside it. No applicable
reviewers means nothing to review. If an area already exists at the same head,
reuse its selection and completed reviews; do not silently drop a required
reviewer or erase another reviewer's findings. A changed selection needs an
explicit correction supported by the material, not a new interpretation of old
findings.

## Initialize once per head

Both skills use the same area. Run the following from the original repository
root, with `SCRIPTS` locating the plugin and `WORKTREE` a clean checkout matching
the material. Set `HEAD_SHA` to the full material head. Before using an existing
state, validate its JSON and its PR, repository and worktree identity. An invalid
or unexplained state is a stop, not permission to delete it.

```bash
set -e
AREA="scratch/pr-review/pr-<n>/work"
if [ -f "$AREA/state.json" ]; then
  jq -e --argjson pr <n> '.pr == $pr and .repo == "mike-north/liquideck" and (.headSha | test("^[0-9a-f]{40}$")) and (.worktree | type == "string")' "$AREA/state.json" > /dev/null
fi
if [ ! -f "$AREA/state.json" ] || [ "$(jq -r .headSha "$AREA/state.json")" != "$HEAD_SHA" ]; then
  if [ -f "$AREA/state.json" ]; then
    node "$SCRIPTS/review-cleanup.mjs" --work-area "$AREA"
  fi
  rm -rf "$AREA"
  node "$SCRIPTS/review-init.mjs" --work-area "$AREA" --worktree "$WORKTREE" --repo mike-north/liquideck --pr <n>
fi
WORKTREE=$(jq -r .worktree "$AREA/state.json")
```

Execute the conditional as one operation, stopping on any failed command. Only
a missing state or a different head enters it, before the first reviewer records.
On the same head, reuse `state.json` and every reviewer's SARIF file. The later
skill does not initialize or clear again. Use the state's worktree as assigned
above and check its `git status --porcelain` and `git rev-parse HEAD` before
dispatch; the former must be empty and the latter must match the material.
Never override the initializer's head.
Run these skills sequentially so initialization cannot race another recorder.

Keep each completed raw log and its verdict. If that reviewer already has one
complete review at this head, reuse it rather than appending a second verdict.
An interrupted log with no verdict is incomplete; preserve it and report it,
rather than clearing the shared area to hide the interruption. Keep snapshot
refs after posting so a same-head continuation can still use the area; cleanup
happens when the conditional retires a previous head. Material, previous-post
receipts and Markdown live outside `work` and survive its replacement.

## Complete every applicable review, then compare counts

Finish steps 1–4 of each required skill before posting, using the shared area.
When the API skill runs first, continue the teaching/design capture steps for
any selected reviewers, or resume with that skill later. Do not run a second
posting step inside the capture steps. If a verdict is missing, report incomplete
and save the partial findings; never infer clean from an absent reviewer.

```bash
node "$SCRIPTS/merge-findings.mjs" --work-area scratch/pr-review/pr-<n>/work -o scratch/pr-review/pr-<n>/merged.sarif.json
node scripts/teaching-design-review/prepare-post.ts --work-area scratch/pr-review/pr-<n>/work --required scratch/pr-review/pr-<n>/required.json --merged scratch/pr-review/pr-<n>/merged.sarif.json --out scratch/pr-review/pr-<n>/post.sarif.json > scratch/pr-review/pr-<n>/counts.json
node "$SCRIPTS/render-review.mjs" --sarif scratch/pr-review/pr-<n>/post.sarif.json --format markdown > scratch/pr-review/pr-<n>/review.md
```

Run each separately and stop on failure. The preparation command validates all
raw logs and their explicit verdicts at head. Its `rawCount` is the sum across
reviewers' SARIF files in `work/findings/`; `mergedCount` is the plugin merge's
count before adding the posting note. Check `counts.json` before **every post**.
If the counts differ, `post.sarif.json` adds the full list of raw findings to a
PR-scoped body appendix, retaining all fields and concerns combined on a line.
Neither original logs nor the plugin's merged file are edited. Do not truncate
the list to fit a post: if the host refuses its size, save the full file and
report the posting failure.

The posting note includes `<!-- code-review:v1 finding:pr-review-pipeline part:1/1 -->`
so the poster recognises the consolidated review body as pipeline-owned. Counts
include verdict records; merge readiness uses **each raw reviewer's** verdict,
not a deduplicated summary or the draft's submission state.

## Preserve a foreign or edited draft

Before posting, read the head and pending reviews:

```bash
gh pr view <n> --repo mike-north/liquideck --json headRefOid,reviews > scratch/pr-review/pr-<n>/pending.json
```

A foreign pending review stops the post. A human draft, an edited pipeline draft,
or uncertain ownership is foreign for this purpose. Keep `review.md` and
`post.sarif.json`, tell the supervisor the post is blocked and return; nothing
else is posted. This is a posting boundary, not a new merge gate.

For a pipeline draft, require its `pr-review-pipeline` marker and compare its
entire body with `previous-plan.json` from this PR's last successful post.
Exact equality matters: a retained marker alone does not prove Mike left a body
unchanged. Before replacing a review with inline threads, also inspect their
full bodies using the bounded read-only comment tool:

```bash
~/.claude/toolsmith/tools/gh-pr comments <n> > scratch/pr-review/pr-<n>/comments.txt
```

Match each previous-plan thread's finding marker to exactly one exposed comment
and compare the full body, path and head-line location. A changed, missing or
ambiguous match blocks replacement. If this read surface does not expose the
pending comments, or the tool is absent, ownership cannot be verified; save the
review as a file and report that gap. Do not assume a zero-comment read means
an untouched draft. The poster additionally checks that every inline comment
carries its marker, protecting newly added human comments. Do not bypass it.

An untouched pipeline draft may be replaced, including from an earlier head;
a new head does not require Mike to submit the old draft first. Failed reads,
missing fields, 100 returned reviews, multiple pending entries or a head
mismatch stop the post. Never force-recreate a human or edited draft. Reserve
`--force-recreate` for a positively verified, untouched review from this poster;
normal posting omits it because marker recognition already handles replacement.

## Post once and retain the receipt

```bash
node "$SCRIPTS/post-review.mjs" --sarif scratch/pr-review/pr-<n>/post.sarif.json --repo mike-north/liquideck --pr <n> --dry-run > scratch/pr-review/pr-<n>/plan.json
node "$SCRIPTS/post-review.mjs" --sarif scratch/pr-review/pr-<n>/post.sarif.json --repo mike-north/liquideck --pr <n> > scratch/pr-review/pr-<n>/posted.json
cp scratch/pr-review/pr-<n>/plan.json scratch/pr-review/pr-<n>/previous-plan.json
cp scratch/pr-review/pr-<n>/post.sarif.json scratch/pr-review/pr-<n>/previous-post.sarif.json
```

Inspect the dry run before the single posting call. Copy the receipts only after
an entirely successful post; a partial post must retain its old receipt and be
reported for inspection. Recheck the pending draft immediately before the live
call if anything has intervened. The poster also verifies the head and ownership
at mutation time. Never submit the pending review, approve, set a status or post
through another route.

If `post.sarif.json` equals the saved `previous-post.sarif.json` at the same head,
report the existing completed review instead of posting the same results twice.
If an earlier post was submitted, that does not require a second draft either.
For exit 3 preserve the invalid-anchor evidence and report a posting error;
never prime reviewers with earlier findings. Exit 4 requires a new head's fresh
material and reviews; exit 5 is a partial-post report; exit 6 is a foreign-draft
stop. No failure authorizes deleting a human draft or silently dropping findings.

## Merge readiness

Every applicable API, teaching and design verdict must be **clean at the current
head**, and CI must be green. A pending review may remain pending at merge.
Mike submits drafts when he reads them; draft submission does not hold up the
review pipeline or sign-off. A missing or changes-requested verdict is not clean.
Code review and its existing requirements are unchanged.
