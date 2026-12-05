---
name: plan
description: >-
  Use for /blueprint:plan, or when asked for a technical or design plan with
  workstreams, a multi-repo plan, a plan for hydra or another multi-agent
  executor, or to turn an existing spec into an executable plan. Not for a
  generic "plan a feature" brainstorm and not for designing or redesigning a
  screen.
argument-hint: "[--tier quick|full] [--ui none|S|full] [--for hydra|standalone] [--headless] [--seal] [--dir <plan dir>] [--resume <plan dir>] <goal or spec path>"
---
# Blueprint

`<skill dir>` is this skill's base directory. Script: `node <skill dir>/scripts/blueprint.mjs`. Templates: `<skill dir>/templates/`. References: `<skill dir>/references/`, each read only at the phase that names it.

## Hard rules
1. Recon before asking. Never ask what the repo answers. Read code only in a worktree at the fetched base sha.
2. Questions go only through AskUserQuestion, up to 4 per card, recommended option first. Budget: quick 1 card, after the draft (+1 only when an answer changes the draft); full 2, a 3rd only for an approach-changing finding or the mockup pick. `--headless`: ask nothing, tag `[assumption]`, fill Decisions Waiting; without `--dir`, no plan home stated or more than one repo = stop with one line.
3. The plan lives only under a path `home` printed with exit 0, and nothing is written before that: `home <repo>`; `home --no-repo` when the request names no repo and the goal does not change the cwd's repo; `home --check <dir>` for `--dir`. `home: not stated` = the setup card (where plans live; in a repo also "add the `Plans:` line to AGENTS.md?", listing the line for each option, "No" first), then `home --set <path>` (option 1 = `home --set .plans --exclude`; `--agents` only on that yes; `--agents` refused = show the line it printed, rerun without `--agents`). `home: refused` = print its line, offer its fix (add to info/exclude / another location / stop; from a stated line: no "another location", say which line to edit; from `--dir`: no question, stop), write nothing. Plan-home cards are outside the budget of rule 2. Never commit, push or open a PR with anything; never edit CLAUDE.md or .gitignore; AGENTS.md changes only through `home --set --agents`.
4. No two workstreams share files unless ordered by `after` in one repo. Hot files belong to no workstream.
5. For hydra: edit only `hydra-args.json` and `briefs/<id>.md`, then `render`. Never write `null` or `[]`. One absolute path per repo.
6. Records decisions, paths, signatures and values. Never code bodies.
7. Never show the approval card with a failing `lint`. Only `seal` writes `seal.json`.
8. No AI attribution and no `.claude/` path in any text bound for a repo.

## Path by tier
| Tier | Phases | Files | Cards |
|---|---|---|---|
| quick | triage, fetch, inline reads, draft, lint, one card (read check, blockers, approval), seal | plan.md, recon.json, facts.md | 1 (+1) |
| full | P0 to P5 below | per target | 2 (+1) |

Dials, printed at triage with a one-line reason each; a flag or card 1 overrides any of them. Tier: `quick` only when one repo, about 5 files or fewer, one workstream, no triggered section and the target is not hydra; otherwise `full`. Unsure: `quick`, and step up when recon shows a trigger. UI: `none` skips every design step, `S` is 3 to 5 bullets in plan.md, `full` writes ux.md. Heuristic: `yes` for classifiers, language rules, guards and parsers of model text. Target: `hydra` when hydra is installed and the plan has 2 or more workstreams or repos, or the user asked for it (`--for hydra`); otherwise `standalone`. Hydra counts as installed when the hydra plugin is found (`--hydra <dir>`, a `hydra=` line in `~/.config/blueprint/config`, the highest hydra version in the plugin cache). A hydra-targeted plan cannot be sealed when hydra with `check-args.mjs` is not installed: print "update hydra". A found hydra without `check-args.mjs` keeps the hydra target and its reviewer.

Subagents never ask the user; they return questions and the coordinator batches them into the cards.

## Script
`render <plan dir>` (hydra target only) writes `launch.json` and the marked region of plan.md. `lint <plan dir>` prints one line per check, `<id> pass | fail | not-run  <message>`. It reads `recon.json` as `{"host": <repo or null>, "repos": {"<absolute repo path>": {"key", "base", "baseSha", ...}}}` and each `facts.md` line as `F-001 <key> <path>:<line> | <that line at baseSha>`. A literal `<...>` value goes in a code span; any other `<...>` is an unfilled slot. `seal <plan dir>` runs `lint` (and hydra's `check-args.mjs` for a hydra target), refuses on any fail or required not-run, writes `seal.json`. `list` prints every plan with status (`draft | sealed | stale | handed`), date and host repo. `home <repo or dir>`, `home --no-repo`, `home --check <dir>`, `home <repo or dir> --set <path> [--exclude] [--agents]`, `home --no-repo --set <path> [--exclude]`. `home` prints `home: <absolute path> (from AGENTS.md | CLAUDE.md | map)` or `(from --dir)` with exit 0, `home: not stated` with exit 1, or `home: refused, <reason> (from <source>)` with exit 1. Exit 2 is a usage or input error.

## Quick path (complete)
1. Resolve the plan home (rule 3); print dials, plan home and the estimate. 2. `git fetch` (failure = stop, "not fresh"); record base and base sha. Checkout at that sha: read in place. Otherwise: one worktree at the sha under the OS temp dir, read there, remove it. Write `recon.json` (host; per repo key, base, baseSha; shape under Script) and the cited lines to `facts.md`. 3. Fill `templates/quick.md` on the recommended defaults, 80 lines at most; open points go to Decisions Waiting. 4. `lint`. 5. One card: echo and the Read-me-first block as text above it; question 1 "Approve this plan?" (if auto-triggered and trivial, option 1 is "This is trivial, skip planning?"), then "Is this read right?" and the blockers, drafted default first. 6. All first options: `seal`. Any other answer: redraft, `lint`, one more approval card, then `seal`. 7. Print "Execute inline."

## Full path
P0 Triage: no goal -> `list` picker (this repo's plans first, newest first). Remove leftover recon worktrees named in the `recon.json` of listed plans and of the `--dir` or `--resume` plan dir (directory already gone: `git worktree prune` in that repo). Read the request and any spec, including `docs/superpowers/specs/*-design.md`. No repo when the request names none and the goal does not change the cwd's repo; unclear = the cwd's repo is the host. One repo: it is the host. More than one: the provisional host is the session's repo if it is in the plan, else the first repo named, and card 1 asks. Resolve the plan home (rule 3).
Setup card for a repo: "Where do plans for `<repo>` live?" (`.plans/` in this repo, hidden from git / `~/plans/<repo name>/` / another path) and "Also add this as a `Plans:` line to `AGENTS.md`?" (No, keep it on this machine / Yes, add the line; its text lists the line each answer adds and says the edit stays uncommitted). No AGENTS.md: "No `AGENTS.md` here. Create one holding this line?", "No" first. Symlinked AGENTS.md: no second question; print the line once. Repeat the line `--agents` printed in the next message. No repo: one question, "Where do plans with no git repo live?" (`~/plans/` / another path), then `home --no-repo --set <path>`.
Fix offer on `home: refused`: one question, add the path to info/exclude (`home --set <path> --exclude`) / pick another location / stop. Stop on the host question's refusal: move nothing, print `stopped: draft kept at <plan dir> (continue with --resume)`.
Headless stops, nothing more written: `no plan home: add a "Plans:" line to AGENTS.md or pass --dir`; no repo: `no plan home: pass --dir`; two or more repos without `--dir`: `no host for a multi-repo plan: pass --dir`.
Create `<plan home>/YYYY-MM-DD-<slug>/` (`--dir`: exactly that dir). Print the dials, `plan home: <path> (host: <repo>, from <source>)` (multi-repo: `host: <repo>, provisional`) and `estimate: ~N cards, ~M min` (`+N plan-home cards` when shown).
P1 Recon: fetch (failure = stop, "not fresh"), worktree per repo at base sha under the OS temp dir (`blueprint-recon/<slug>-<repo>`), explorers with factual questions and the worktree path only, never the checkout: 2, plus one per extra repo. They return `F-` lines for facts.md. Write recon.json: `host` (null with no repo or a multi-repo `--dir`) and `repos`, keyed by absolute repo path, each with `key`, `base`, `baseSha`, `gate`, `harness` (file name or null), `surface` (`web | native | desktop-renderer | terminal | none`), `worktree`; note any DESIGN.md or PRODUCT.md. Remove worktrees. Done when current behaviour and blast radius fit in 5 lines. `--headless`, no `--dir`, and a second repo found: remove the worktrees, delete the plan dir P0 made in this run, stop with the one line.
P2 Card 1: echo of about 200 words as text (what, who, why, what recon found, the dials), then the card in the same message. Question 1 "Is this read right?". More than one repo and no `--dir`: question 2 is always "Which repo hosts this plan?", provisional host first; any other answer = `home` for that repo, move the plan dir there, fix `host` in recon.json. Then the approach pick (minimal change recommended; rejected approaches recorded) and blockers; a blocker that does not fit is drafted on its default and listed under Decisions Waiting. Never ask facts. Append answers to decisions.md at once (`templates/decisions.md`).
P3 Draft: fill `templates/plan.md`; file structure first, then workstreams from it. Hydra target: read `references/hydra.md`. Stand-alone: `## Tasks`, each with `Run:` / `Expected:`. Triggers, two or more repos, or heuristic: `references/sections.md`. UI not none: `references/design-ux.md`. Then `render` (hydra target), `lint` until exit 0.
P4 Review: read `references/review.md`. One reviewer. Fold once.
P5 Approve: `lint`; SendUserFile plan.md (+ ux.md, mockups); Read-me-first block as text; approval card: "Approve this plan?" (hydra target: the text adds "Hydra will push feature branches and open PRs. PRs stay unmerged.") with Approve only / Approve with changes / Keep planning; hydra target: launch choices (`references/hydra.md`); up to two open items that are the user's call, more in one follow-up batch. Changes: redraft, `lint`, one more approval card. On approve, hydra target: write launch choices into `hydra-args.json` and `decisions.md`; `render`. Then `seal`; print the handoff and actual cards and minutes next to the estimate.

## Handoff
Hydra target: the exact line `/hydra:run <absolute plan dir>`, plus "start it in a fresh session". Nothing is launched. Stand-alone quick: "Execute inline." Stand-alone full: one recommendation with its reason, inline, superpowers (it reads the `### Task N:` headings and checkbox steps), or `/savvy-flow` with `plan.md` as the task. Invoked inside plan mode: end with `ExitPlanMode` showing the Read-me-first block; never otherwise. Headless: the paths and the Decisions Waiting list; no card, no seal unless `--seal`.

## Models
Explorers sonnet. Reviewer: `hydra:reviewer` on fable when hydra is installed, else Explore on opus. Fable unavailable: the same agent on opus. Write the model that ran into `review.json` and the plan's `review:` frontmatter key. Name the model on every spawn. Never below sonnet.
