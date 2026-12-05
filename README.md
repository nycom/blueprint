# blueprint

`/blueprint:plan` turns a goal or an existing spec into a reviewed technical and design plan that an executor can run without guessing.

Not released yet: 0.1.0 is in progress.

## What it does

One command, one skill:

- Reads the code first, in throwaway worktrees at a freshly fetched base commit, so it never asks what the repo already answers.
- Asks at most two cards of questions (quick tier: one), recommended option first.
- Writes workstreams with disjoint file sets, plus `decisions.md`, and `cases.md` / `ux.md` when the work needs them.
- Has one independent reviewer check a full-tier plan before you see the approval card.
- Seals the approved plan (`seal.json`), so a later edit to any sealed file shows as `stale`.
- For hydra it writes hydra's own args (`hydra-args.json`, one brief per workstream, rendered into `launch.json`), checked by hydra's own `check-args.mjs`.

It never commits, pushes or opens a PR, and never edits `CLAUDE.md` or `.gitignore`.

```
/blueprint:plan [--tier quick|full] [--ui none|S|full] [--for hydra|standalone] [--headless] [--seal] [--dir <plan dir>] [--resume <plan dir>] <goal or spec path>
```

Run with no goal to pick an open plan from a list.

## Install

Install from one channel only:

- this repo's own marketplace:

  ```
  claude plugin marketplace add nycom/blueprint
  claude plugin install blueprint@blueprint
  ```

- or a marketplace that lists it.

Never enable it from both. For development, a local marketplace entry that points at a checkout is fine, but never enable it next to a public channel: two enabled copies of the same plugin load twice.

## Where plans live

Each plan is a directory, `<plan home>/YYYY-MM-DD-<slug>/`. The plan home belongs to the repo that hosts the plan. Plan files are never visible to git: blueprint refuses a plan home that git would commit, before it writes anything.

### The `Plans:` line

A repo states its plan home with one line at column zero in `AGENTS.md` (or `CLAUDE.md`) at the repo root:

```
Plans: .plans
```

| Value | Means |
|---|---|
| `Plans: .plans` | relative: resolved against the repo root |
| `Plans: ../plans/server` | relative, and it may leave the repo |
| `Plans: ~/plans/server` | under your home directory |
| `Plans: /srv/plans/server` | absolute |

Backticks around the path are optional. The first matching line wins; `AGENTS.md` is read before `CLAUDE.md`, and only the files at the repo root are read. The line names no tool, so it reads as a plain repo convention.

Lookup order: `--dir <plan dir>`, then `AGENTS.md`, then `CLAUDE.md`, then the local map `~/.config/blueprint/homes.json`. A stated line wins over the map.

### The setup card (once per repo)

When a repo states no plan home and the map has none, the first plan in that repo shows one setup card:

1. Where do plans for this repo live? `.plans/` in this repo, hidden from git (recommended) / `~/plans/<repo name>/`, outside the repo / another path.
2. Also add this as a `Plans:` line to `AGENTS.md`? "No, keep it on this machine" is first.

The answer is always stored in the local map, so the card is asked once per repo on each machine. "Yes, add the line" also appends the `Plans:` line to `AGENTS.md` in the working copy and prints the exact line. It stages nothing and commits nothing: committing the line is up to you. Until you do, a broad `git add -A` or `git commit -a` would pick it up, and a `git checkout` of the file drops it (the map still answers on this machine).

Plans with no git repo behind them share one home, asked once per machine (`~/plans/` recommended).

### `.plans/` and `git clean`

The `.plans/` option adds `.plans/` to the repo's `.git/info/exclude`: local to this clone, shared by its worktrees, nothing to commit. An ignored directory is still deleted by `git clean -fdx` (and by deleting the checkout), seals included. If you run `git clean -fdx`, choose a plan home outside the repo, such as `~/plans/<repo name>/`.

When a stated or stored plan home is inside a repo and not ignored, blueprint refuses with one line and offers to add it to `.git/info/exclude`. It never writes a `.gitignore` line.

### Multi-repo plans

A plan over several repos lives in one host repo's plan home; card 1 asks which repo hosts it. The other repos get no file. `/blueprint:plan` with no goal lists plans from any of their repos.

### Headless

`--headless` asks nothing: assumptions are tagged `[assumption]` and open questions go to the plan's Decisions Waiting list. It never asks for or guesses a plan home, never edits `AGENTS.md` or `.git/info/exclude`, and needs a stated home (a `Plans:` line or a map entry) or `--dir <plan dir>`. A multi-repo plan always needs `--dir`. Otherwise it stops with one line:

```
no plan home: add a "Plans:" line to AGENTS.md or pass --dir
no plan home: pass --dir
no host for a multi-repo plan: pass --dir
```

## Handoff

- **Hydra target** (hydra is installed and the plan has two or more workstreams or repos, or you passed `--for hydra`): after approval it prints the line `/hydra:run <plan dir>` to start in a fresh session. Nothing is launched. A hydra-targeted plan is sealed only when the installed hydra ships `check-args.mjs`; otherwise `seal` refuses with "update hydra".
- **Stand-alone target:** blueprint works without hydra. The plan carries `### Task N:` sections with `Run:` / `Expected:` lines, for inline execution or any plan executor that reads that format.

## Evals

`evals/` holds cases for `claude plugin eval`, run by hand before a release. The evals cover the fallback design path only: when impeccable or frontend-design is installed, the design work is delegated to it, and that path is checked by hand.

## Checks

```
node --test 'test/*.test.mjs'
claude plugin validate .
```

The plan-dir script itself, `node skills/plan/scripts/blueprint.mjs`, has `render`, `lint`, `seal`, `list` and `home`; `lint <plan dir>` prints one line per check. The stable outputs that downstream converters may rely on are in [CONTRACT.md](CONTRACT.md).

## License

MIT
