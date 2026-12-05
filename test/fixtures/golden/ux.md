# UX | profile display name
Produced by: fallback
Design system: inherit the existing form styles

## States
### Surface: profile
- ideal: Display name: Blue Fox
- empty: Display name: not set yet
- loading: the name row shows a grey bar until the profile arrives
- error: Could not load your profile | recover: Try again reloads the profile

## Content ranges
- profile.displayName: min 0 · typical 12 · max 64 · locales: en

## Data bindings
- profile.displayName <- F-001 | Contract C1

## Accessibility (WCAG 2.2 AA, lines touched only)
- 1.3.1 Info and Relationships: the field has a visible label | axe

## Token delta
- inherit

## Verify
- profile/ideal | automated: `npx playwright test profile`
- profile/error | by-eye: the error text and the Try again button show

## Design handoff
### web-field
Surface profile: the four state lines above; binding profile.displayName <- F-001 | Contract C1; the written spec wins on conflict.
