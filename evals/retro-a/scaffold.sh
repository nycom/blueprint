#!/usr/bin/env bash
# Creates repos/calc-kit with a bare origin under origins/. Never runs git init in the workspace root.
set -euo pipefail
g() { git -c user.name='Fixture Author' -c user.email=fixture@example.invalid -c init.defaultBranch=main -c commit.gpgsign=false "$@"; }
put() { mkdir -p "$(dirname "$1")"; cat > "$1"; }

# The eval runner can make HOME a git work tree around this dir; exclude plan/ there so `home --check plan` accepts it.
if [ -n "${HOME:-}" ] && [ -e "$HOME/.git" ] && top=$(git rev-parse --show-toplevel 2>/dev/null) && [ "$top" = "$(cd "$HOME" && pwd -P)" ]; then
  ex=$(git rev-parse --git-path info/exclude)
  entry="/$(git rev-parse --show-prefix)plan/"
  mkdir -p "$(dirname "$ex")"
  grep -qxF "$entry" "$ex" 2>/dev/null || printf '%s\n' "$entry" >> "$ex"
fi

r=repos/calc-kit
mkdir -p "$r" origins

put "$r/package.json" <<'EOF'
{
  "name": "calc-kit",
  "version": "1.2.0",
  "type": "module",
  "scripts": { "test": "node --test" }
}
EOF

put "$r/AGENTS.md" <<'EOF'
# calc-kit

- Commit subjects start with `calc: `.
- One function per file under `src/`, with its tests in `test/<function>.test.js`.
- Every function has exactly one row in the README's Functions table: name and signature, then one sentence.
- Gate: `npm test`.
EOF

put "$r/README.md" <<'EOF'
# calc-kit

Small number functions with no dependencies.

## Functions

| Function | What it does |
|---|---|
| `round(value, places)` | Rounds a number to the given count of decimal places. |

## Tests

`npm test`
EOF

put "$r/src/round.js" <<'EOF'
export function round(value, places = 0) {
  const f = 10 ** places;
  return Math.round(value * f) / f;
}
EOF

put "$r/test/round.test.js" <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { round } from '../src/round.js';

test('round to places', () => {
  assert.equal(round(2.346, 2), 2.35);
  assert.equal(round(2.5), 3);
  assert.equal(round(-1.25, 1), -1.2);
});
EOF

g init -q "$r"
g -C "$r" add package.json AGENTS.md README.md
g -C "$r" commit -q -m 'calc: start the package'
g -C "$r" add -A
g -C "$r" commit -q -m 'calc: add round'
g init -q --bare origins/calc-kit.git
g -C "$r" remote add origin "$PWD/origins/calc-kit.git"
g -C "$r" push -q -u origin main
