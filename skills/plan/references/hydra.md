# Hydra target

Read at P3 when the target is hydra, and again at P5 for the launch choices.

## Read from the installed hydra, never copied here
Hydra's skill dir is found in this order: the `--hydra <dir>` flag, a `hydra=` line in `~/.config/blueprint/config`, the highest hydra version in the plugin cache. Hydra counts as installed when the hydra plugin is found this way. A hydra-targeted plan cannot be sealed when hydra with `check-args.mjs` is not installed: print "update hydra". A found hydra whose skill dir lacks `check-args.mjs` does not make the target standalone, and the reviewer stays `hydra:reviewer` on fable; only the seal refuses, with "update hydra".

- Core arg names and defaults: the `| arg | default | meaning |` table in hydra's `SKILL.md`, found by that header row, never by line number.
- Optional arg names and sizing: `references/args-and-sizing.md` in hydra's skill dir (the optional args, then "Size" and "Time estimate"). Fill the plan's `sizing:` frontmatter and the Read-me-first `Sizing:` line from it, labelled an estimate. Hydra absent: `sizing: n/a (hydra not installed)`.
- The default hot list: `node <hydra skill dir>/check-args.mjs --hot` prints it as a JSON array.
- Never parse hydra's `workflow.js`.

## hydra-args.json: what the planner writes
Pure hydra args: exact field names, unset keys left out, no brief text.

- `id`, `repo`, `featureBranch`, `branch`, `model`, `gate` (every workstream): always. `model` is `sonnet` or `opus`. `branch` is `<featureBranch>--<id>` and never ends in `--docs` or `--wbfix<n>`.
- `brief`: never. `render` inlines `briefs/<id>.md` into `launch.json`.
- `base`: only when it is not `main`. All workstreams of one repo agree on `base` and `featureBranch`.
- `files`: on every workstream once any has one, never empty. Two workstreams of one repo overlap only when ordered by `after`.
- `after`: when a workstream needs another's merged code; ids in the same repo, no cycle.
- `reviewModel` (`sonnet`, `opus` or `fable`): only to override hydra's default.
- `checks`, `quickGate`, `lite`, `knownRedChecks`: only when the plan has a source for them. Propose `quickGate` when the full gate runs over 2 min.
- `humanCheck`: one non-empty string per UI workstream, joined from its by-eye verify lines, unless by-eye was declined on the approval card (headless: none).
- `acceptance`, `decisionLog` (top level): absolute paths of the plan dir's `cases.md` and `decisions.md`. The plan dir may sit in the host repo's checkout; it is git-ignored there, and hydra's agents read both files by absolute path from their own worktrees.
- `stopRule` (top level): for heuristic work; add "an unmet brief criterion" when any workstream is not heuristic.
- `cycles`, `maxCycles`, `tokenBudget`, `tokenReserve`, `localOnly`: only from the user's approval-card answers.
- `wbRounds`, `wbReviewModel`: rarely, audit-only plans.
- `repos[]` (`repo`, `hot`, `regen`, `smoke`, `smokeTimeout`, `copyExcluded`, `commitPrefix`, `reviewSharedEdits`): when recon found a source. `hot` replaces the default list, so write the `--hot` list plus the additions.
- `docsRepos[]` (`repo`, `featureBranch`, `base`, `gate`): from "Docs to update" when it differs from the touched repos.

## Emit rules
- Never write `null` or `[]`. `after: []`, `files: []` and `checks: []` throw in hydra; `hot: null` replaces the default list and breaks later.
- One absolute path string per repo, identical in `workstreams[]`, `repos[]`, `docsRepos[]` and `seal.json`. Hydra keys repos by the string with only trailing slashes stripped, so a second spelling silently drops that repo's settings.
- Left to hydra's coordinator at launch, never written: `skillDir`, `repos[].knownRed`, `agentTypes`, `stepTool`.
- Run-time only, never written: `dropped`, `humanChecks`, `decisions`, `resume`, `carryForward`, `stage`.
- One run over every repo, so hydra's cross-repo contract check fires. Split into ordered runs only when a workstream needs another repo's merged code; record why in `decisions.md`. The split closes with one `stage: "wholeBranch"` run that hydra's coordinator starts.
- Hot files belong to no workstream. Their edits are `Shared edits:` lines in the briefs: shared edits are not a hydra input arg, hydra's authors return `sharedEdits: [{file, intent}]` at run time, and hydra's brief review checks the brief lines.

Example (two repos, one field):

```json
{
  "acceptance": "/repos/server/.plans/2026-12-04-profile-field/cases.md",
  "decisionLog": "/repos/server/.plans/2026-12-04-profile-field/decisions.md",
  "repos": [ { "repo": "/repos/server", "regen": "npm run gen:types" } ],
  "workstreams": [
    { "id": "srv-field", "repo": "/repos/server", "featureBranch": "feat/profile-field",
      "branch": "feat/profile-field--srv-field", "model": "sonnet",
      "files": ["src/api/profile/", "test/api/profile/"], "gate": "npm run lint && npm test" },
    { "id": "web-field", "repo": "/repos/web", "featureBranch": "feat/profile-field",
      "branch": "feat/profile-field--web-field", "model": "sonnet",
      "files": ["src/profile/"], "gate": "npm run lint && npm test && npx playwright test",
      "humanCheck": "open /profile; the new field shows and saves" }
  ]
}
```

## Brief skeleton (`briefs/<id>.md`)
One file per workstream id; the file name equals the id in `hydra-args.json`.

```markdown
# Brief: <id> | <title>
Goal: <one or two sentences>
Files you own: <same as files[]>. Everything else is off-limits.
Shared edits: <file>: <intent>, placed <relative to what>   (hot files; you return these as sharedEdits)
Global constraints: <exact values: limits, names, versions, env vars>
Interfaces: Consumes <signature> · Produces <signature>
Contracts: Contract C1 (decisions.md) · sibling <id> expects <what> · merges first: <id>
Pre-existing tests or snapshots you may change: <names> | none
Done when:
- Run: `<cmd>` Expected: `<output>`
Design handoff: <state lines, copy, data bindings, a11y lines, token delta, mockup path; "the written spec wins on conflict"> | no UI
Conventions you cannot see: <from the repo's CLAUDE.md / AGENTS.md, inlined>
Stop rule: <first brief only, heuristic work>
```

## Launch choices (approval card, hydra target)
The second question of the approval card. Options, first recommended:

1. Hydra defaults, plus "with by-eye check" at UI full when not headless (on by default, declinable per plan).
2. Hydra defaults without by-eye check.
3. Local only, nothing pushed.
4. Customize: one follow-up batch for a cycles floor and a token cap.

Write the answer into `hydra-args.json` (by-eye: `humanCheck` per UI workstream, declined: none; local only: `localOnly: true`; a floor: `cycles`, written only when the user named one, the planner never picks one; a token cap: `tokenBudget`) and as a `D-` line in `decisions.md`. Then `render` and `seal`. Hydra's own confirm step then only prints agent types and sizing.

Launch is two steps: the handoff prints `/hydra:run <absolute plan dir>`, and the user starts it in a fresh session. Nothing is launched from here.

## What hydra checks
`seal` runs `node <hydra skill dir>/check-args.mjs <plan dir>/launch.json`, which prints exactly `PASS` and exits 0, or prints the failure lines and exits 1. Any non-zero exit (2 is a usage error or unreadable input) refuses the seal, and the output is printed. At launch hydra runs `node <hydra skill dir>/check-args.mjs <plan dir>`, which prints exactly three lines:

```
args: PASS|FAIL …
seal: fresh|stale (<file>)|none
plan review: skip|run (<reason>)
```

`plan review: skip` needs the review record of `references/review.md`.
