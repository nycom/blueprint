# Triggered sections, cross-repo rules, heuristic cases

Read at P3 (full tier) when a trigger below is true, when the plan spans two or more repos, or when heuristic is `yes`.

## Triggered sections
A section exists in `plan.md` only when its trigger is true, found in recon or in the request. No "N/A" lines, no empty headings. Each goes where the template has `## <Triggered sections, only those whose trigger is true>`.

| Trigger | Section |
|---|---|
| A trust boundary changes | Security: what can go wrong, mitigation, per changed boundary |
| Schema or API change | Migration: expand, migrate, contract; each step marked reversible or not |
| Cache added or changed | Caching: key, TTL, invalidation, stale tolerance |
| Concurrent writers or async handlers | Concurrency: shared state, ordering, races the tests must pin |
| An LLM is in the path | AI boundary: deterministic code owns auth, math, state; fallback; spend limit |
| New deployable or datastore | Capacity estimate, failure-mode table, rollback |
| Cross-repo contract change | Contract delta (written once in `decisions.md`), merge order, partial-landing line per pair (below) |
| One-way door (data model, public API, storage engine, vendor lock-in) | ADR block in `decisions.md` plus an alternatives table including "do nothing" (below) |

## Cross-repo rules
For every plan over two or more repos. `lint`'s `contract` check holds the presence rules; whether a step is adequate is the reviewer's call.

- The contract delta is written once, in `decisions.md`, never restated in a brief or in `plan.md`:
  ```
  CONTRACT C1: <title>
  <the delta: fields, types, optionality, who owns the file>
  ```
- One `PAIR` line per pair of workstreams that share a contract, with the partial-landing part always present:
  ```
  PAIR srv-field web-field | contract: C1 | safe if only the first repo lands: yes, because <reason>
  PAIR cfg-key srv-field | contract: C2 | safe if only the first repo lands: no, because <reason>
  ```
- A `no` needs its expand-then-contract line: `Expand-then-contract C2: <the step that makes it safe>`.
- One merge-order line: `Merge order: 1) <contract owner PR> 2) re-vendor and digest refresh in <consumers> 3) <consumer PRs>`.
- Both briefs of a pair cite the contract by id on their `Contracts:` line (`Contract C1`), with what the sibling expects and which merges first. A stand-alone plan has no briefs: its tasks in `plan.md` cite it.
- `plan.md`'s pair table has one row per pair that shares a file, a hot file or a contract. It is input to hydra's brief review, not a replacement for it.

## One-way doors
The `D-` line ends `door: one-way`, followed by an ADR block in `decisions.md`:

```
ADR D-002: <title>
Decided: <1 to 3 sentences>. Rejected: <option> because <reason>.
Confirmation: `<check that proves adherence>`
```

`plan.md` carries an alternatives table for it, with "do nothing" as one row.

## Heuristic work
`heuristic: yes` covers classifiers, language rules, guards and parsers of model text.

- Write `cases.md` from `templates/cases.md`: rows with field inputs (real inputs recon found) plus about 40 negatives, each with its source (`field`, `negative` or a decision id).
  ```
  | C-001 | <input or state> | <expected action or output> | field |
  ```
- Name a `stopRule` in `hydra-args.json` and on the first brief's `Stop rule:` line.
- Scope is frozen after approval.
- The wall-time estimate is multiplied by 3.
- To accept a failing row, change the table, never the log.

`cases.md` is also written for a plan that is not heuristic when it has acceptance rows; then `acceptance` points at it.
