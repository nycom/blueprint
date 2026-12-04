# Brief: web-field | displayName on the profile page
Goal: the profile form edits displayName and the profile page shows it.
Files you own: src/profile/. Everything else is off-limits.
Global constraints: displayName is a string of at most 64 characters, empty when unset.
Interfaces: Consumes getProfile(id: string) -> {id, name, email, displayName}
Pre-existing tests or snapshots you may change: none
Done when:
- Run: `npx playwright test profile` Expected: `all tests pass`
Design handoff: Surface profile: ideal "Display name: Blue Fox"; empty "Display name: not set yet"; loading a grey bar on the name row; error "Could not load your profile", recover with Try again. Binding profile.displayName <- F-001. The written spec wins on conflict.
Conventions you cannot see: none
