# Review

Read at P4, full tier only. One reviewer per plan, before the approval card; none at quick. No second review.

## Who reviews
| Condition | Agent | Model |
|---|---|---|
| Hydra installed | `hydra:reviewer` (or the bare `reviewer` if the user has one) | fable |
| Hydra absent | the built-in read-only `Explore` | opus |
| Fable unavailable | the same agent as above | opus |

Name the model on the spawn. A review on opus is recorded as `model: opus` in `review.json` and `review: opus` in the plan's frontmatter, so the plan shows an Opus review; hydra then runs its own plan review as the second check.

## Before the spawn
Hydra installed: run `node <hydra skill dir>/check-args.mjs <plan dir> --structural`. On exit 0 it prints one JSON line:

```
{"structuralSha":"…","casesSha":"…","decisionsLines":N,"decisionsPrefixSha":"…"}
```

Keep those four values exactly as printed; never compute them yourself. Any other exit (exit 2: no `hydra-args.json`, as in a stand-alone plan) means no hash keys in `review.json`. Hydra absent: no hash keys.

## The prompt
Give the reviewer the absolute plan dir and say: read-only; read `plan.md`, `decisions.md`, `facts.md`, `recon.json` and, where present, `cases.md`, `ux.md`, `hydra-args.json` and `briefs/`; read code only at each repo's `baseSha` from `recon.json` (`git show <baseSha>:<path>`), never a checkout.

- Hydra installed: hydra's six risks (file overlap and hot files; boundaries and coupling; cross-repo contracts and merge order; YAGNI; facts read from a sibling checkout; stacked-slice rules), plus "what would a builder have to guess?"
- Hydra absent: "what would a builder have to guess?", plus file overlap and YAGNI.
- UI full, either way: "which screen state, copy string or data source would a builder have to guess?"
- Also the judgment checks no script makes: a missed trigger, prose that contradicts the generated table, a task without `Run:` / `Expected:`, a brief clause that adds behaviour the plan does not state.

The required output, one line per finding and nothing else:

```
RISK <n> | <critical|major|minor> | <file or section> | <text>
```

Skip style. A point only the user can decide is a finding that says so. No findings is a valid result.

## review.json
Write `<plan dir>/review.json` when the reviewer returns, before folding anything in:

```json
{ "model": "fable", "agent": "hydra:reviewer",
  "structuralSha": "…", "casesSha": "…", "decisionsLines": 12, "decisionsPrefixSha": "…",
  "findings": ["RISK 1 | major | briefs/web-field.md | …"] }
```

- `model`: `fable` or `opus`, the model that ran. `agent`: the agent type that ran (`hydra:reviewer`, `reviewer` or `Explore`).
- The four hash keys: the `--structural` line, copied as printed. Omitted when hydra is absent or the command did not exit 0.
- `findings`: the RISK lines, verbatim.
- Set the plan's `review:` frontmatter key to the same model.

Hydra skips its own plan review only for a fable review by `reviewer` or `hydra:reviewer` whose hashes still match: a later structural change to `hydra-args.json`, any change to `cases.md` or an edit to the decision lines it saw means hydra reviews again. Appending to `decisions.md` keeps the skip.

## Fold in once
Each finding is folded in (edit the sources, `render`, `lint`), declined with a one-line reason, or queued for the user: up to two ride on the approval card as open items, more go to one follow-up batch. An approach-changing finding may take the third card. No second review after folding.
