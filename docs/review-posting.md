# One pending specialist review

API, teaching and design reviews keep their own criteria and verdicts. They
record into `scratch/pr-review/pr-<n>/work` for one pull request and head, then
use the code-review plugin to merge and post **once**. Code review is unchanged:
its work areas and findings are not cleared or imported by this procedure.

## Select the complete set before recording

Run the specialist skills sequentially, with API capture first when required,
then teaching/design capture. The runner reads the current PR head before and
after gathering both packets:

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

## Initialize the shared area

Both skills use the same area. Run the following from the original repository
root, with `SCRIPTS` locating the plugin and `WORKTREE` a clean checkout matching
the material. Set `HEAD_SHA` to the full material head. Before using an existing
state, validate its JSON and its PR, repository and worktree identity. An invalid
or unexplained state is a stop, not permission to delete it.

```bash
set -eu
: "${HEAD_SHA:?Set HEAD_SHA to the full material head}"
AREA="scratch/pr-review/pr-<n>/work"
if [ -e "$AREA" ] && [ ! -f "$AREA/state.json" ]; then
  printf '%s\n' "Work area exists without state.json; preserve it for inspection." >&2
  exit 1
fi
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
An interrupted log with no verdict needs a complete retry, not an append to its
partial SARIF file. Keep snapshot refs after posting so a completed same-head
review can still reuse the area; cleanup happens when a previous head is retired.
Material, posting receipts and Markdown live outside `work`.

### Retry an interrupted review at the same head

Gather fresh material for every required reviewer again and verify the PR still
has the same head. Confirm the worktree is clean at that head. Preserve the
whole partial area in a unique archive, then initialize an empty area:

```bash
set -eu
: "${HEAD_SHA:?Set HEAD_SHA to the full material head}"
AREA="scratch/pr-review/pr-<n>/work"
ARCHIVE=$(mktemp -d scratch/pr-review/pr-<n>/interrupted.XXXXXX)
mv "$AREA" "$ARCHIVE/work"
node "$SCRIPTS/review-init.mjs" --work-area "$AREA" --worktree "$WORKTREE" --repo mike-north/liquideck --pr <n>
```

Run every required reviewer again, including ones that finished before the
interruption, with the fresh material and no earlier findings. Retain the
archive; do not copy its partial logs into the new area. Update the required
reviewer list from that material before recording. If the head changed instead,
use the new-head procedure above. This retry preserves the interrupted evidence
while avoiding duplicate findings or verdicts at the same head.

## Complete every applicable review, then compare findings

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
count before adding the posting note. The preparation also compares the sets of
finding ids and reports `missingFindingIds`: a new synthetic result can replace
a lost finding without changing the count. Check `counts.json` before every post.
If counts differ or any raw id is absent, `post.sarif.json` puts the complete raw
list in a PR-scoped body appendix, retaining all fields and missing concerns.
Neither original logs nor the plugin's merged file are edited. Do not truncate
the list to fit a post: if the host refuses its size, save the full file and
report the posting failure.

The posting note includes `<!-- code-review:v1 finding:pr-review-pipeline part:1/1 -->`
so the poster recognises the consolidated review body as pipeline-owned. Counts
include verdict records; merge readiness uses **each raw reviewer's** verdict,
not a deduplicated summary or the draft's submission state. The coverage note
lists each reviewer's actual verdict too, so the poster's computed headline
cannot stand in for those individual results.

## Let the poster check pending-review ownership

Before posting, read the head and pending reviews through porcelain:

```bash
gh pr view <n> --repo mike-north/liquideck --json headRefOid,reviews > scratch/pr-review/pr-<n>/pending.json
```

Inspect `PENDING` entries for the `<!-- code-review:v1` body marker. A foreign
pending review stops the post when its body has no marker: save `review.md`
and `post.sarif.json`, tell the supervisor and return. If it has the marker,
use the normal poster below. Do not match comment ids or compare earlier body
receipts: the poster reads the pending review and its own complete comment list.

The plugin's `isPendingReviewFullyOurs` requires the marker in both the review
body and **every inline comment**. Its own marked draft is replaced normally,
including at a new head. An unmarked review or comment takes the foreign branch,
which exits 6 without replacing that review. On exit 6, stop, keep the files and
tell the supervisor; no other post is made. The check establishes marker ownership,
not content equality with an earlier draft. Code review's operation is unchanged.

A failed porcelain read, missing fields, 100 returned reviews, multiple pending
entries or a head mismatch stops this attempt. Draft handling is a posting
boundary, not an extra merge gate. No override flag is part of this procedure.

## Post once and retain the receipt

```bash
node "$SCRIPTS/post-review.mjs" --sarif scratch/pr-review/pr-<n>/post.sarif.json --repo mike-north/liquideck --pr <n> --dry-run > scratch/pr-review/pr-<n>/plan.json
node "$SCRIPTS/post-review.mjs" --sarif scratch/pr-review/pr-<n>/post.sarif.json --repo mike-north/liquideck --pr <n> > scratch/pr-review/pr-<n>/posted.json
cp scratch/pr-review/pr-<n>/post.sarif.json scratch/pr-review/pr-<n>/previous-post.sarif.json
```

Inspect the dry run before the single normal posting call. Copy the receipt only
after an entirely successful post; a partial post keeps the old receipt and is
reported for inspection. Recheck the pending review before the live call if
anything has intervened. The poster verifies the head and marker ownership at
mutation time. Never submit the pending review, approve, set a status or post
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

## Check posting preparation

The real-renderer regression uses the installed plugin selected by
`CODE_REVIEW_SCRIPTS`, the directory containing `render-review.mjs`. It never
searches a contributor's home. Include it with the same `SCRIPTS` directory the
review runner uses and an absolute temporary HOME:

```bash
HOME="$CHECK_HOME" CODE_REVIEW_SCRIPTS="$SCRIPTS" pnpm vitest run scripts/teaching-design-review scripts/api-review
```

When that environment variable is absent, only the installed-renderer case is
explicitly skipped; the offline preparation and instruction tests still run.
