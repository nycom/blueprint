#!/usr/bin/env node
// Plan-home resolver and commit guard for the plan skill. Node stdlib only.
//
// Commands:
//   home <repo or dir>            resolve the plan home: AGENTS.md, CLAUDE.md, then the map
//   home --no-repo                read only the map's "no-repo" entry
//   home --check <dir>            commit guard rules 1 and 2 on exactly <dir>
//   home <repo or dir> --set <path> [--exclude] [--agents]
//   home --no-repo --set <path> [--exclude]
// Exit codes: 0 ok, 1 not stated or refused, 2 usage or input error.
//
// Exports:
//   commitGuard(absPath, {planDir}) -> {ok, reason, topLevel}
//   readMap() -> object
//   writeMap(map) -> warning string | null
//   resolveHome(repoOrDir) -> {status: 'ok'|'not-stated'|'refused', home, source, reason, key, value}
//     (repoOrDir null = the no-repo entry; key is the map key, value the stated or stored path)
//   mainWorkTree(dir) -> path | null
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const NO_REPO = 'no-repo';
const PLANS_LINE = /^Plans: +`?([^`]+?)`?\s*$/;
const ANY_PLANS_LINE = /^\s*plans:/i;

class UsageError extends Error {}

const git = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
const mapPath = () => join(homedir(), '.config', 'blueprint', 'homes.json');

// "~" and "~/x" are under the home directory; anything else resolves against base.
const expand = (value, base) =>
  value === '~' || value.startsWith('~/') ? resolve(homedir(), value.slice(2)) : resolve(base ?? '', value);

// Path of p relative to base when p lies inside base, else null.
function inside(base, p) {
  const rel = relative(base, p);
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel) ? rel || '.' : null;
}

export function readMap() {
  try {
    const map = JSON.parse(readFileSync(mapPath(), 'utf8'));
    return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  } catch {
    return {};
  }
}

export function writeMap(map) {
  try {
    mkdirSync(dirname(mapPath()), { recursive: true });
    writeFileSync(mapPath(), JSON.stringify(map, null, 2) + '\n');
    return null;
  } catch (e) {
    return `warning: plan-home map not written (${e.message})`;
  }
}

// The main work tree: the first entry of `git worktree list --porcelain`.
export function mainWorkTree(dir) {
  const r = git(dir, 'worktree', 'list', '--porcelain');
  const m = r.status === 0 && /^worktree (.+)$/m.exec(r.stdout);
  return m ? m[1] : null;
}

// The work tree containing absPath, found from its nearest existing ancestor,
// and absPath rewritten onto that ancestor's real path.
function containingWorkTree(absPath) {
  let ancestor = absPath;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const realAncestor = realpathSync(ancestor);
  const r = git(realAncestor, 'rev-parse', '--show-toplevel');
  return { real: join(realAncestor, relative(ancestor, absPath)), top: r.status === 0 ? r.stdout.trim() : null };
}

const claudeReason = (absPath) =>
  absPath.split(sep).includes('.claude') ? `plan home ${absPath} is under a .claude directory` : null;

const excludeFile = (top) => resolve(top, git(top, 'rev-parse', '--git-path', 'info/exclude').stdout.trim());

// Rule 1: no .claude segment. Rule 2: inside a work tree, the home must be ignored there.
// Rule 3 (planDir given): nothing under planDir is tracked or visible as untracked.
export function commitGuard(absPath, { planDir } = {}) {
  const bad = claudeReason(absPath);
  if (bad) return { ok: false, reason: bad, topLevel: null };
  const { real, top } = containingWorkTree(absPath);
  if (!top) return { ok: true, reason: null, topLevel: null };
  const r = git(top, 'check-ignore', '-q', join(real, 'probe'));
  if (r.status === 1) return { ok: false, reason: `plan home ${absPath} is inside ${top} and git would commit it`, topLevel: top };
  if (r.status !== 0) return { ok: false, reason: `plan home ${absPath}: ${r.stderr.trim()}`, topLevel: top };
  if (planDir) {
    const dir = containingWorkTree(planDir).real;
    if (git(top, 'ls-files', '--', dir).stdout || git(top, 'status', '--porcelain', '--', dir).stdout) {
      return { ok: false, reason: `plan dir ${planDir} is inside ${top} and git would commit it`, topLevel: top };
    }
  }
  return { ok: true, reason: null, topLevel: top };
}

// The first `Plans:` line of AGENTS.md, then of CLAUDE.md, at the repo root.
function statedLine(top) {
  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    let text;
    try {
      text = readFileSync(join(top, file), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      const m = PLANS_LINE.exec(line);
      if (m) return { file, value: m[1] };
    }
  }
  return null;
}

export function resolveHome(repoOrDir) {
  const top = repoOrDir == null ? null : mainWorkTree(repoOrDir);
  const key = top ?? NO_REPO;
  const stated = top && statedLine(top);
  let source, value;
  if (stated) ({ file: source, value } = stated);
  else {
    const entry = readMap()[key];
    if (typeof entry?.home !== 'string') return { status: 'not-stated', home: null, source: null, reason: null, key, value: null };
    source = 'map';
    value = entry.home;
  }
  const home = expand(value, top);
  const g = commitGuard(home);
  return { status: g.ok ? 'ok' : 'refused', home, source, reason: g.reason, key, value };
}

const out = (line) => console.log(line);
const warn = (warning) => warning && console.error(warning);

function lookup(dir) {
  const r = resolveHome(dir);
  if (r.status === 'not-stated') {
    out('home: not stated');
    return 1;
  }
  if (r.status === 'refused') {
    out(`home: refused, ${r.reason} (from ${r.source})`);
    if (r.source !== 'map') out(`or edit the "Plans:" line in ${join(r.key, r.source)}`);
    return 1;
  }
  if (r.source !== 'map') {
    const map = readMap();
    if (map[r.key]?.home !== r.value || map[r.key]?.from !== r.source) {
      map[r.key] = { home: r.value, from: r.source };
      warn(writeMap(map));
    }
  }
  out(`home: ${r.home} (from ${r.source})`);
  return 0;
}

function check(dir) {
  const g = commitGuard(dir);
  if (g.ok) {
    out(`home: ${dir} (from --dir)`);
    return 0;
  }
  const fix = g.topLevel
    ? `; fix: add ${inside(g.topLevel, containingWorkTree(dir).real)}/ to ${excludeFile(g.topLevel)}`
    : '';
  out(`home: refused, ${g.reason}${fix} (from --dir)`);
  return 1;
}

// The `--set` steps, in order; a failed step stops with exit 1 and nothing written.
function setHome(dir, value, { exclude, agents }) {
  const top = dir && mainWorkTree(dir);
  if (!top && agents) throw new UsageError('--agents needs a git repo');
  if (!top && !isAbsolute(value) && !value.startsWith('~/')) {
    out('home: refused, a no-repo home must be absolute or start with ~/');
    return 1;
  }
  const abs = expand(value, top);
  const refuse = (reason, ...more) => {
    out(`home: refused, ${reason} (from --set)`);
    more.forEach(out);
    return 1;
  };
  // (1) guard rule 1
  const bad = claudeReason(abs);
  if (bad) return refuse(bad);
  // (2) a stated line wins; --agents never adds a second `Plans:` line
  const agentsFile = top && join(top, 'AGENTS.md');
  if (top) {
    const stated = statedLine(top);
    if (stated && expand(stated.value, top) !== abs) {
      return refuse(`${stated.file} states "Plans: ${stated.value}"`, `or edit the "Plans:" line in ${join(top, stated.file)}`);
    }
    if (agents && existsSync(agentsFile) && !lstatSync(agentsFile).isSymbolicLink()) {
      const held = readFileSync(agentsFile, 'utf8').split('\n').find((l) => ANY_PLANS_LINE.test(l));
      if (held !== undefined) return refuse('AGENTS.md already holds a Plans line', held);
    }
  }
  // (3) --exclude: append to the containing work tree's info/exclude unless already ignored
  const { real, top: workTree } = containingWorkTree(abs);
  let undo = () => {};
  if (exclude && workTree && git(workTree, 'check-ignore', '-q', join(real, 'probe')).status !== 0) {
    const file = excludeFile(workTree);
    const before = existsSync(file) ? readFileSync(file) : null;
    mkdirSync(dirname(file), { recursive: true });
    appendFileSync(file, (before?.length && before.at(-1) !== 10 ? '\n' : '') + `${inside(workTree, real)}/\n`);
    undo = () => (before ? writeFileSync(file, before) : rmSync(file));
  }
  // (4) guard rule 2
  const g = commitGuard(abs);
  if (!g.ok) {
    undo();
    return refuse(g.reason);
  }
  // (5) the map
  const map = readMap();
  map[top ?? NO_REPO] = { home: value, from: 'asked' };
  warn(writeMap(map));
  out(`home: ${abs} (from --set)`);
  // (6) --agents: append the line to the working copy, never the index
  if (agents) {
    const underHome = inside(homedir(), abs);
    const line = `Plans: ${inside(top, abs) ?? (underHome ? `~/${underHome}` : abs)}`;
    if (lstatSync(agentsFile, { throwIfNoEntry: false })?.isSymbolicLink()) {
      out(`AGENTS.md is a symlink and was not edited; add this line yourself: ${line}`);
    } else {
      const before = existsSync(agentsFile) ? readFileSync(agentsFile) : null;
      appendFileSync(agentsFile, (before?.length ? (before.at(-1) === 10 ? '\n' : '\n\n') : '') + `${line}\n`);
      out(`appended to ${agentsFile}: ${line}`);
    }
  }
  return 0;
}

function cmdHome(argv) {
  const { values: o, positionals: pos } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      'no-repo': { type: 'boolean' },
      check: { type: 'boolean' },
      set: { type: 'string' },
      exclude: { type: 'boolean' },
      agents: { type: 'boolean' },
    },
  });
  const noRepo = Boolean(o['no-repo']);
  if (pos.length !== (noRepo ? 0 : 1)) throw new UsageError('home takes one repo or dir, or --no-repo');
  if (o.check && (noRepo || o.set !== undefined || o.exclude || o.agents)) throw new UsageError('--check takes only a dir');
  if ((o.exclude || o.agents) && o.set === undefined) throw new UsageError('--exclude and --agents need --set');
  const dir = noRepo ? null : resolve(pos[0]);
  if (o.check) return check(dir);
  if (dir && !existsSync(dir)) throw new UsageError(`no such directory: ${dir}`);
  if (o.set !== undefined) return setHome(dir, o.set, o);
  return lookup(dir);
}

const COMMANDS = { home: cmdHome };

function main(argv) {
  const [name, ...rest] = argv;
  try {
    if (!Object.hasOwn(COMMANDS, name ?? '')) throw new UsageError(`unknown command: ${name ?? '(none)'}`);
    return COMMANDS[name](rest);
  } catch (e) {
    if (!(e instanceof UsageError) && !e.code?.startsWith('ERR_PARSE_ARGS')) throw e;
    console.error(`usage: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
