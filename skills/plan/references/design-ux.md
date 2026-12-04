# Design and UX

Read at P3 when UI is `S` or `full`.

## UI S
No `ux.md`. `plan.md`'s `## UI` section holds 3 to 5 bullets: the surface, the states touched, the token delta or "inherit", the accessibility lines touched. The frontmatter `mode:` is one word.

## UI full: who writes `ux.md`
- **impeccable or frontend-design installed:** delegate design authoring to it. The design brief, visual direction, mockups, DESIGN.md, PRODUCT.md and the generic-look check come from it. Its questions count against the same card budget. Its critique is offered after merge and never run silently.
- **Neither installed:** the inline fallback below fills the same slots.
- An existing DESIGN.md or PRODUCT.md (noted in recon) is inherited, never competed with.
- Set `ux_by:` in the plan's frontmatter and `Produced by:` in `ux.md` to `impeccable`, `frontend-design` or `fallback`.

Either way the planner owns only the slots of `templates/ux.md`; that is what builders would otherwise guess.

## The fallback
Read the touched screens and components in the recon worktree first, and follow what is there.

1. `Design system:` `inherit <name>` when recon found a design system or token source; `delta` when this change adds tokens to it; `new` only when nothing exists.
2. `## States`: one `### Surface: <name>` per screen or component touched, with the lines `ideal`, `empty`, `loading` and `error`. Each is filled with the real copy the user will see, or reads `unreachable because <reason>`. Every `error` line ends `| recover: <action the user takes>`. No lorem, no TBD, no "Something went wrong", no bare "Submit".
3. `## Content ranges`: `<surface>.<field>: min · typical · max · locales`, the locales from recon.
4. `## Data bindings`, only when the UI shows backend values: each line cites an F-id or a contract id (`<- F-012 | Contract C1`).
5. `## Accessibility` (WCAG 2.2 AA, lines touched only): `<criterion>: <check> | axe | manual`.
6. `## Token delta`: semantic token names and values. Briefs never carry a raw hex or px value.
7. `## Verify`: the rules below.
8. `## Design handoff`: one `### <workstream id>` block per UI workstream with its state lines, copy, bindings, accessibility lines, token delta and mockup path. It is copied into that brief's `Design handoff:` line, which ends "the written spec wins on conflict".

`lint` checks the state lines (`ui-states`) and the verify lines (`ui-harness`).

## Mockups
When the look is new, or the look is the user's call, at any UI size: the recommended first option is 2 to 4 key-screen mockups through impeccable or frontend-design, shown in the Browser pane or a private artifact and sent with SendUserFile. Picking one is card 3. When an existing DESIGN.md already settles the look, mockups are offered but not recommended. With neither skill installed, no mockup is made.

The chosen mockup is recorded in `decisions.md`, so the seal covers it:

```
MOCKUP <absolute path> sha256:<64 hex> | chosen by the user <YYYY-MM-DD>
```

UI briefs name it, with "the written spec wins on conflict".

## Verify lines and the by-eye check
- ``<surface>/<state> | automated: `<cmd>` `` only when `recon.json` gives that repo a `harness` (for example `playwright.config.ts`).
- Otherwise `<surface>/<state> | by-eye: <what to look at>`.
- A workstream's by-eye lines join into one `humanCheck` string in `hydra-args.json`, and `plan.md`'s Verification lists them. By-eye is on by default and declinable on the approval card; headless: none.
