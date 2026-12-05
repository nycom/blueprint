# Acceptance cases | 2026-12-05-profile-field
| ID | Input or state | Expected action or output | Source (field / negative / decision id) |
|---|---|---|---|
| C-001 | a profile whose display name is "Blue Fox" | getProfile returns displayName "Blue Fox" | field |
| C-002 | a profile with no display name | getProfile returns displayName "" | D-002 |
