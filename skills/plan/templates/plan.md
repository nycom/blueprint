---
tier: full
target: hydra            # hydra | standalone
ui: none                 # none | S | full
mode: Operate            # one word, only when ui is not none
heuristic: no
ux_by: none              # none | impeccable | frontend-design | fallback
review: none             # none | fable | opus; the model that reviewed this plan, set at P4
sizing: <agents ~N, wall ~M min> | n/a (hydra not installed)
---
# <Feature> Plan

## Read me first
<at most 15 lines; reused verbatim as the approval summary>
Goal: <one sentence>
Dials: tier full · ui S · heuristic no · target hydra
Approach: <picked> because <reason>. Rejected: <option> because <reason>.
Workstreams by repo: <repo>: <ids> · <repo>: <ids>
Waits on the user: <items or none>
Sizing: ~<N> agents, ~<M> min wall (estimate)

## Context and current behaviour
<5 to 10 lines, each fact cited by F-id>

## Goals and non-goals
- Goal: <measurable>
- Non-goal: <plausible goal left out>
- Abandoned: <option> because <reason>

## Approach
<what changes, in prose; signatures, paths and values, never code bodies>

## File structure
| Path | Create / Modify | Responsibility | Workstream | Hot |
|---|---|---|---|---|

<!-- blueprint:generated:start -->
Generated. Change it through chat, `hydra-args.json` or `briefs/<id>.md`, then re-render.
| ID | Repo | Files | After | Model / Review | Gate |
|---|---|---|---|---|---|
<!-- blueprint:generated:end -->

## Pair table
<input to hydra's brief review; one row per pair that shares a file, a hot file or a contract>
| Pair | Shares | Each expects | Edit placement | Merges first |
|---|---|---|---|---|

## Verification
Gate per repo: `<full gate>` (quickGate proposed when the gate is over 2 min)
Acceptance: cases.md (<n> rows) | none
By-eye checks: <from ux.md verify lines marked by-eye> | none

## <Triggered sections, only those whose trigger is true>

## UI (ui: S only)
- <3 to 5 bullets: surface, states touched, token delta or "inherit", a11y lines touched>

## Risks
| Risk | Early signal | Mitigation |
|---|---|---|

## Docs to update
| Repo | Doc path | Which behaviour changed |
|---|---|---|

## Decisions Waiting
- [ ] <question only the user can answer> | recommended: <default> | blocks: <id>

## Tasks            (standalone target only; absent for hydra)
### Task 1: <walking skeleton>
Files: Create `path` · Modify `path` · Test `path`
Interfaces: Consumes `fn(a: T) -> U` · Produces `fn2(...)`
- [ ] <one action with a checkable result>
- [ ] Run: `<cmd>` Expected: `<output>`
