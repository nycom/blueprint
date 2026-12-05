# Decisions | 2026-12-05-profile-field
Binding for every agent. Appended, never rewritten.

D-001 2026-12-05 | Which repo hosts this plan? | server | source: user | door: two-way
D-002 2026-12-05 | Is the display name required? | no, empty when unset | source: default | door: one-way

ADR D-002: the display name is optional
Decided: profiles without a display name keep working. Rejected: a required field because existing profiles have none.
Confirmation: `npm test -- profile`

CONTRACT C1: profile displayName
getProfile returns `displayName: string`, empty when unset; the server owns the field.

PAIR srv-field web-field | contract: C1 | safe if only the first repo lands: yes, because the web form ignores fields it does not know
Merge order: 1) srv-field 2) web-field

MOCKUP /repos/server/.plans/2026-12-05-profile-field/mockups/profile-a.html sha256:9f2c4e6a8b0d1f3e5a7c9b1d3f5e7a9c0b2d4f6e8a1c3e5b7d9f0a2c4e6b8d0f | chosen by the user 2026-12-05
