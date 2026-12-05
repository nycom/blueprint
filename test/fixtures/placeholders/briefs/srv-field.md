# Brief: srv-field | displayName in the profile API
Goal: getProfile returns displayName, and a profile update stores it.
Files you own: src/api/profile/, test/api/profile/. Everything else is off-limits.
Global constraints: displayName is a string of at most 64 characters, empty when unset.
Interfaces: Produces getProfile(id: string) -> {id, name, email, displayName}
Contracts: Contract C1 (decisions.md) · sibling web-field expects displayName on getProfile · merges first: srv-field
Pre-existing tests or snapshots you may change: none
Done when:
- Run: `npm test` Expected: `all tests pass`
Design handoff: no UI
Conventions you cannot see: TODO
