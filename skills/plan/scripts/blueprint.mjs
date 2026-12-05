#!/usr/bin/env node
// Plan-dir script for the plan skill: plan home, render, lint, seal, list. Node stdlib only.
//
// Commands:
//   home <repo or dir>            resolve the plan home: AGENTS.md, CLAUDE.md, then the map
//   home --no-repo                read only the map's "no-repo" entry
//   home --check <dir>            commit guard rules 1 and 2 on exactly <dir>
//   home <repo or dir> --set <path> [--exclude] [--agents]
//   home --no-repo --set <path> [--exclude]
//   render <plan dir>             write launch.json and the marked region of plan.md
//   lint <plan dir>               one line per check: <id> pass | fail | not-run  <message>
//   seal <plan dir> [--hydra <skill dir>]   lint, hydra's check-args.mjs for a hydra target, then seal.json
//   list                          plan dirs of every home in the map: status, date, host repo
// Exit codes: 0 ok, 1 not stated, refused or a check failed, 2 usage or input error.
//
// Exports:
//   commitGuard(absPath, {planDir}) -> {ok, reason, topLevel}
//   readMap() -> object
//   writeMap(map) -> warning string | null
//   resolveHome(repoOrDir) -> {status: 'ok'|'not-stated'|'refused', home, source, reason, key, value}
//     (repoOrDir null = the no-repo entry; key is the map key, value the stated or stored path)
//   mainWorkTree(dir) -> path | null
//   CHECK_IDS, GRAMMAR (line regexes), MARKER_START, MARKER_END
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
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
  value === '~' || value.startsWith('~/') ? resolve(join(homedir(), value.slice(1))) : resolve(base ?? '', value);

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
  const { real, top } = containingWorkTree(absPath);
  const bad = claudeReason(absPath) ?? claudeReason(real);
  if (bad) return { ok: false, reason: bad, topLevel: null };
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

// ---- plan dir: render, lint, seal, list ----

export const MARKER_START = '<!-- blueprint:generated:start -->';
export const MARKER_END = '<!-- blueprint:generated:end -->';
export const CHECK_IDS = ['placeholders', 'location', 'fresh', 'facts', 'render', 'recon-clean', 'contract', 'ui-harness', 'ui-states'];
const DATE = String.raw`\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])`;
export const GRAMMAR = {
  decision: new RegExp(String.raw`^D-\d{3,} ${DATE} \| .+ \| .+ \| source: [^|]+ \| door: (?:one|two)-way$`),
  mockup: new RegExp(String.raw`^MOCKUP /.+ sha256:[0-9a-f]{64} \| chosen by the user ${DATE}$`),
  contract: /^CONTRACT (C\d+): \S.*$/,
  pair: /^PAIR (\S+) (\S+) \| contract: (C\d+) \| safe if only the first repo lands: (yes|no), because \S.*$/,
  fact: /^(F-\d{3,}) (\S+) (\S+):(\d+) \| (.*)$/,
  surface: /^### Surface: (\S.*)$/,
};
const SLOT = /(?<!\w)<(?![^<>\n]*(?:\/>|\w=["']))[^\s<>!=-][^<>\n]*>/;
const PLACEHOLDERS = [/\bTBD\b/, /\bTODO\b/, /handle edge cases/i, /\blorem\b/i, SLOT];
// A code span holds a literal value, so its `<...>` is no slot, unless the whole span is one slot such as `<cmd>`.
const outsideCode = (l) => l.replace(/`[^`\n]+`/g, (span) => (/^`<[^<>]+>`$/.test(span) ? span : ''));
const BAD_COPY = [/\blorem\b/i, /\bTBD\b/, /something went wrong/i, /\bSubmit\b(?!\s+\w)/];
const STATES = ['ideal', 'empty', 'loading', 'error'];
const RENDER_FIX = 'edit hydra-args.json or briefs/<id>.md, then re-render';

const lines = (text) => (text ?? '').split('\n');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const listDir = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};
const originSha = (repo, base) => git(repo, 'rev-parse', '--verify', '-q', `origin/${base}^{commit}`).stdout.trim();

// Flat `key: value` frontmatter; a trailing ` # comment` is dropped.
function frontmatter(text) {
  const fm = {};
  for (const line of lines(/^---\n([\s\S]*?)\n---\n/.exec(text)?.[1])) {
    const m = /^([\w-]+):\s*(.*?)(?:\s+#.*)?$/.exec(line);
    if (m) fm[m[1]] = m[2];
  }
  return fm;
}

function loadPlan(dir) {
  if (!existsSync(join(dir, 'plan.md'))) throw new UsageError(`no plan.md in ${dir}`);
  const text = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null);
  const json = (f) => {
    try {
      return text(f) == null ? null : JSON.parse(text(f));
    } catch (e) {
      throw new UsageError(`${f}: ${e.message}`);
    }
  };
  const plan = text('plan.md');
  const fm = frontmatter(plan);
  if (!['hydra', 'standalone'].includes(fm.target)) throw new UsageError(`plan.md target is ${fm.target ?? 'unset'}; use hydra or standalone`);
  if (fm.ui !== undefined && !['none', 'S', 'full'].includes(fm.ui)) throw new UsageError(`plan.md ui is ${fm.ui}; use none, S or full`);
  const args = json('hydra-args.json');
  const recon = json('recon.json');
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const listsOrUnset = (w) => ['files', 'after'].every((k) => w[k] === undefined || Array.isArray(w[k]));
  if (args !== null && !(isObject(args) && Array.isArray(args.workstreams ?? []) && (args.workstreams ?? []).every((w) => isObject(w) && listsOrUnset(w)))) {
    throw new UsageError('hydra-args.json: expected an object whose workstreams is an array of objects, each files and after an array');
  }
  if (recon !== null && !(isObject(recon) && isObject(recon.repos ?? {}) && Object.values(recon.repos ?? {}).every(isObject))) {
    throw new UsageError('recon.json: expected an object whose repos maps each repo path to an object');
  }
  const briefIds = listDir(join(dir, 'briefs')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
  const repos = [...new Set([...Object.keys(recon?.repos ?? {}), ...(args?.workstreams ?? []).map((w) => w.repo)])];
  const prose = ['plan.md', ...briefIds.map((id) => `briefs/${id}.md`), 'decisions.md', 'ux.md'];
  return { dir, text, plan, fm, args, recon, briefIds, repos, prose };
}

function planArg(argv, name, options = {}) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options });
  if (positionals.length !== 1) throw new UsageError(`${name} takes one plan dir`);
  const dir = resolve(positionals[0]);
  if (!existsSync(dir)) throw new UsageError(`no such plan dir: ${dir}`);
  return { dir, values };
}

// The content between the two marker lines, as string offsets.
function regionOf(plan) {
  const start = plan.indexOf(`${MARKER_START}\n`);
  const end = plan.indexOf(MARKER_END, start);
  return start < 0 || end < 0 ? null : { from: start + MARKER_START.length + 1, to: end };
}

const cell = (s) => String(s).replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|');
const codeCell = (s) => cell(`\`${s}\``);

// launch.json: hydra-args.json with each brief inlined; region: the workstream table.
function rendered(p) {
  const ws = Array.isArray(p.args?.workstreams) ? p.args.workstreams : [];
  const workstreams = ws.map((w) => {
    const brief = p.text(`briefs/${w.id}.md`);
    if (brief == null) throw new UsageError(`no briefs/${w.id}.md for workstream ${w.id}`);
    return { ...w, brief };
  });
  const rows = ws.map(
    (w) =>
      `| ${cell(w.id)} | ${cell(w.repo)} | ${w.files ? w.files.map(codeCell).join(', ') : '-'} | ${w.after ? cell(w.after.join(', ')) : '-'} | ` +
      `${cell(`${w.model} / ${w.reviewModel ?? 'default'}`)} | ${codeCell(w.gate)} |`,
  );
  const region = [
    'Generated. Change it through chat, `hydra-args.json` or `briefs/<id>.md`, then re-render.',
    '| ID | Repo | Files | After | Model / Review | Gate |',
    '|---|---|---|---|---|---|',
    ...rows,
  ];
  return { launch: JSON.stringify({ ...p.args, workstreams }, null, 2) + '\n', region: region.join('\n') + '\n' };
}

function cmdRender(argv) {
  const { dir } = planArg(argv, 'render');
  const p = loadPlan(dir);
  if (!p.args) throw new UsageError(`no hydra-args.json in ${dir}`);
  const at = regionOf(p.plan);
  if (!at) throw new UsageError(`plan.md has no ${MARKER_START} ... ${MARKER_END} region`);
  const { launch, region } = rendered(p);
  writeFileSync(join(dir, 'launch.json'), launch);
  writeFileSync(join(dir, 'plan.md'), p.plan.slice(0, at.from) + region + p.plan.slice(at.to));
  out(`render: wrote launch.json and the plan.md region in ${dir}`);
  return 0;
}

// `- <label>` lines under a `## <name>` heading, with their line numbers.
function section(text, name) {
  const found = [];
  let on = false;
  lines(text).forEach((l, i) => {
    if (l.startsWith('## ')) on = new RegExp(`^## ${name}\\b`).test(l);
    else if (on && l.startsWith('- ')) found.push({ n: i + 1, text: l });
  });
  return found;
}

// Each check returns a list of failures (empty = pass) or a string: the reason it did not run.
const CHECKS = {
  placeholders(p) {
    const hits = [];
    for (const f of p.prose) {
      let t = p.text(f);
      if (t == null) continue;
      const at = f === 'plan.md' && regionOf(t);
      if (at) t = t.slice(0, at.from) + t.slice(at.from, at.to).replace(/[^\n]/g, '') + t.slice(at.to);
      lines(t).forEach((l, i) => {
        const found = PLACEHOLDERS.map((re) => re.exec(re === SLOT ? outsideCode(l) : l)?.[0]).filter(Boolean);
        const grammar = f === 'decisions.md' && (/^D-\d/.test(l) ? GRAMMAR.decision : l.startsWith('MOCKUP') ? GRAMMAR.mockup : null);
        if (found.length) hits.push(`${f}:${i + 1} ${found.join(', ')}`);
        else if (grammar && !grammar.test(l)) hits.push(`${f}:${i + 1} ${l.split(' ')[0]} line does not match its grammar`);
      });
    }
    return hits;
  },
  location(p) {
    const fails = [];
    const g = commitGuard(p.dir, { planDir: p.dir });
    if (!g.ok) {
      const fix = g.topLevel ? `; fix: add ${inside(g.topLevel, containingWorkTree(p.dir).real)}/ to ${excludeFile(g.topLevel)}` : '';
      fails.push(g.reason + fix);
    }
    for (const k of ['acceptance', 'decisionLog']) {
      const v = p.args?.[k];
      if (typeof v === 'string' && v.split('/').includes('.claude')) fails.push(`${k} ${v} has a .claude segment`);
    }
    return fails;
  },
  fresh(p) {
    if (!p.recon) return 'no recon.json';
    if (!Object.keys(p.recon.repos ?? {}).length && /^F-/m.test(p.text('facts.md') ?? '')) {
      return ['facts.md has F- lines but recon.json has no repos; write repos: { "<absolute repo path>": { key, base, baseSha, ... } }'];
    }
    return Object.entries(p.recon.repos ?? {}).flatMap(([repo, r]) => {
      if (git(repo, 'fetch', '-q', 'origin').status !== 0) return [`${repo}: git fetch failed, not fresh`];
      const now = originSha(repo, r.base);
      return now === r.baseSha ? [] : [`${repo}: origin/${r.base} is ${now || 'missing'}, recon.json has ${r.baseSha}: not fresh`];
    });
  },
  facts(p) {
    if (!p.recon) return 'no recon.json';
    const fails = [];
    const defined = new Set();
    lines(p.text('facts.md')).forEach((l, i) => {
      if (!l.startsWith('F-')) return;
      const m = GRAMMAR.fact.exec(l);
      if (!m) return fails.push(`facts.md:${i + 1} does not match the F- line grammar`);
      const [, id, key, path, n, text] = m;
      defined.add(id);
      const [repo, r] = Object.entries(p.recon.repos ?? {}).find(([, x]) => x.key === key) ?? [];
      if (!repo) return fails.push(`${id}: no repo with key ${key} in recon.json`);
      const show = spawnSync('git', ['-C', repo, 'show', `${r.baseSha}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 30 });
      if (show.status !== 0) return fails.push(`${id}: ${path} not found at ${r.baseSha} in ${repo}`);
      const actual = (show.stdout.split('\n')[n - 1] ?? '').trim();
      if (actual !== text.trim()) fails.push(`${id}: ${path}:${n} reads "${actual}" at baseSha`);
    });
    const cited = new Set(p.prose.flatMap((f) => (p.text(f) ?? '').match(/\bF-\d{3,}\b/g) ?? []));
    for (const id of [...cited].sort()) if (!defined.has(id)) fails.push(`${id} is cited but not in facts.md`);
    return fails;
  },
  render(p) {
    if (!p.args) return ['no hydra-args.json', RENDER_FIX];
    const ids = (p.args.workstreams ?? []).map((w) => w.id);
    const noBrief = ids.filter((id) => !p.briefIds.includes(id));
    const noWorkstream = p.briefIds.filter((id) => !ids.includes(id));
    const fails = [];
    if (noBrief.length || noWorkstream.length) {
      fails.push(`ids in hydra-args.json and briefs/*.md differ (no brief: ${noBrief.join(', ') || '-'}; no workstream: ${noWorkstream.join(', ') || '-'})`);
    } else {
      const { launch, region } = rendered(p);
      const at = regionOf(p.plan);
      if (p.text('launch.json') !== launch) fails.push('launch.json differs from a fresh render');
      if (!at || p.plan.slice(at.from, at.to) !== region) fails.push('the marked region of plan.md differs from a fresh render');
    }
    return fails.length ? [...fails, RENDER_FIX] : [];
  },
  'recon-clean'(p) {
    if (!p.recon) return 'no recon.json';
    return Object.entries(p.recon.repos ?? {})
      .filter(([, r]) => typeof r.worktree === 'string' && existsSync(r.worktree))
      .map(([repo, r]) => `recon worktree ${r.worktree} still exists; remove it: git -C ${repo} worktree remove --force ${r.worktree}`);
  },
  contract(p) {
    const fails = [];
    const log = lines(p.text('decisions.md'));
    log.forEach((l, i) => {
      if (!l.startsWith('PAIR ')) return;
      const m = GRAMMAR.pair.exec(l) ?? /^PAIR (\S+) (\S+) \| contract: (C\d+)/.exec(l);
      if (!m) return fails.push(`decisions.md:${i + 1} PAIR line names no "contract: C<n>"`);
      const [, a, b, c, safe] = m;
      for (const f of new Set(p.fm.target === 'hydra' ? [`briefs/${a}.md`, `briefs/${b}.md`] : ['plan.md'])) {
        if (!new RegExp(`\\bContract ${c}\\b`).test(p.text(f) ?? '')) fails.push(`${f} lacks "Contract ${c}"`);
      }
      if (!safe) fails.push(`decisions.md:${i + 1} PAIR ${a} ${b} lacks "safe if only the first repo lands: yes|no, because <reason>"`);
      else if (safe === 'no' && !log.some((x) => x.startsWith(`Expand-then-contract ${c}:`))) {
        fails.push(`PAIR ${a} ${b} is not safe alone and decisions.md has no "Expand-then-contract ${c}:" line`);
      }
    });
    return fails;
  },
  // A repo with a UI surface (every repo when none has one) must have a harness for any automated line.
  'ui-harness'(p) {
    if (!p.recon) return 'no recon.json';
    const ux = p.text('ux.md');
    if (ux == null) return ['no ux.md'];
    const repos = Object.entries(p.recon.repos ?? {});
    const ui = repos.filter(([, r]) => r.surface && r.surface !== 'none');
    const bare = (ui.length ? ui : repos).filter(([, r]) => r.harness == null).map(([repo]) => repo);
    return section(ux, 'Verify')
      .filter(({ text }) => text.includes('| automated:'))
      .flatMap(({ n }) => bare.map((repo) => `ux.md:${n} is automated, but ${repo} has harness null in recon.json; make it by-eye`));
  },
  'ui-states'(p) {
    const ux = p.text('ux.md');
    if (ux == null) return ['no ux.md'];
    const fails = [];
    const surfaces = [];
    lines(ux).forEach((l, i) => {
      const m = GRAMMAR.surface.exec(l);
      if (m) surfaces.push({ name: m[1], n: i + 1, states: {} });
      else if (l.startsWith('#')) surfaces.push(null);
      const s = surfaces.at(-1) && /^- (ideal|empty|loading|error):(.*)$/.exec(l);
      if (s) surfaces.at(-1).states[s[1]] = { n: i + 1, value: s[2].trim() };
    });
    if (!surfaces.some(Boolean)) fails.push('ux.md has no "### Surface:" block');
    for (const { name, n, states } of surfaces.filter(Boolean)) {
      for (const state of STATES) {
        const s = states[state];
        if (!s?.value) {
          fails.push(`ux.md:${n} surface ${name} has no filled ${state} line`);
          continue;
        }
        if (/^unreachable because \S/.test(s.value)) continue;
        for (const bad of BAD_COPY.map((re) => re.exec(s.value)?.[0]).filter(Boolean)) fails.push(`ux.md:${s.n} ${state} copy has "${bad}"`);
        if (state === 'error' && !/\| recover: \S/.test(s.value)) fails.push(`ux.md:${s.n} error line has no "| recover:"`);
      }
    }
    for (const { n } of section(ux, 'Data bindings').filter(({ text }) => !/\bF-\d{3,}\b|\bC\d+\b/.test(text))) {
      fails.push(`ux.md:${n} data binding cites neither an F-id nor a contract id`);
    }
    return fails;
  },
};

// Required for: true, or the reason the check does not apply to this plan.
const REQUIRED = {
  render: (p) => p.fm.target === 'hydra' || `target ${p.fm.target ?? 'unset'}`,
  contract: (p) => p.repos.length >= 2 || `${p.repos.length} repo`,
  'ui-harness': (p) => p.fm.ui === 'full' || `ui ${p.fm.ui ?? 'unset'}`,
  'ui-states': (p) => p.fm.ui === 'full' || `ui ${p.fm.ui ?? 'unset'}`,
};

function lintPlan(dir) {
  const p = loadPlan(dir);
  const results = CHECK_IDS.map((id) => {
    const required = REQUIRED[id]?.(p) ?? true;
    if (required !== true) return { id, result: 'not-run', message: `not required: ${required}`, required: false };
    const r = CHECKS[id](p);
    if (typeof r === 'string') return { id, result: 'not-run', message: r, required: true };
    return { id, result: r.length ? 'fail' : 'pass', message: r.join('; '), required: true };
  });
  const failed = results.some((r) => r.result === 'fail' || (r.required && r.result === 'not-run'));
  for (const r of results) out(`${r.id} ${r.result}${r.message ? `  ${r.message}` : ''}`);
  return { p, results, code: failed ? 1 : 0 };
}

const cmdLint = (argv) => lintPlan(planArg(argv, 'lint').dir).code;

// Hydra's skill dir: --hydra, a `hydra=` line in the config, then the highest cached version.
function hydraSkillDir(flag) {
  if (flag) return resolve(flag);
  try {
    const m = /^hydra=(.+)$/m.exec(readFileSync(join(homedir(), '.config', 'blueprint', 'config'), 'utf8'));
    if (m) return expand(m[1].trim());
  } catch {}
  const cache = join(homedir(), '.claude', 'plugins', 'cache');
  let best = null;
  for (const market of listDir(cache)) {
    for (const v of listDir(join(cache, market, 'hydra'))) {
      if (!/^\d+\.\d+\.\d+$/.test(v)) continue;
      const parts = v.split('.').map(Number);
      if (!best || (parts.map((x, i) => x - best.parts[i]).find((d) => d !== 0) ?? 0) > 0) {
        best = { parts, dir: join(cache, market, 'hydra', v, 'skills', 'run') };
      }
    }
  }
  return best?.dir ?? null;
}

function cmdSeal(argv) {
  const { dir, values } = planArg(argv, 'seal', { hydra: { type: 'string' } });
  const refuse = (reason) => {
    out(`seal: refused, ${reason}`);
    return 1;
  };
  const target = loadPlan(dir).fm.target;
  const skill = target === 'hydra' ? hydraSkillDir(values.hydra) : null;
  const checkArgs = skill && join(skill, 'check-args.mjs');
  if (target === 'hydra' && !existsSync(checkArgs ?? '')) {
    return refuse(`update hydra (${skill ? `no check-args.mjs in ${skill}` : 'no hydra skill dir found'})`);
  }
  const { p, results, code: lintCode } = lintPlan(dir);
  if (lintCode) return refuse('lint did not pass');
  let structuralSha;
  if (checkArgs) {
    for (const args of [[join(dir, 'launch.json')], [dir, '--structural']]) {
      const r = spawnSync(process.execPath, [checkArgs, ...args], { encoding: 'utf8' });
      if (r.status !== 0) {
        for (const text of [r.stdout, r.stderr]) if (text?.trim()) out(text.trimEnd());
        return refuse(`check-args.mjs ${args.slice(1).join(' ') || 'launch.json'} exited ${r.status}`);
      }
      if (args[1]) {
        try {
          structuralSha = JSON.parse(r.stdout.trim().split('\n').at(-1)).structuralSha;
        } catch {}
        if (typeof structuralSha !== 'string') return refuse(`check-args.mjs --structural printed no structuralSha: ${r.stdout.trim()}`);
      }
    }
  }
  const files = {};
  for (const f of ['plan.md', 'decisions.md', 'cases.md', 'ux.md', 'hydra-args.json', 'launch.json', ...p.briefIds.map((id) => `briefs/${id}.md`)]) {
    if (existsSync(join(dir, f))) files[f] = sha256(readFileSync(join(dir, f)));
  }
  let hydraVersionRead;
  try {
    hydraVersionRead = skill ? JSON.parse(readFileSync(join(skill, '..', '..', '.claude-plugin', 'plugin.json'), 'utf8')).version : undefined;
  } catch {}
  const seal = {
    sealedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    target,
    tier: p.fm.tier,
    files,
    structuralSha,
    repos: Object.fromEntries(Object.entries(p.recon.repos ?? {}).map(([repo, r]) => [repo, { base: r.base, baseSha: r.baseSha }])),
    checks: results.map(({ id, result }) => ({ id, result })),
    hydraVersionRead: typeof hydraVersionRead === 'string' ? hydraVersionRead : undefined,
  };
  writeFileSync(join(dir, 'seal.json'), JSON.stringify(seal, null, 2) + '\n');
  out(`seal: wrote ${join(dir, 'seal.json')}`);
  return 0;
}

// draft (no seal), sealed (seal matches), stale (a sealed file or a base moved), handed (hydra launched it).
function planStatus(dir) {
  if (existsSync(join(dir, 'handed'))) return 'handed';
  if (!existsSync(join(dir, 'seal.json'))) return 'draft';
  try {
    const seal = JSON.parse(readFileSync(join(dir, 'seal.json'), 'utf8'));
    for (const [f, hash] of Object.entries(seal.files ?? {})) {
      if (!existsSync(join(dir, f)) || sha256(readFileSync(join(dir, f))) !== hash) return 'stale';
    }
    for (const [repo, r] of Object.entries(seal.repos ?? {})) {
      const now = existsSync(repo) && originSha(repo, r.base);
      if (now && now !== r.baseSha) return 'stale';
    }
  } catch {
    return 'stale';
  }
  return 'sealed';
}

function cmdList(argv) {
  if (argv.length) throw new UsageError('list takes no arguments');
  const here = mainWorkTree(process.cwd());
  const plans = new Map();
  for (const [key, entry] of Object.entries(readMap())) {
    if (typeof entry?.home !== 'string' || (key !== NO_REPO && !existsSync(key))) continue;
    const home = expand(entry.home, key === NO_REPO ? undefined : key);
    for (const name of listDir(home).filter((n) => /^\d{4}-\d{2}-\d{2}-./.test(n)).sort()) {
      const dir = join(home, name);
      if (plans.has(dir) || !lstatSync(dir).isDirectory()) continue;
      let recon = null;
      try {
        recon = JSON.parse(readFileSync(join(dir, 'recon.json'), 'utf8'));
      } catch {}
      const mine = Boolean(here) && (recon?.host === here || Object.hasOwn(recon?.repos ?? {}, here));
      plans.set(dir, { dir, date: name.slice(0, 10), host: recon?.host ?? '-', mine, status: planStatus(dir) });
    }
  }
  const sorted = [...plans.values()].sort((a, b) => b.mine - a.mine || b.date.localeCompare(a.date) || b.dir.localeCompare(a.dir));
  for (const x of sorted) out(`${x.status}  ${x.date}  ${x.host}  ${x.dir}`);
  return 0;
}

const COMMANDS = { home: cmdHome, render: cmdRender, lint: cmdLint, seal: cmdSeal, list: cmdList };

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
