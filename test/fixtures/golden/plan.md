---
tier: full
target: hydra
ui: full
mode: Operate
heuristic: no
ux_by: fallback
review: fable
sizing: agents ~6, wall ~40 min
---
# Profile Display Name Plan

## Read me first
Goal: users can set a display name and see it on their profile page.
Dials: tier full · ui full · heuristic no · target hydra
Approach: add the field to the profile API, then show and edit it in the web profile form, because both repos already own the profile. Rejected: a separate settings page because it doubles the surface.
Workstreams by repo: server: srv-field · web: web-field
Waits on the user: none
Sizing: ~6 agents, ~40 min wall (estimate)

## Context and current behaviour
- The profile API returns the stored profile by id (F-001).
- The profile form lists its fields in one array (F-002).

## Goals and non-goals
- Goal: a display name round-trips through the API and the form.
- Non-goal: changing how profiles are stored.
- Abandoned: a separate settings page because it doubles the surface.

## Approach
`getProfile(id)` gains `displayName: string`, empty when unset (Contract C1). The web form adds `displayName` to its field list and the profile page shows it.

## File structure
| Path | Create / Modify | Responsibility | Workstream | Hot |
|---|---|---|---|---|
| server `src/api/profile/` | Modify | return and store displayName | srv-field | no |
| server `test/api/profile/` | Modify | API tests for displayName | srv-field | no |
| web `src/profile/` | Modify | form field and profile display | web-field | no |

<!-- blueprint:generated:start -->
Generated. Change it through chat, `hydra-args.json` or `briefs/<id>.md`, then re-render.
| ID | Repo | Files | After | Model / Review | Gate |
|---|---|---|---|---|---|
| srv-field | /repos/server | `src/api/profile/`, `test/api/profile/` | - | sonnet / default | `npm run lint && npm test` |
| web-field | /repos/web | `src/profile/` | - | sonnet / default | `npm run lint && npm test && npx playwright test` |
<!-- blueprint:generated:end -->

## Pair table
| Pair | Shares | Each expects | Edit placement | Merges first |
|---|---|---|---|---|
| srv-field web-field | Contract C1 | web reads displayName from getProfile | server adds the field, web reads it | srv-field |

## Verification
Gate per repo: `npm run lint && npm test` (server), `npm run lint && npm test && npx playwright test` (web)
Acceptance: cases.md (2 rows)
By-eye checks: profile/error

## Risks
| Risk | Early signal | Mitigation |
|---|---|---|
| An older web build ignores the new field | the field is missing on the page | the field is optional to read |

## Docs to update
| Repo | Doc path | Which behaviour changed |
|---|---|---|
| none | - | - |

## Decisions Waiting
- none
