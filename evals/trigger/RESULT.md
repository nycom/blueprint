# Trigger and near-miss spike with a second plugin loaded

Date: 2026-12-05 (UTC)

Decision: DELETE. The four cases were not run and their files are removed. Only this file is kept.

## Load check (one invocation)

Command, run once from the repo root against a scratch copy of the first case, which listed `plugins: [superpowers@claude-plugins-official]`:

    claude plugin eval . --case 'plan-for-hydra' --runs 1 --ablation none --max-cost-usd 0.30 --trust-plugin --no-publish

Runner output:

    case "plan-for-hydra": plugins entry "superpowers@claude-plugins-official" does not exist
    0 case(s) · 0s · $0.00
    Couldn't load 1 case file

Runner-reported cost: $0.00. The run stopped at case loading, before any model call.

## Why the cases are deleted

The case-level `plugins` list takes filesystem paths: each entry is resolved against the case directory and must exist inside the plugin under test. A marketplace id is read as a relative path and fails. A second plugin therefore loads only by path, and an absolute or relative local path would break the scrub (and does not exist on another machine). The brief says to run nothing further in that case and to delete the cases.

## Grader check

The schema does allow naming the skill: `tool_used` accepts `input_match`, a regular expression tested against the tool call's input text, so `tool: Skill` with `input_match: 'blueprint:plan'` (min 1 for the positive case, min 0 and max 0 with `arm: both` for the negatives) can tell this skill from another plugin's skill. That part held; the load of the second plugin is what failed.

## Per-case selection results

| Case | Prompt | Expected | Result |
| --- | --- | --- | --- |
| plan-for-hydra | plan for hydra: add field X across two repos | selected | not run |
| plan-a-feature | plan a feature | not selected | not run |
| redesign-settings | redesign the settings panel | not selected | not run |
| plan-my-vacation | plan my vacation | not selected | not run |

## Cost

Load check $0.00; four cases x 3 runs not run, $0.00. Total $0.00 of the 3 USD ceiling.

The near-miss selection with another plugin loaded stays untested. It can be revisited if the runner accepts marketplace ids in `plugins`.
