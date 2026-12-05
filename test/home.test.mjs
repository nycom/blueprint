import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, realpathSync, symlinkSync, chmodSync, lstatSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(root, 'skills', 'plan', 'scripts', 'blueprint.mjs');

// One sandbox per test: <base>/home is HOME, repos and other dirs sit beside it.
function sandbox(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'bp-home-')));
  const home = join(base, 'home');
  mkdirSync(home);
  t.after(() => {
    chmodSync(home, 0o755);
    rmSync(base, { recursive: true, force: true });
  });
  return { base, home };
}

function envFor(home) {
  const env = { ...process.env, HOME: home };
  for (const k of Object.keys(env)) if (k.startsWith('GIT_') || k === 'XDG_CONFIG_HOME') delete env[k];
  return env;
}

const git = (home, cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'init.defaultBranch=main', '-C', cwd, ...args], {
    env: envFor(home),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

function repo(home, dir, files = {}) {
  mkdirSync(dir, { recursive: true });
  git(home, dir, 'init', '-q');
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  git(home, dir, 'add', '-A');
  git(home, dir, 'commit', '-q', '--allow-empty', '-m', 'init');
  return dir;
}

const excludeFile = (dir) => join(dir, '.git', 'info', 'exclude');
const exclude = (dir, line) => writeFileSync(excludeFile(dir), readFileSync(excludeFile(dir), 'utf8') + line + '\n');
const mapFile = (home) => join(home, '.config', 'blueprint', 'homes.json');
const readMapFile = (home) => JSON.parse(readFileSync(mapFile(home), 'utf8'));
const writeMapFile = (home, map) => {
  mkdirSync(dirname(mapFile(home)), { recursive: true });
  writeFileSync(mapFile(home), JSON.stringify(map));
};
const read = (p) => (existsSync(p) ? readFileSync(p) : null);

function run(home, args, cwd = home) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env: envFor(home), encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

// Command line and usage

test('an unknown command exits 2', (t) => {
  const { home } = sandbox(t);
  assert.equal(run(home, ['frobnicate']).code, 2);
  assert.equal(run(home, []).code, 2);
});

test('home with bad usage exits 2', (t) => {
  const { home } = sandbox(t);
  assert.equal(run(home, ['home']).code, 2);
  assert.equal(run(home, ['home', '--bogus', home]).code, 2);
  assert.equal(run(home, ['home', '--no-repo', home]).code, 2);
  assert.equal(run(home, ['home', home, '--exclude']).code, 2);
  assert.equal(run(home, ['home', '--check']).code, 2);
});

// Lookup order

test('stated in AGENTS.md', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': '# Agents\nPlans: .plans\n' });
  exclude(r, '.plans/');
  const res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from AGENTS.md)\n`);
  assert.deepEqual(readMapFile(home)[r], { home: '.plans', from: 'AGENTS.md' });
});

test('stated only in CLAUDE.md', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': '# no line\n', 'CLAUDE.md': 'Plans: `.notes`\n' });
  exclude(r, '.notes/');
  const res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(r, '.notes')} (from CLAUDE.md)\n`);
  assert.deepEqual(readMapFile(home)[r], { home: '.notes', from: 'CLAUDE.md' });
});

test('stated in both: AGENTS.md wins, and the line rewrites a differing map entry', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: .plans\n', 'CLAUDE.md': 'Plans: .notes\n' });
  exclude(r, '.plans/');
  exclude(r, '.notes/');
  writeMapFile(home, { [r]: { home: '.other', from: 'asked' } });
  const res = run(home, ['home', r]);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from AGENTS.md)\n`);
  assert.deepEqual(readMapFile(home)[r], { home: '.plans', from: 'AGENTS.md' });
});

test('map only', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'));
  exclude(r, '.plans/');
  writeMapFile(home, { [r]: { home: '.plans', from: 'asked' } });
  const res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from map)\n`);
});

test('not stated', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': '  Plans: .plans\nplans: .plans\n' });
  const res = run(home, ['home', r]);
  assert.equal(res.code, 1);
  assert.equal(res.out, 'home: not stated\n');
  assert.equal(existsSync(mapFile(home)), false);
});

test('stated inside the repo and not ignored is refused, nothing written', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: .plans\n' });
  const before = read(excludeFile(r));
  const res = run(home, ['home', r]);
  assert.equal(res.code, 1);
  assert.match(res.out, /^home: refused, plan home .*\.plans is inside .* and git would commit it \(from AGENTS\.md\)$/m);
  assert.match(res.out, /or edit the "Plans:" line in .*AGENTS\.md/);
  assert.equal(existsSync(mapFile(home)), false);
  assert.equal(existsSync(join(r, '.plans')), false);
  assert.deepEqual(read(excludeFile(r)), before);
});

test('ignored through info/exclude passes', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: docs/plans\n' });
  exclude(r, 'docs/plans/');
  const res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(r, 'docs', 'plans')} (from AGENTS.md)\n`);
});

test('called from a linked worktree resolves to the main work tree', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: .plans\n' });
  exclude(r, '.plans/');
  const wt = join(base, 'server-wt');
  git(home, r, 'worktree', 'add', '-q', wt);
  mkdirSync(join(wt, 'sub'));
  const res = run(home, ['home', join(wt, 'sub')]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from AGENTS.md)\n`);
  assert.deepEqual(Object.keys(readMapFile(home)), [r]);
});

test('relative, ~/ and absolute values', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: ~/plans/server\n' });
  let res = run(home, ['home', r]);
  assert.equal(res.out, `home: ${join(home, 'plans', 'server')} (from AGENTS.md)\n`);
  const abs = join(base, 'elsewhere', 'plans');
  writeFileSync(join(r, 'AGENTS.md'), `Plans: \`${abs}\`  \n`);
  res = run(home, ['home', r]);
  assert.equal(res.out, `home: ${abs} (from AGENTS.md)\n`);
  writeFileSync(join(r, 'AGENTS.md'), 'Plans: .plans\n');
  exclude(r, '.plans/');
  res = run(home, ['home', r]);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from AGENTS.md)\n`);
});

test('a stated ~/ value with a trailing slash prints no slash and matches --set of the same directory', (t) => {
  const { base, home } = sandbox(t);
  repo(home, home);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: ~/plans/server/\n' });
  let res = run(home, ['home', r]);
  assert.equal(res.code, 1);
  assert.match(res.out, new RegExp(`^home: refused, plan home ${join(home, 'plans', 'server')} is inside `, 'm'));
  res = run(home, ['home', r, '--set', '~/plans/server', '--exclude']);
  assert.equal(res.code, 0, res.out + res.err);
  res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(home, 'plans', 'server')} (from AGENTS.md)\n`);
});

test('a ../ value outside every work tree passes with no git check', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: ../plans/server\n' });
  const res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(base, 'plans', 'server')} (from AGENTS.md)\n`);
});

test('a home inside a sibling repo is checked against the sibling', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: ../notes/plans\n' });
  const sib = repo(home, join(base, 'notes'));
  let res = run(home, ['home', r]);
  assert.equal(res.code, 1);
  assert.match(res.out, new RegExp(`^home: refused, plan home .* is inside ${sib} and git would commit it \\(from AGENTS\\.md\\)$`, 'm'));
  exclude(sib, 'plans/');
  res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(sib, 'plans')} (from AGENTS.md)\n`);
});

// No git repo

test('no git repo with nothing stored is not stated', (t) => {
  const { base, home } = sandbox(t);
  const dir = join(base, 'loose');
  mkdirSync(dir);
  for (const args of [['home', '--no-repo'], ['home', dir]]) {
    const res = run(home, args, dir);
    assert.equal(res.code, 1);
    assert.equal(res.out, 'home: not stated\n');
  }
});

test('no git repo after --set ~/plans resolves from the map under no-repo', (t) => {
  const { base, home } = sandbox(t);
  const dir = join(base, 'loose');
  mkdirSync(dir);
  let res = run(home, ['home', '--no-repo', '--set', '~/plans'], dir);
  assert.equal(res.code, 0, res.out + res.err);
  assert.deepEqual(readMapFile(home), { 'no-repo': { home: '~/plans', from: 'asked' } });
  for (const args of [['home', '--no-repo'], ['home', dir]]) {
    res = run(home, args, dir);
    assert.equal(res.code, 0, res.err);
    assert.equal(res.out, `home: ${join(home, 'plans')} (from map)\n`);
  }
});

test('no git repo: --set of a relative path is refused, --agents is a usage error', (t) => {
  const { base, home } = sandbox(t);
  const dir = join(base, 'loose');
  mkdirSync(dir);
  let res = run(home, ['home', '--no-repo', '--set', 'plans'], dir);
  assert.equal(res.code, 1);
  assert.equal(res.out, 'home: refused, a no-repo home must be absolute or start with ~/\n');
  res = run(home, ['home', dir, '--set', 'plans']);
  assert.equal(res.code, 1);
  assert.equal(existsSync(mapFile(home)), false);
  assert.equal(run(home, ['home', '--no-repo', '--set', '~/plans', '--agents'], dir).code, 2);
  assert.equal(run(home, ['home', dir, '--set', '~/plans', '--agents']).code, 2);
  assert.equal(existsSync(mapFile(home)), false);
  assert.equal(existsSync(join(dir, 'AGENTS.md')), false);
});

test('--no-repo from a repo cwd with HOME under git reads only the no-repo key', (t) => {
  const { base, home } = sandbox(t);
  repo(home, home);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: ~/elsewhere\n' });
  writeMapFile(home, { [r]: { home: '~/elsewhere', from: 'asked' } });
  exclude(home, 'elsewhere/');
  const agents = read(join(r, 'AGENTS.md'));
  let res = run(home, ['home', '--no-repo'], r);
  assert.equal(res.code, 1);
  assert.equal(res.out, 'home: not stated\n');
  res = run(home, ['home', '--no-repo', '--set', '~/plans', '--exclude'], r);
  assert.equal(res.code, 0, res.out + res.err);
  res = run(home, ['home', '--no-repo'], r);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(home, 'plans')} (from map)\n`);
  assert.deepEqual(read(join(r, 'AGENTS.md')), agents);
  assert.deepEqual(readMapFile(home)[r], { home: '~/elsewhere', from: 'asked' });
  assert.match(readFileSync(excludeFile(home), 'utf8'), /^plans\/$/m);
});

test('a stored ~/plans with HOME under git is refused unless ignored there', (t) => {
  const { base, home } = sandbox(t);
  repo(home, home);
  writeMapFile(home, { 'no-repo': { home: '~/plans', from: 'asked' } });
  const dir = join(base, 'loose');
  mkdirSync(dir);
  let res = run(home, ['home', '--no-repo'], dir);
  assert.equal(res.code, 1);
  assert.match(res.out, new RegExp(`^home: refused, plan home .* is inside ${home} and git would commit it \\(from map\\)$`, 'm'));
  exclude(home, 'plans/');
  res = run(home, ['home', '--no-repo'], dir);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(home, 'plans')} (from map)\n`);
});

// --check

test('--check refuses inside an un-ignored repo and passes when ignored or outside', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'));
  const target = join(r, 'plan');
  let res = run(home, ['home', '--check', target]);
  assert.equal(res.code, 1);
  assert.match(res.out, /^home: refused, plan home .* is inside .* and git would commit it.* \(from --dir\)\n$/);
  assert.match(res.out, /info\/exclude/);
  assert.equal(existsSync(target), false);
  assert.equal(existsSync(mapFile(home)), false);
  exclude(r, 'plan/');
  res = run(home, ['home', '--check', target]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${target} (from --dir)\n`);
  const outside = join(base, 'workspace', 'plan');
  res = run(home, ['home', '--check', outside]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${outside} (from --dir)\n`);
  assert.equal(existsSync(outside), false);
  assert.equal(existsSync(mapFile(home)), false);
});

test('--check refuses a .claude segment', (t) => {
  const { base, home } = sandbox(t);
  const res = run(home, ['home', '--check', join(base, '.claude', 'plans')]);
  assert.equal(res.code, 1);
  assert.match(res.out, /^home: refused, .*\(from --dir\)\n$/);
});

// --set

test('a stated line failing the guard: --set of another path refused, the same path with --exclude passes', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: .plans\n' });
  let res = run(home, ['home', r]);
  assert.equal(res.code, 1);
  assert.match(res.out, /\(from AGENTS\.md\)/);
  const before = read(excludeFile(r));
  res = run(home, ['home', r, '--set', '~/plans/server', '--exclude']);
  assert.equal(res.code, 1);
  assert.match(res.out, /^home: refused, /);
  assert.deepEqual(read(excludeFile(r)), before);
  assert.equal(existsSync(mapFile(home)), false);
  res = run(home, ['home', r, '--set', '.plans', '--exclude']);
  assert.equal(res.code, 0, res.out + res.err);
  res = run(home, ['home', r]);
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from AGENTS.md)\n`);
});

test('--set .plans --exclude from the repo and from a linked worktree adds one line to the main info/exclude', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'));
  const wt = join(base, 'server-wt');
  git(home, r, 'worktree', 'add', '-q', wt);
  const count = () => readFileSync(excludeFile(r), 'utf8').split('\n').filter((l) => l === '.plans/').length;
  let res = run(home, ['home', wt, '--set', '.plans', '--exclude']);
  assert.equal(res.code, 0, res.out + res.err);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from --set)\n`);
  assert.equal(count(), 1);
  assert.deepEqual(readMapFile(home), { [r]: { home: '.plans', from: 'asked' } });
  res = run(home, ['home', r, '--set', '.plans', '--exclude']);
  assert.equal(res.code, 0, res.out + res.err);
  assert.equal(count(), 1);
  res = run(home, ['home', r]);
  assert.equal(res.out, `home: ${join(r, '.plans')} (from map)\n`);
});

test('--set .plans --exclude with !.plans/ in .gitignore is refused and info/exclude is byte-identical', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { '.gitignore': '!.plans/\n' });
  writeFileSync(excludeFile(r), readFileSync(excludeFile(r), 'utf8').trimEnd());
  const before = read(excludeFile(r));
  const res = run(home, ['home', r, '--set', '.plans', '--exclude']);
  assert.equal(res.code, 1);
  assert.match(res.out, /^home: refused, .* \(from --set\)\n$/);
  assert.deepEqual(read(excludeFile(r)), before);
  assert.equal(existsSync(mapFile(home)), false);
});

test('--set --agents on an AGENTS.md holding an indented or lowercase plans: line is refused, nothing written', (t) => {
  for (const line of ['  Plans: docs/plans', 'plans: docs/plans']) {
    const { base, home } = sandbox(t);
    const r = repo(home, join(base, 'server'), { 'AGENTS.md': `# Agents\n${line}\nmore\n` });
    const agents = read(join(r, 'AGENTS.md'));
    const ex = read(excludeFile(r));
    const res = run(home, ['home', r, '--set', '.plans', '--exclude', '--agents']);
    assert.equal(res.code, 1);
    assert.ok(res.out.split('\n').includes(line), res.out);
    assert.deepEqual(read(join(r, 'AGENTS.md')), agents);
    assert.deepEqual(read(excludeFile(r)), ex);
    assert.equal(existsSync(mapFile(home)), false);
  }
});

test('--set --agents appends the line after one blank line, with and without a final newline', (t) => {
  for (const body of ['# Agents\nrules\n', '# Agents\nrules']) {
    const { base, home } = sandbox(t);
    const r = repo(home, join(base, 'server'), { 'AGENTS.md': body });
    const res = run(home, ['home', r, '--set', '.plans', '--exclude', '--agents']);
    assert.equal(res.code, 0, res.out + res.err);
    assert.equal(readFileSync(join(r, 'AGENTS.md'), 'utf8'), '# Agents\nrules\n\nPlans: .plans\n');
    assert.ok(res.out.split('\n').some((l) => l.endsWith(': Plans: .plans')), res.out);
    assert.equal(git(home, r, 'diff', '--cached', '--name-only'), '');
    assert.deepEqual(readMapFile(home)[r], { home: '.plans', from: 'asked' });
    assert.equal(run(home, ['home', r]).out, `home: ${join(r, '.plans')} (from AGENTS.md)\n`);
  }
});

test('--set --agents creates a missing AGENTS.md with one line', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'));
  const res = run(home, ['home', r, '--set', '.plans', '--exclude', '--agents']);
  assert.equal(res.code, 0, res.out + res.err);
  assert.equal(readFileSync(join(r, 'AGENTS.md'), 'utf8'), 'Plans: .plans\n');
  assert.ok(res.out.split('\n').some((l) => l.endsWith(': Plans: .plans')), res.out);
});

test('--set --agents leaves a symlinked AGENTS.md alone and prints the line', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'), { 'CLAUDE.md': '# Rules\n' });
  symlinkSync('CLAUDE.md', join(r, 'AGENTS.md'));
  const res = run(home, ['home', r, '--set', '.plans', '--exclude', '--agents']);
  assert.equal(res.code, 0, res.out + res.err);
  assert.equal(readFileSync(join(r, 'CLAUDE.md'), 'utf8'), '# Rules\n');
  assert.match(res.out, /symlink.*Plans: \.plans/);
});

test('--set --agents leaves a dangling AGENTS.md symlink alone and creates no target', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'));
  symlinkSync('CLAUDE.md', join(r, 'AGENTS.md'));
  const res = run(home, ['home', r, '--set', '.plans', '--exclude', '--agents']);
  assert.equal(res.code, 0, res.out + res.err);
  assert.equal(existsSync(join(r, 'CLAUDE.md')), false);
  assert.equal(lstatSync(join(r, 'AGENTS.md')).isSymbolicLink(), true);
  assert.match(res.out, /symlink.*Plans: \.plans/);
});

test('--set --agents writes a path under the home directory as ~/...', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'));
  const res = run(home, ['home', r, '--set', join(home, 'plans', 'server'), '--agents']);
  assert.equal(res.code, 0, res.out + res.err);
  assert.equal(readFileSync(join(r, 'AGENTS.md'), 'utf8'), 'Plans: ~/plans/server\n');
  assert.ok(res.out.split('\n').some((l) => l.endsWith(': Plans: ~/plans/server')), res.out);
});

test('--set of a path failing guard rule 1 writes nothing, with and without --exclude', (t) => {
  for (const extra of [[], ['--exclude']]) {
    const { base, home } = sandbox(t);
    const r = repo(home, join(base, 'server'), { 'AGENTS.md': '# Agents\n' });
    const agents = read(join(r, 'AGENTS.md'));
    const ex = read(excludeFile(r));
    const res = run(home, ['home', r, '--set', '.claude/plans', '--agents', ...extra]);
    assert.equal(res.code, 1);
    assert.match(res.out, /^home: refused, .* \(from --set\)\n$/);
    assert.deepEqual(read(join(r, 'AGENTS.md')), agents);
    assert.deepEqual(read(excludeFile(r)), ex);
    assert.equal(existsSync(mapFile(home)), false);
  }
});

test('a home reached through a symlink into a .claude directory is refused by --set and --check', (t) => {
  const { home } = sandbox(t);
  mkdirSync(join(home, '.claude', 'plans'), { recursive: true });
  symlinkSync(join(home, '.claude', 'plans'), join(home, 'plans'));
  let res = run(home, ['home', '--no-repo', '--set', '~/plans']);
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /^home: refused, .* is under a \.claude directory \(from --set\)$/m);
  assert.equal(existsSync(mapFile(home)), false);
  res = run(home, ['home', '--check', join(home, 'plans')]);
  assert.equal(res.code, 1, res.out);
  assert.match(res.out, /is under a \.claude directory/);
});

test('a ~ value with a doubled slash stays under the home directory', (t) => {
  const { home } = sandbox(t);
  const res = run(home, ['home', '--no-repo', '--set', '~//etc/plans']);
  assert.equal(res.code, 0, res.out + res.err);
  assert.equal(res.out, `home: ${join(home, 'etc', 'plans')} (from --set)\n`);
});

// The map

test('an unreadable or read-only home directory: a stated line resolves with one warning, not stated still printed', (t) => {
  for (const mode of [0o555, 0o000]) {
    const { base, home } = sandbox(t);
    const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: ../plans\n' });
    const bare = repo(home, join(base, 'bare'));
    chmodSync(home, mode);
    let res = run(home, ['home', r], base);
    assert.equal(res.code, 0, res.err);
    assert.equal(res.out, `home: ${join(base, 'plans')} (from AGENTS.md)\n`);
    assert.equal(res.err.split('\n').filter((l) => l.startsWith('warning: plan-home map not written (')).length, 1, res.err);
    res = run(home, ['home', bare], base);
    assert.equal(res.code, 1);
    assert.equal(res.out, 'home: not stated\n');
    chmodSync(home, 0o755);
  }
});

test('an unparsable map counts as empty', (t) => {
  const { base, home } = sandbox(t);
  const r = repo(home, join(base, 'server'));
  mkdirSync(dirname(mapFile(home)), { recursive: true });
  writeFileSync(mapFile(home), '{not json');
  const res = run(home, ['home', r]);
  assert.equal(res.code, 1);
  assert.equal(res.out, 'home: not stated\n');
});

// Exports

test('exports: map helpers, mainWorkTree, resolveHome and commitGuard rule 3', async (t) => {
  const { base, home } = sandbox(t);
  const saved = process.env.HOME;
  process.env.HOME = home;
  t.after(() => { process.env.HOME = saved; });
  const mod = await import(pathToFileURL(SCRIPT).href);
  assert.deepEqual(mod.readMap(), {});
  assert.equal(mod.writeMap({ 'no-repo': { home: '~/plans', from: 'asked' } }), null);
  assert.deepEqual(mod.readMap(), { 'no-repo': { home: '~/plans', from: 'asked' } });

  const r = repo(home, join(base, 'server'), { 'AGENTS.md': 'Plans: .plans\n' });
  exclude(r, '.plans/');
  const wt = join(base, 'server-wt');
  git(home, r, 'worktree', 'add', '-q', wt);
  assert.equal(mod.mainWorkTree(wt), r);
  assert.equal(mod.mainWorkTree(join(base, 'nowhere')), null);
  const res = mod.resolveHome(wt);
  assert.equal(res.status, 'ok');
  assert.equal(res.home, join(r, '.plans'));
  assert.equal(res.source, 'AGENTS.md');

  const planDir = join(r, '.plans', '2026-01-01-x');
  mkdirSync(planDir, { recursive: true });
  writeFileSync(join(planDir, 'plan.md'), '# x\n');
  let g = mod.commitGuard(join(r, '.plans'), { planDir });
  assert.deepEqual([g.ok, g.topLevel], [true, r]);
  git(home, r, 'add', '-f', join(planDir, 'plan.md'));
  g = mod.commitGuard(join(r, '.plans'), { planDir });
  assert.equal(g.ok, false);
  assert.match(g.reason, /git would commit it/);
  assert.equal(mod.commitGuard(join(base, 'out', 'plans')).topLevel, null);
});
