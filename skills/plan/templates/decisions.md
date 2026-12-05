# Decisions | <plan id>
Binding for every agent. Appended, never rewritten.

D-001 YYYY-MM-DD | <question> | <answer> | source: user | door: two-way
D-002 YYYY-MM-DD | <question> | <answer> | source: default | door: one-way

ADR D-002: <title>
Decided: <1 to 3 sentences>. Rejected: <option> because <reason>.
Confirmation: `<check that proves adherence>`

CONTRACT C1: <title>
<the delta, written once: fields, types, optionality, who owns the file>

PAIR srv-field web-field | contract: C1 | safe if only the first repo lands: yes, because <reason>
PAIR cfg-key srv-field | contract: C2 | safe if only the first repo lands: no, because <reason>
Expand-then-contract C2: <the step that makes it safe>
Merge order: 1) <contract owner PR> 2) re-vendor and digest refresh in <consumers> 3) <consumer PRs>

MOCKUP <absolute path> sha256:<64 hex> | chosen by the user YYYY-MM-DD
