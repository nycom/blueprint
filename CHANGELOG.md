# Changelog

## 0.1.0 (unreleased)

- Plugin manifests, the repo's own marketplace, MIT license and CI (tests, `claude plugin validate`, a check of the golden `launch.json` against the latest hydra release).
- `/blueprint:plan` skill: hard rules, quick and full paths, the plan-home rules and the setup card, and four references (hydra target, triggered sections, design and UX, review).
- Five plan templates: `quick.md`, `plan.md`, `decisions.md`, `cases.md`, `ux.md`.
- `blueprint.mjs` (node stdlib only): `home` (plan-home lookup, local map, commit guard, `--set`, `--exclude`, `--agents`, `--check`, `--no-repo`), `render`, `lint` with nine checks, `seal` (runs hydra's `check-args.mjs` for a hydra target) and `list`.
- Tests: seeded fixtures per check, a meta-test, a golden plan dir with contract tests, plan-home fixtures, a SKILL.md size test and a whole-repo scrub test.
- Evals: the question-tool spike, the trigger spike result, and three retro replay cases (`retro-a`, `retro-b`, `retro-c`).
- README and CONTRACT.md: install, plan homes, handoff, and the stable plan-dir outputs for downstream converters.
