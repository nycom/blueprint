import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, lstatSync, readlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = 'test/scrub.test.mjs';
const DENY_FILE = join(homedir(), '.config', 'blueprint', 'scrub-deny.txt');

const ipv4 = (inRange) => (line) => {
  for (const m of line.matchAll(/(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?!\d)/g)) {
    const o = m.slice(1).map(Number);
    if (o.every((n) => n <= 255) && inRange(o)) return true;
  }
  return false;
};
const EMAIL_OK = new Set(['example.invalid', 'example.com', 'example.org']);
const hasEmail = (line) => {
  for (const m of line.matchAll(/[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})(?![A-Za-z0-9-])/g)) {
    if (!EMAIL_OK.has(m[1].toLowerCase())) return true;
  }
  return false;
};

// Each pattern: short id and a predicate over one line (or one file name).
const GENERIC = [
  ['users-path', (l) => l.includes('/Users/')],
  ['home-path', (l) => l.includes('/home/')],
  ['notes-app', (l) => l.includes('Obsidian')],
  ['agent-dir', (l) => l.includes('.claude/')],
  ['tailnet-host', (l) => /\.ts\.net/.test(l)],
  ['local-host', (l) => /\.local\b/.test(l)],
  ['internal-host', (l) => /\.internal\b/.test(l)],
  ['cloud-run-host', (l) => /\.run\.app/.test(l)],
  ['tailnet-ip', ipv4((o) => o[0] === 100 && o[1] >= 64 && o[1] <= 127)],
  ['lan-ip', ipv4((o) => o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168))],
  ['email', hasEmail],
  ['key-sk', (l) => /\bsk-[A-Za-z0-9_-]{20,}/.test(l)],
  ['key-ghp', (l) => l.includes('ghp_')],
  ['key-gho', (l) => l.includes('gho_')],
  ['key-slack', (l) => /xox[bp]-/.test(l)],
  ['key-google', (l) => l.includes('AIza')],
  ['key-jwt', (l) => l.includes('eyJ')],
  ['key-pem', (l) => l.includes('-----BEGIN')],
  ['hebrew', (l) => /[\u0590-\u05FF]/.test(l)],
];

// (file, pattern id or private term, reason). A match is ignored only for that exact file and id.
const ALLOW = [
  ['skills/plan/scripts/blueprint.mjs', 'agent-dir', 'commit guard'],
  ['skills/plan/SKILL.md', 'agent-dir', 'hard rule 8'],
  ['test/blueprint.test.mjs', 'agent-dir', 'guard fixture'],
  ['test/home.test.mjs', 'agent-dir', 'guard fixture'],
  ['LICENSE', 'nycom', 'public handle'],
  ['README.md', 'nycom', 'public handle'],
  ['.claude-plugin/plugin.json', 'nycom', 'public handle'],
  ['.claude-plugin/marketplace.json', 'nycom', 'public handle'],
  ['.github/workflows/ci.yml', 'nycom', 'public handle'],
];
const allowed = (file, id) => ALLOW.some(([f, i]) => f === file && i === id);

const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
  .split('\0')
  .filter((f) => f && f !== SELF);

// Yields {file, line, text}: the file name (line 0), then each line of a text file.
function* units() {
  for (const file of files) {
    yield { file, line: 0, text: file };
    let buf;
    try {
      buf = lstatSync(join(root, file)).isSymbolicLink() ? Buffer.from(readlinkSync(join(root, file))) : readFileSync(join(root, file));
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      throw e;
    }
    if (buf.includes(0)) continue;
    const lines = buf.toString('utf8').split('\n');
    for (let i = 0; i < lines.length; i++) yield { file, line: i + 1, text: lines[i] };
  }
}

test('scrub: generic deny list', () => {
  const hits = [];
  for (const u of units()) {
    for (const [id, match] of GENERIC) {
      if (match(u.text) && !allowed(u.file, id)) hits.push(`${u.file}:${u.line} ${id}`);
    }
  }
  assert.deepEqual(hits, [], 'scrub matches (file:line id)');
});

test('scrub: private deny list', (t) => {
  if (!existsSync(DENY_FILE)) {
    t.skip('private deny-list absent');
    return;
  }
  const terms = [];
  readFileSync(DENY_FILE, 'utf8').split('\n').forEach((raw, i) => {
    const term = raw.trim();
    if (!term || term.startsWith('#')) return;
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    terms.push({ id: `private:${i + 1}`, key: term.toLowerCase(), re: new RegExp(`(?<![\\w])${esc}(?![\\w])`, 'i') });
  });
  const hits = [];
  for (const u of units()) {
    for (const { id, key, re } of terms) {
      if (re.test(u.text) && !allowed(u.file, key)) hits.push(`${u.file}:${u.line} ${id}`);
    }
  }
  assert.deepEqual(hits, [], 'scrub matches (file:line id)');
});
