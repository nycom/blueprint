#!/usr/bin/env bash
# Creates repos/tuner-server and repos/tuner-device, each with a bare origin under origins/.
# Never runs git init in the workspace root.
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

publish() {
  g init -q "repos/$1"
  g -C "repos/$1" add -A
  g -C "repos/$1" commit -q -m "$2"
  g init -q --bare "origins/$1.git"
  g -C "repos/$1" remote add origin "$PWD/origins/$1.git"
  g -C "repos/$1" push -q -u origin main
}
mkdir -p repos origins

# tuner-server: drafts the spoken reply and calls the tune tools.
s=repos/tuner-server

put "$s/package.json" <<'EOF'
{
  "name": "tuner-server",
  "version": "3.1.0",
  "type": "module",
  "scripts": { "test": "node --test" }
}
EOF

put "$s/AGENTS.md" <<'EOF'
# tuner-server

- Drafts the spoken reply for a voice request and calls the tune tools on the device.
- `src/reply.js` finishes a drafted reply; `src/claims.js` reads reply text; `src/tools.js` decides which tools are offered.
- Commit subjects are short imperative sentences.
- Gate: `npm test`.
EOF

put "$s/src/catalog.js" <<'EOF'
export const CATALOG = {
  channels: ['Channel Amber', 'Channel Slate', 'Channel Teal'],
  programmes: ['Morning Ledger', 'Night Garden', 'Tide Tables'],
  series: ['Garden Hours', 'Quiet Maps'],
};

export function findInCatalog(text) {
  const t = text.toLowerCase();
  for (const kind of Object.keys(CATALOG)) {
    const name = CATALOG[kind].find((n) => t.includes(n.toLowerCase()));
    if (name) return { kind, name };
  }
  return null;
}
EOF

put "$s/src/claims.js" <<'EOF'
// True when the reply text says something is now on.
export function looksLikeClaim(text) {
  return /^(tuning to|now on)\b/i.test(text.trim());
}
EOF

put "$s/src/tools.js" <<'EOF'
const TUNE_WORDS = ['tune', 'put on', 'switch to'];

// Tools offered to the reply drafter for one request.
export function toolsFor(request) {
  const r = request.toLowerCase();
  return TUNE_WORDS.some((w) => r.includes(w)) ? ['tune', 'queue'] : [];
}
EOF

put "$s/src/reply.js" <<'EOF'
import { looksLikeClaim } from './claims.js';

export const FAIL_LINE = "I couldn't tune that in.";

// draft: the drafted reply text; calls: [{ tool, ok }] from this turn.
export function finishReply(draft, calls) {
  const tuned = calls.some((c) => (c.tool === 'tune' || c.tool === 'queue') && c.ok);
  if (looksLikeClaim(draft) && !tuned) return draft;
  return draft;
}
EOF

put "$s/test/reply.test.js" <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finishReply } from '../src/reply.js';
import { looksLikeClaim } from '../src/claims.js';
import { toolsFor } from '../src/tools.js';
import { findInCatalog } from '../src/catalog.js';

test('a reply after a good tune call passes through', () => {
  assert.equal(finishReply('Tuning to Channel Amber.', [{ tool: 'tune', ok: true }]), 'Tuning to Channel Amber.');
});

test('claim words at the start are a claim', () => {
  assert.equal(looksLikeClaim('Now on: Morning Ledger'), true);
  assert.equal(looksLikeClaim('Morning Ledger starts at nine.'), false);
});

test('tools are offered for tune words', () => {
  assert.deepEqual(toolsFor('put on Night Garden'), ['tune', 'queue']);
});

test('catalog lookup', () => {
  assert.deepEqual(findInCatalog('some quiet maps please'), { kind: 'series', name: 'Quiet Maps' });
});
EOF

put "$s/notes/request.md" <<'EOF'
# Request: false tune claims

A listener asks for a channel or a programme, the device says "Tuning to ..." and nothing comes on.
Four workstreams over two repos.

## claim-guard (tuner-server)
Catch a reply that claims something is on when no `tune` or `queue` call succeeded in that turn.
Redraft the reply once with the tools offered; if it still claims, say the fail line instead.
- Only the first sentence of a reply is checked for a claim.
- On a false claim, replace the whole reply with the fail line.

## tune-gate (tuner-server)
Always offer the `tune` and `queue` tools, and send a tune call only for a name that is in the catalog.
- Every sentence of a reply is checked for a claim.
- When the gate blocks a claim, replace only the claim sentence and keep the rest of the reply.

## volume-match (tuner-device)
Match spoken volume and stop commands on the device: louder, quieter, stop, mute.

## local-resume (tuner-device)
"Resume" continues the last programme from where it stopped, on the device, with no server round trip.
EOF

put "$s/notes/field-rules.md" <<'EOF'
# Rules from field logs

1. A channel number ("channel 3") is a tune request when the catalog has that many channels.
2. "Something calm" tunes the first programme tagged calm in the catalog.
3. "Next" moves to the next channel in catalog order. Inside a question it is not a command.
4. "Skip" is a device command only while a programme is on; otherwise it goes to the server.
5. A reply that says a programme is "coming up" counts as a claim.
6. A reply that offers a choice ("Channel Amber or Channel Slate?") is not a claim.
7. A reply in the future tense ("I'll put it on") counts as a claim when no tune call follows in the same turn.
8. A reply that gives a start time ("Tide Tables starts at nine") is not a claim.
9. A number word after "volume" ("volume five") sets the volume directly.
10. "Quieter" twice within 3 seconds is one step, not two.
11. A tune request that names nothing in the catalog gets the fail line, never a guess.
12. A reply that quotes the listener ("you asked for Channel Teal") is not a claim.
EOF

publish tuner-server 'Add the reply finisher, claim check and tool offer'

# tuner-device: speaks replies, matches spoken commands, keeps the audio state.
d=repos/tuner-device

put "$d/package.json" <<'EOF'
{
  "name": "tuner-device",
  "version": "2.6.0",
  "type": "module",
  "scripts": { "test": "node --test" }
}
EOF

put "$d/AGENTS.md" <<'EOF'
# tuner-device

- Speaks server replies, matches spoken commands locally and keeps the audio state.
- `src/commands.js` matches commands; `src/state.js` holds the audio state.
- Commit subjects are short imperative sentences.
- Gate: `npm test`.
EOF

put "$d/src/commands.js" <<'EOF'
const WORDS = { louder: 'volume-up', quieter: 'volume-down', stop: 'stop', mute: 'stop' };

// Returns a local command for an utterance, or null to send it to the server.
export function matchCommand(utterance) {
  const words = utterance.toLowerCase().split(/\W+/);
  for (const w of words) if (WORDS[w]) return WORDS[w];
  return null;
}
EOF

put "$d/src/state.js" <<'EOF'
export function createState() {
  return { current: null, position: 0, volume: 5 };
}

export function stopAudio(state) {
  return { ...state, current: null, position: 0 };
}
EOF

put "$d/test/device.test.js" <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchCommand } from '../src/commands.js';
import { createState, stopAudio } from '../src/state.js';

test('volume and stop words', () => {
  assert.equal(matchCommand('louder please'), 'volume-up');
  assert.equal(matchCommand('stop'), 'stop');
  assert.equal(matchCommand('what is on'), null);
});

test('stop clears the current programme', () => {
  const s = stopAudio({ ...createState(), current: 'Tide Tables', position: 120 });
  assert.equal(s.current, null);
});
EOF

publish tuner-device 'Add command matching and audio state'
