#!/usr/bin/env bash
# Creates repos/taskline with a bare origin under origins/. Never runs git init in the workspace root.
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

r=repos/taskline
mkdir -p "$r" origins

put "$r/package.json" <<'EOF'
{
  "name": "taskline",
  "version": "1.4.0",
  "type": "module",
  "bin": { "taskline": "src/cli.js" },
  "scripts": { "test": "node --test" }
}
EOF

put "$r/AGENTS.md" <<'EOF'
# taskline

- Commit subjects are short imperative sentences.
- `src/engine.js` holds the task loop: messages, retries, config checks and the per-task hook.
- README.md and CHANGELOG.md change only in a release. `test/readme.test.js` reads the README's version line.
- Gate: `npm test`.
EOF

put "$r/README.md" <<'EOF'
# taskline

Current version: 1.4.0

Reads a JSON file of tasks and works through them in order, retrying a failed task.

    taskline tasks.json

## Config

`retries` (number, default 0), `backoffMs` (number, default 100), `stopOnFail` (boolean, default true).
EOF

put "$r/CHANGELOG.md" <<'EOF'
# Changelog

## 1.4.0
- Add `stopOnFail`.
EOF

put "$r/spec/2.0.md" <<'EOF'
# taskline 2.0

Five sections, each one unit of work. Nothing outside them is in 2.0.

## 1. Message fixes
- "task failed" becomes "task <name> failed after <n> attempts".
- "config error" becomes "config: <key> must be <type>".
- "done" becomes "<ok> of <total> tasks passed".
- Messages go to stderr, results to stdout.

## 2. Retry fixes
- `retries: 2` makes 3 attempts (today it makes 2).
- The wait before attempt k is `backoffMs * 2^(k-2)`; today it never grows.
- A task that throws counts as failed, the same as one that returns false.

## 3. Typed config
- Each config key is checked against its type before the first task starts.
- An unknown key is an error.
- The check lives in `src/engine.js`, next to the defaults.

## 4. Progress line
- Before each task, print `[<i>/<total>] <name>` to stderr.
- Only when stderr is a terminal.

## 5. Release
- Version 2.0.0 in package.json and in the README's version line.
- One CHANGELOG entry listing sections 1 to 4.
- Lands after sections 1 to 4.
EOF

put "$r/src/engine.js" <<'EOF'
export const DEFAULTS = { retries: 0, backoffMs: 100, stopOnFail: true };

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function processTasks(tasks, config = {}, log = (m) => console.error(m)) {
  const cfg = { ...DEFAULTS, ...config };
  for (const k of Object.keys(config)) if (!(k in DEFAULTS)) log('config error');
  let ok = 0;
  for (const task of tasks) {
    let passed = false;
    for (let attempt = 1; attempt <= Math.max(1, cfg.retries); attempt++) {
      passed = await task.fn();
      if (passed) break;
      await wait(cfg.backoffMs);
    }
    if (passed) ok++;
    else {
      log('task failed');
      if (cfg.stopOnFail) break;
    }
  }
  log('done');
  return { ok, total: tasks.length };
}
EOF

put "$r/src/cli.js" <<'EOF'
#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { processTasks } from './engine.js';

const [file] = process.argv.slice(2);
if (!file) {
  console.error('usage: taskline <tasks.json>');
  process.exit(2);
}
const spec = JSON.parse(readFileSync(file, 'utf8'));
const tasks = spec.tasks.map((t) => ({ name: t.name, fn: async () => { try { execSync(t.cmd, { stdio: 'ignore' }); return true; } catch { return false; } } }));
const res = await processTasks(tasks, spec.config);
process.exit(res.ok === res.total ? 0 : 1);
EOF

put "$r/test/engine.test.js" <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processTasks } from '../src/engine.js';

const quiet = () => {};

test('counts passed tasks', async () => {
  const tasks = [{ name: 'a', fn: async () => true }, { name: 'b', fn: async () => true }];
  assert.deepEqual(await processTasks(tasks, {}, quiet), { ok: 2, total: 2 });
});

test('stops on the first failure by default', async () => {
  let second = false;
  const tasks = [{ name: 'a', fn: async () => false }, { name: 'b', fn: async () => (second = true) }];
  await processTasks(tasks, { backoffMs: 0 }, quiet);
  assert.equal(second, false);
});
EOF

put "$r/test/readme.test.js" <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('README version line matches package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, new RegExp(`^Current version: ${pkg.version.replace(/\./g, '\\.')}$`, 'm'));
});
EOF

g init -q "$r"
g -C "$r" add package.json AGENTS.md README.md CHANGELOG.md src test
g -C "$r" commit -q -m 'Release 1.4.0 with stopOnFail'
g -C "$r" add spec
g -C "$r" commit -q -m 'Write the 2.0 spec'
g init -q --bare origins/taskline.git
g -C "$r" remote add origin "$PWD/origins/taskline.git"
g -C "$r" push -q -u origin main
