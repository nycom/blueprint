import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(root, 'skills', 'plan', 'scripts', 'blueprint.mjs');
const FIXTURES = join(root, 'test', 'fixtures');
const GOLDEN = join(FIXTURES, 'golden');
const TEMPLATES = join(root, 'skills', 'plan', 'templates');
const { CHECK_IDS, GRAMMAR, MARKER_START, MARKER_END } = await import(pathToFileURL(SCRIPT).href);

const PLAN_ID = '2026-12-05-profile-field';
const GOLDEN_PLAN_DIR = `/repos/server/.plans/${PLAN_ID}`;
const GOLDEN_SHA = { server: '1'.repeat(40), web: '2'.repeat(40) };

// One sandbox per test: <base>/home is HOME, plans, repos and origins sit beside it.
function sandbox(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'bp-core-')));
  const home = join(base, 'home');
  mkdirSync(home);
  t.after(() => rmSync(base, { recursive: true, force: true }));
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

function run(home, args, cwd = home) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, env: envFor(home), encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const filesUnder = (dir) =>
  readdirSync(dir, { recursive: true }).filter((f) => statSync(join(dir, f)).isFile()).map((f) => f.split('\\').join('/')).sort();
const lintLines = (out) => out.trim().split('\n').map((l) => l.split('  ')[0]);

// The clean fixture: golden (plus an optional overlay dir) copied into a temp dir outside every
// work tree, with the two repos and their bare origins built there, paths and baseSha rewritten,
// each cited F-line committed at its line number, then rendered.
function buildClean(t, { overlay } = {}) {
  const { base, home } = sandbox(t);
  const dir = join(base, 'plans', PLAN_ID);
  cpSync(GOLDEN, dir, { recursive: true });
  if (overlay) cpSync(overlay, dir, { recursive: true });
  const cited = {};
  for (const line of readFileSync(join(dir, 'facts.md'), 'utf8').split('\n')) {
    const m = GRAMMAR.fact.exec(line);
    if (m) ((cited[m[2]] ??= {})[m[3]] ??= {})[m[4]] = m[5];
  }
  const repos = {};
  for (const key of ['server', 'web']) {
    const repo = join(base, 'repos', key);
    const origin = join(base, 'origins', `${key}.git`);
    mkdirSync(origin, { recursive: true });
    git(home, origin, 'init', '-q', '--bare');
    mkdirSync(repo, { recursive: true });
    git(home, repo, 'init', '-q');
    for (const [path, byLine] of Object.entries(cited[key] ?? {})) {
      const n = Math.max(...Object.keys(byLine).map(Number));
      const body = Array.from({ length: n }, (_, i) => byLine[i + 1] ?? `// line ${i + 1}`).join('\n') + '\n';
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), body);
    }
    git(home, repo, 'add', '-A');
    git(home, repo, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(home, repo, 'remote', 'add', 'origin', origin);
    git(home, repo, 'push', '-q', 'origin', 'main');
    git(home, repo, 'fetch', '-q', 'origin');
    repos[key] = { dir: repo, origin, sha: git(home, repo, 'rev-parse', 'HEAD').trim() };
  }
  const swap = {
    [GOLDEN_PLAN_DIR]: dir,
    '/repos/server': repos.server.dir,
    '/repos/web': repos.web.dir,
    '/tmp/blueprint-recon/': `${base}/blueprint-recon/`,
    [GOLDEN_SHA.server]: repos.server.sha,
    [GOLDEN_SHA.web]: repos.web.sha,
  };
  const re = new RegExp(Object.keys(swap).map((k) => k.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|'), 'g');
  for (const f of filesUnder(dir)) writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replace(re, (m) => swap[m]));
  const r = run(home, ['render', dir]);
  assert.equal(r.code, 0, r.out + r.err);
  return { base, home, dir, repos };
}

// One seeded failing fixture per check id: a builder for the checks that need real git repos,
// an overlay directory under test/fixtures/<id>/ for the rest.
const BUILDERS = {
  location(t) {
    const c = buildClean(t);
    git(c.home, join(c.base, 'plans'), 'init', '-q');
    return c;
  },
  fresh(t) {
    const c = buildClean(t);
    git(c.home, c.repos.server.dir, 'commit', '-q', '--allow-empty', '-m', 'later');
    git(c.home, c.repos.server.dir, 'push', '-q', 'origin', 'main');
    return c;
  },
  facts(t) {
    const c = buildClean(t);
    const file = join(c.dir, 'facts.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('const fields = ["name", "email"]', 'const fields = ["name"]'));
    return c;
  },
  'recon-clean'(t) {
    const c = buildClean(t);
    const { worktree } = JSON.parse(readFileSync(join(c.dir, 'recon.json'), 'utf8')).repos[c.repos.web.dir];
    git(c.home, c.repos.web.dir, 'worktree', 'add', '-q', '--detach', worktree, 'HEAD');
    return c;
  },
};
const overlayDir = (id) => join(FIXTURES, id);
const isDir = (p) => existsSync(p) && statSync(p).isDirectory();
const fixtureFor = (id) => BUILDERS[id] ?? (isDir(overlayDir(id)) ? (t) => buildClean(t, { overlay: overlayDir(id) }) : null);

// A hydra skill dir stub: check-args.mjs records its argv and answers per CONTRACT C1.
function hydraStub(dir, { exit = 0, version } = {}) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'check-args.mjs'),
    `import { appendFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(join(dir, 'calls.log'))}, JSON.stringify(args) + '\\n');
if (args[1] === '--structural') console.log(JSON.stringify({ structuralSha: 'f'.repeat(64), casesSha: '', decisionsLines: 0, decisionsPrefixSha: '' }));
else console.log(${exit ? "'workstream web-field: files entry docs/ is a hot path'" : "'PASS'"});
process.exitCode = ${exit};
`,
  );
  if (version) {
    const manifest = join(dir, '..', '..', '.claude-plugin');
    mkdirSync(manifest, { recursive: true });
    writeFileSync(join(manifest, 'plugin.json'), JSON.stringify({ name: 'hydra', version }));
  }
  return dir;
}
const calls = (dir) => readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));

// Meta-test and seeded fixtures

test('meta: the check ids are the nine of the design, each with one seeded fixture', () => {
  assert.deepEqual(CHECK_IDS, ['placeholders', 'location', 'fresh', 'facts', 'render', 'recon-clean', 'contract', 'ui-harness', 'ui-states']);
  for (const id of CHECK_IDS) {
    assert.ok(fixtureFor(id), `no fixture for ${id}`);
    assert.ok(!(BUILDERS[id] && isDir(overlayDir(id))), `${id} has both a builder and a fixture dir`);
  }
});

test('meta: the clean fixture raises nothing', (t) => {
  const c = buildClean(t);
  const r = run(c.home, ['lint', c.dir]);
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(lintLines(r.out), CHECK_IDS.map((id) => `${id} pass`));
});

for (const id of CHECK_IDS) {
  test(`seeded fixture: ${id} fails, every other check passes`, (t) => {
    const c = fixtureFor(id)(t);
    const r = run(c.home, ['lint', c.dir]);
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(lintLines(r.out), CHECK_IDS.map((x) => `${x} ${x === id ? 'fail' : 'pass'}`), r.out);
    assert.match(r.out, new RegExp(`^${id} fail  \\S`, 'm'), 'the fail line carries a message');
  });
}

test('seeded messages name the fix', (t) => {
  const loc = BUILDERS.location(t);
  assert.match(run(loc.home, ['lint', loc.dir]).out, new RegExp(`^location fail .*add ${PLAN_ID}/ to .*info/exclude`, 'm'));
  const ren = fixtureFor('render')(t);
  assert.match(run(ren.home, ['lint', ren.dir]).out, /^render fail .*web-copy.*edit hydra-args\.json or briefs\/<id>\.md, then re-render$/m);
  const fr = BUILDERS.fresh(t);
  assert.match(run(fr.home, ['lint', fr.dir]).out, /^fresh fail .*not fresh/m);
});

// Lint: individual rules and exit codes

test('lint: a check that is not required for the plan is not-run and keeps exit 0', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('\nui: full\n', '\nui: none\n'));
  const r = run(c.home, ['lint', c.dir]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^ui-harness not-run  /m);
  assert.match(r.out, /^ui-states not-run  /m);
});

test('lint: a required check that cannot run is not-run and exits 1', (t) => {
  const c = buildClean(t);
  rmSync(join(c.dir, 'recon.json'));
  const r = run(c.home, ['lint', c.dir]);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /^fresh not-run  no recon\.json$/m);
});

test('lint: fresh fails a recon.json without a repos map when facts.md has F- lines', (t) => {
  const c = buildClean(t);
  const r = run(c.home, ['lint', c.dir]);
  writeFileSync(join(c.dir, 'recon.json'), JSON.stringify({ host: c.repos.server.dir, base: 'main', baseSha: c.repos.server.sha }));
  const flat = run(c.home, ['lint', c.dir]);
  assert.equal(r.code, 0, r.out);
  assert.equal(flat.code, 1, flat.out);
  assert.match(flat.out, /^fresh fail  .*recon\.json has no repos.*"<absolute repo path>": \{ key, base, baseSha/m);
});

test('lint: a failed fetch fails fresh with "not fresh"', (t) => {
  const c = buildClean(t);
  rmSync(c.repos.web.origin, { recursive: true });
  const r = run(c.home, ['lint', c.dir]);
  assert.match(r.out, /^fresh fail .*not fresh/m);
});

test('lint: placeholders flags slots, TBD, lorem and an unfilled date, never a generic type or the generated region', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  const decisions = join(c.dir, 'decisions.md');
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('## Decisions Waiting\n- none', '## Decisions Waiting\n- none\nReturns Promise<Profile> and Array<string>.'));
  assert.match(run(c.home, ['lint', c.dir]).out, /^placeholders pass$/m);
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('- none\nReturns', '- <question> | recommended: TBD\nLorem ipsum.\nReturns'));
  writeFileSync(decisions, readFileSync(decisions, 'utf8') + 'D-003 YYYY-MM-DD | Q | A | source: user | door: two-way\n');
  const out = run(c.home, ['lint', c.dir]).out;
  for (const hit of ['<question>', 'TBD', 'Lorem', 'decisions.md:18 D-']) assert.ok(out.split('\n')[0].includes(hit), `${hit} in ${out}`);
});

test('lint: contract fails a "no" pair without an expand-then-contract line', (t) => {
  const c = buildClean(t);
  const decisions = join(c.dir, 'decisions.md');
  const text = readFileSync(decisions, 'utf8').replace('lands: yes, because', 'lands: no, because');
  writeFileSync(decisions, text);
  assert.match(run(c.home, ['lint', c.dir]).out, /^contract fail .*Expand-then-contract C1/m);
  writeFileSync(decisions, text + 'Expand-then-contract C1: the server ships the field before the web reads it\n');
  assert.match(run(c.home, ['lint', c.dir]).out, /^contract pass$/m);
});

test('lint: facts fails a cited F-id that facts.md lacks', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('(F-002)', '(F-002, F-009)'));
  assert.match(run(c.home, ['lint', c.dir]).out, /^facts fail .*F-009/m);
});

test('lint: ui-states fails lorem copy, a bare Submit, a missing recover and an uncited binding', (t) => {
  const c = buildClean(t);
  const ux = join(c.dir, 'ux.md');
  writeFileSync(
    ux,
    readFileSync(ux, 'utf8')
      .replace('- ideal: Display name: Blue Fox', '- ideal: Lorem ipsum, then Submit')
      .replace(' | recover: Try again reloads the profile', '')
      .replace('- profile.displayName <- F-001 | Contract C1', '- profile.displayName <- the API'),
  );
  const line = run(c.home, ['lint', c.dir]).out.split('\n').find((l) => l.startsWith('ui-states'));
  for (const hit of ['lorem', 'Submit', 'recover', 'cites neither']) assert.ok(line.toLowerCase().includes(hit.toLowerCase()), `${hit} in ${line}`);
});

test('lint: render fails when launch.json or the marked region was edited after render', (t) => {
  const c = buildClean(t);
  const edits = [
    ['launch.json', '"sonnet"', '"opus"', /^render fail  launch\.json differs from a fresh render/m],
    ['plan.md', MARKER_END, `| extra | row |\n${MARKER_END}`, /^render fail  the marked region of plan\.md differs from a fresh render/m],
  ];
  for (const [f, from, to, expected] of edits) {
    const file = join(c.dir, f);
    const before = readFileSync(file, 'utf8');
    writeFileSync(file, before.replace(from, to));
    const r = run(c.home, ['lint', c.dir]);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, expected);
    writeFileSync(file, before);
  }
});

test('lint: location fails a .claude segment in acceptance or decisionLog', (t) => {
  const c = buildClean(t);
  const file = join(c.dir, 'hydra-args.json');
  const args = JSON.parse(readFileSync(file, 'utf8'));
  args.decisionLog = join(c.base, '.claude', 'plans', 'decisions.md');
  writeFileSync(file, JSON.stringify(args, null, 2) + '\n');
  assert.equal(run(c.home, ['render', c.dir]).code, 0);
  assert.match(run(c.home, ['lint', c.dir]).out, /^location fail .*decisionLog \S+ has a \.claude segment/m);
});

test('lint: contract fails a PAIR line without the "safe if only the first repo lands" part', (t) => {
  const c = buildClean(t);
  const decisions = join(c.dir, 'decisions.md');
  writeFileSync(decisions, readFileSync(decisions, 'utf8').replace(/ \| safe if only the first repo lands: yes, because [^\n]*/, ''));
  assert.match(run(c.home, ['lint', c.dir]).out, /^contract fail .*PAIR srv-field web-field lacks "safe if only the first repo lands/m);
});

test('lint: facts reads a cited file over 1 MB at baseSha', (t) => {
  const c = buildClean(t);
  const web = c.repos.web.dir;
  const file = join(web, 'src', 'profile', 'form.tsx');
  writeFileSync(file, readFileSync(file, 'utf8') + '// filler line\n'.repeat(90000));
  git(c.home, web, 'commit', '-q', '-am', 'grow');
  git(c.home, web, 'push', '-q', 'origin', 'main');
  const recon = join(c.dir, 'recon.json');
  writeFileSync(recon, readFileSync(recon, 'utf8').replace(c.repos.web.sha, git(c.home, web, 'rev-parse', 'HEAD').trim()));
  const r = run(c.home, ['lint', c.dir]);
  assert.match(r.out, /^facts pass$/m);
  assert.equal(r.code, 0, r.out);
});

test('lint: placeholders leaves markup with attributes or a self-closing tag alone', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('## Decisions Waiting\n- none', '## Decisions Waiting\n- none\nThe form is `<ProfileForm />` with `<input type="text">`.'));
  assert.match(run(c.home, ['lint', c.dir]).out, /^placeholders pass$/m);
});

test('lint: placeholders leaves a literal <arg> inside a code span alone, not a code span that is one slot', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  const values = 'Run `taskline --history <task>`; the progress line is `[<i>/<total>] <name>`.';
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('## Decisions Waiting\n- none', `## Decisions Waiting\n- none\n${values}`));
  assert.match(run(c.home, ['lint', c.dir]).out, /^placeholders pass$/m);
  writeFileSync(plan, readFileSync(plan, 'utf8').replace(values, `${values} Gate: \`<full gate>\`.`));
  assert.match(run(c.home, ['lint', c.dir]).out, /^placeholders fail  plan\.md:\d+ <full gate>$/m);
});

test('lint: a stand-alone plan over two repos finds the PAIR contract id in plan.md', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  for (const f of ['briefs', 'hydra-args.json', 'launch.json']) rmSync(join(c.dir, f), { recursive: true });
  writeFileSync(plan, readFileSync(plan, 'utf8').replace('\ntarget: hydra\n', '\ntarget: standalone\n'));
  const r = run(c.home, ['lint', c.dir]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^contract pass$/m);
  writeFileSync(plan, readFileSync(plan, 'utf8').replaceAll('Contract C1', 'the contract'));
  assert.match(run(c.home, ['lint', c.dir]).out, /^contract fail  plan\.md lacks "Contract C1"/m);
});

test('lint, seal and render: a ui other than none, S or full is an input error; a trailing # comment is dropped', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  const text = readFileSync(plan, 'utf8');
  writeFileSync(plan, text.replace('\ntarget: hydra\n', '\ntarget: hydra            # hydra | standalone\n').replace('\nui: full\n', '\nui: full                 # none | S | full\n'));
  const commented = run(c.home, ['lint', c.dir]);
  assert.equal(commented.code, 0, commented.out);
  assert.match(commented.out, /^ui-states pass$/m);
  writeFileSync(plan, text.replace('\nui: full\n', '\nui: Full\n'));
  for (const cmd of ['lint', 'seal', 'render']) {
    const r = run(c.home, [cmd, c.dir]);
    assert.equal(r.code, 2, `${cmd}: ${r.out}${r.err}`);
    assert.match(r.err, /^usage: plan\.md ui is Full/);
  }
});

test('lint, seal and render: a hydra-args.json workstream whose files or after is not an array is an input error', (t) => {
  const c = buildClean(t);
  const file = join(c.dir, 'hydra-args.json');
  const before = readFileSync(file, 'utf8');
  for (const [k, v] of [['files', 'src/profile/'], ['after', 'srv-field']]) {
    const args = JSON.parse(before);
    args.workstreams[1][k] = v;
    writeFileSync(file, JSON.stringify(args, null, 2) + '\n');
    for (const cmd of ['lint', 'seal', 'render']) {
      const r = run(c.home, [cmd, c.dir]);
      assert.equal(r.code, 2, `${k} ${cmd}: ${r.out}${r.err}`);
      assert.match(r.err, /^usage: hydra-args\.json: /);
    }
  }
});

test('lint, seal and render: a target other than hydra or standalone is an input error', (t) => {
  const c = buildClean(t);
  const plan = join(c.dir, 'plan.md');
  const text = readFileSync(plan, 'utf8');
  const launch = join(c.dir, 'launch.json');
  writeFileSync(launch, readFileSync(launch, 'utf8').replace('"sonnet"', '"bogus-model"'));
  const stale = readFileSync(launch, 'utf8');
  for (const fm of ['\ntarget: Hydra\n', '\n']) {
    writeFileSync(plan, text.replace('\ntarget: hydra\n', fm));
    for (const cmd of ['lint', 'seal', 'render']) {
      const r = run(c.home, [cmd, c.dir]);
      assert.equal(r.code, 2, `${cmd}: ${r.out}${r.err}`);
      assert.match(r.err, /target/);
    }
  }
  assert.ok(!existsSync(join(c.dir, 'seal.json')));
  assert.equal(readFileSync(launch, 'utf8'), stale);
  writeFileSync(plan, text.replace('\ntarget: hydra\n', '\ntarget: standalone\n'));
  const r = run(c.home, ['lint', c.dir]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^render not-run  not required: target standalone$/m);
});

test('lint: hydra-args.json or recon.json of the wrong shape is an input error', (t) => {
  const c = buildClean(t);
  for (const [f, body] of [['hydra-args.json', '{"workstreams": {"a": 1}}'], ['recon.json', '{"host": null, "repos": {"/repos/x": null}}']]) {
    const file = join(c.dir, f);
    const before = readFileSync(file, 'utf8');
    writeFileSync(file, body);
    const r = run(c.home, ['lint', c.dir]);
    assert.equal(r.code, 2, f + r.out + r.err);
    assert.match(r.err, new RegExp(`^usage: ${f.replace('.', '\\.')}: `));
    writeFileSync(file, before);
  }
});

test('lint: usage and input errors exit 2', (t) => {
  const c = buildClean(t);
  assert.equal(run(c.home, ['lint']).code, 2);
  assert.equal(run(c.home, ['lint', join(c.base, 'missing')]).code, 2);
  writeFileSync(join(c.dir, 'hydra-args.json'), '{ not json');
  assert.equal(run(c.home, ['lint', c.dir]).code, 2);
});

// Render

test('render round trip: golden renders to itself, and twice is byte-identical', (t) => {
  const { base, home } = sandbox(t);
  const dir = join(base, PLAN_ID);
  cpSync(GOLDEN, dir, { recursive: true });
  assert.equal(run(home, ['render', dir]).code, 0);
  const once = Object.fromEntries(filesUnder(dir).map((f) => [f, readFileSync(join(dir, f))]));
  for (const f of filesUnder(GOLDEN)) assert.ok(once[f].equals(readFileSync(join(GOLDEN, f))), `${f} differs from the committed golden`);
  assert.equal(run(home, ['render', dir]).code, 0);
  for (const f of filesUnder(dir)) assert.ok(readFileSync(join(dir, f)).equals(once[f]), `${f} changed on a second render`);
});

test('render: launch.json is hydra-args.json with each brief inlined; only the marked region of plan.md changes', (t) => {
  const { base, home } = sandbox(t);
  const dir = join(base, PLAN_ID);
  cpSync(GOLDEN, dir, { recursive: true });
  const plan = readFileSync(join(dir, 'plan.md'), 'utf8');
  const start = plan.indexOf(MARKER_START);
  const end = plan.indexOf(MARKER_END);
  writeFileSync(join(dir, 'plan.md'), plan.slice(0, start + MARKER_START.length) + '\nstale\n' + plan.slice(end));
  assert.equal(run(home, ['render', dir]).code, 0);
  assert.equal(readFileSync(join(dir, 'plan.md'), 'utf8'), plan);
  const args = JSON.parse(readFileSync(join(dir, 'hydra-args.json'), 'utf8'));
  const launch = JSON.parse(readFileSync(join(dir, 'launch.json'), 'utf8'));
  for (const w of args.workstreams) w.brief = readFileSync(join(dir, 'briefs', `${w.id}.md`), 'utf8');
  assert.deepEqual(launch, args);
});

test('render: a missing brief or plan dir exits 2 and writes nothing', (t) => {
  const { base, home } = sandbox(t);
  const dir = join(base, PLAN_ID);
  cpSync(GOLDEN, dir, { recursive: true });
  rmSync(join(dir, 'launch.json'));
  rmSync(join(dir, 'briefs', 'web-field.md'));
  assert.equal(run(home, ['render', dir]).code, 2);
  assert.ok(!existsSync(join(dir, 'launch.json')));
  assert.equal(run(home, ['render', join(base, 'missing')]).code, 2);
});

// Seal

test('contract: seal writes seal.json with the keys of the design, hashing every sealed file', (t) => {
  const c = buildClean(t);
  const stub = hydraStub(join(c.base, 'hydra', 'skills', 'run'), { version: '0.4.23' });
  const r = run(c.home, ['seal', c.dir, '--hydra', stub]);
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(calls(stub), [[join(c.dir, 'launch.json')], [c.dir, '--structural']]);
  const seal = JSON.parse(readFileSync(join(c.dir, 'seal.json'), 'utf8'));
  assert.deepEqual(Object.keys(seal), ['sealedAt', 'target', 'tier', 'files', 'structuralSha', 'repos', 'checks', 'hydraVersionRead']);
  assert.match(seal.sealedAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.equal(seal.target, 'hydra');
  assert.equal(seal.tier, 'full');
  assert.deepEqual(Object.keys(seal.files).sort(), [
    'briefs/srv-field.md', 'briefs/web-field.md', 'cases.md', 'decisions.md', 'hydra-args.json', 'launch.json', 'plan.md', 'ux.md',
  ]);
  for (const [f, h] of Object.entries(seal.files)) assert.equal(h, sha256(readFileSync(join(c.dir, f))), f);
  assert.equal(seal.structuralSha, 'f'.repeat(64));
  assert.deepEqual(seal.repos, {
    [c.repos.server.dir]: { base: 'main', baseSha: c.repos.server.sha },
    [c.repos.web.dir]: { base: 'main', baseSha: c.repos.web.sha },
  });
  assert.deepEqual(seal.checks, CHECK_IDS.map((id) => ({ id, result: 'pass' })));
  assert.equal(seal.hydraVersionRead, '0.4.23');
});

test('seal: a failing check-args refuses, prints its output and writes nothing', (t) => {
  const c = buildClean(t);
  const stub = hydraStub(join(c.base, 'hydra', 'skills', 'run'), { exit: 1 });
  const r = run(c.home, ['seal', c.dir, '--hydra', stub]);
  assert.equal(r.code, 1);
  assert.match(r.out, /files entry docs\/ is a hot path/);
  assert.ok(!existsSync(join(c.dir, 'seal.json')));
});

test('seal: a failing lint refuses and writes nothing', (t) => {
  const c = BUILDERS['recon-clean'](t);
  const stub = hydraStub(join(c.base, 'hydra', 'skills', 'run'));
  const r = run(c.home, ['seal', c.dir, '--hydra', stub]);
  assert.equal(r.code, 1);
  assert.match(r.out, /^recon-clean fail/m);
  assert.ok(!existsSync(join(c.dir, 'seal.json')));
  assert.ok(!existsSync(join(stub, 'calls.log')));
});

test('seal: a required check that did not run refuses before check-args', (t) => {
  const c = buildClean(t);
  rmSync(join(c.dir, 'recon.json'));
  const stub = hydraStub(join(c.base, 'hydra', 'skills', 'run'));
  const r = run(c.home, ['seal', c.dir, '--hydra', stub]);
  assert.equal(r.code, 1);
  assert.match(r.out, /^fresh not-run  no recon\.json$/m);
  assert.match(r.out, /^seal: refused, lint did not pass$/m);
  assert.ok(!existsSync(join(stub, 'calls.log')));
  assert.ok(!existsSync(join(c.dir, 'seal.json')));
});

test('seal: no hydra skill dir found refuses with "update hydra"', (t) => {
  const c = buildClean(t);
  const r = run(c.home, ['seal', c.dir]);
  assert.equal(r.code, 1);
  assert.match(r.out, /update hydra/);
  assert.ok(!existsSync(join(c.dir, 'seal.json')));
});

test('seal: the highest cached hydra version wins, compared per part, and one without check-args.mjs refuses', (t) => {
  const c = buildClean(t);
  const cache = join(c.home, '.claude', 'plugins', 'cache', 'market', 'hydra');
  hydraStub(join(cache, '0.4.9', 'skills', 'run'));
  mkdirSync(join(cache, '0.4.10', 'skills', 'run'), { recursive: true });
  const r = run(c.home, ['seal', c.dir]);
  assert.equal(r.code, 1);
  assert.match(r.out, /update hydra.*0\.4\.10/);
  assert.ok(!existsSync(join(c.dir, 'seal.json')));
  hydraStub(join(cache, '0.4.10', 'skills', 'run'), { version: '0.4.10' });
  const ok = run(c.home, ['seal', c.dir]);
  assert.equal(ok.code, 0, ok.out);
  assert.equal(JSON.parse(readFileSync(join(c.dir, 'seal.json'), 'utf8')).hydraVersionRead, '0.4.10');
});

test('seal: a hydra= line in the config names the skill dir; no plugin.json omits hydraVersionRead', (t) => {
  const c = buildClean(t);
  const stub = hydraStub(join(c.base, 'hydra-config', 'skills', 'run'));
  mkdirSync(join(c.home, '.config', 'blueprint'), { recursive: true });
  writeFileSync(join(c.home, '.config', 'blueprint', 'config'), `other=1\nhydra=${stub}\n`);
  const r = run(c.home, ['seal', c.dir]);
  assert.equal(r.code, 0, r.out);
  assert.equal(calls(stub).length, 2);
  assert.ok(!('hydraVersionRead' in JSON.parse(readFileSync(join(c.dir, 'seal.json'), 'utf8'))));
});

// List

test('list: after home --no-repo --set ~/plans, list shows a plan dir under it', (t) => {
  const { home } = sandbox(t);
  assert.equal(run(home, ['home', '--no-repo', '--set', '~/plans']).code, 0);
  const dir = join(home, 'plans', '2026-12-05-notes');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'recon.json'), JSON.stringify({ host: null, repos: {} }));
  mkdirSync(join(home, 'plans', 'not-a-plan'));
  const r = run(home, ['list']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, `draft  2026-12-05  -  ${dir}\n`);
});

test('list: computed status, the current repo first, newest first, a missing repo skipped', (t) => {
  const { base, home } = sandbox(t);
  const repo = join(base, 'repo');
  mkdirSync(repo);
  git(home, repo, 'init', '-q');
  git(home, repo, 'commit', '-q', '--allow-empty', '-m', 'init');
  const plans = join(base, 'plans');
  const mk = (name, host, extra = {}) => {
    const dir = join(plans, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'plan.md'), `# ${name}\n`);
    writeFileSync(join(dir, 'recon.json'), JSON.stringify({ host, repos: host ? { [host]: {} } : {} }));
    for (const [f, body] of Object.entries(extra)) writeFileSync(join(dir, f), body);
    return dir;
  };
  const seal = (name, hash) => JSON.stringify({ files: { 'plan.md': hash ?? sha256(`# ${name}\n`) } });
  const other = join(base, 'other');
  const a = mk('2026-12-01-sealed', repo, { 'seal.json': seal('2026-12-01-sealed') });
  const b = mk('2026-12-03-stale', repo, { 'seal.json': seal('x', '0'.repeat(64)) });
  const c = mk('2026-12-02-handed', repo, { handed: '2026-12-02 run-1\n' });
  const d = mk('2026-12-04-elsewhere', other);
  mkdirSync(join(home, '.config', 'blueprint'), { recursive: true });
  writeFileSync(
    join(home, '.config', 'blueprint', 'homes.json'),
    JSON.stringify({ [repo]: { home: plans, from: 'asked' }, [join(base, 'gone')]: { home: '.plans', from: 'asked' } }),
  );
  const r = run(home, ['list'], repo);
  assert.equal(r.code, 0, r.err);
  assert.equal(
    r.out,
    [`stale  2026-12-03  ${repo}  ${b}`, `handed  2026-12-02  ${repo}  ${c}`, `sealed  2026-12-01  ${repo}  ${a}`, `draft  2026-12-04  ${other}  ${d}`]
      .map((l) => l + '\n')
      .join(''),
  );
});

function listRepo(t) {
  const { base, home } = sandbox(t);
  const repo = join(base, 'repo');
  mkdirSync(repo);
  git(home, repo, 'init', '-q');
  git(home, repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  const plans = join(base, 'plans');
  mkdirSync(join(home, '.config', 'blueprint'), { recursive: true });
  writeFileSync(join(home, '.config', 'blueprint', 'homes.json'), JSON.stringify({ [repo]: { home: plans, from: 'asked' } }));
  const mk = (name, files) => {
    const dir = join(plans, name);
    mkdirSync(dir, { recursive: true });
    for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), JSON.stringify(body));
    return dir;
  };
  return { base, home, repo, mk };
}

test('list: a sealed plan is stale once the local origin/<base> moved from the sealed baseSha', (t) => {
  const { home, repo, mk } = listRepo(t);
  const first = git(home, repo, 'rev-parse', 'HEAD').trim();
  git(home, repo, 'commit', '-q', '--allow-empty', '-m', 'two');
  git(home, repo, 'update-ref', 'refs/remotes/origin/main', first);
  const dir = mk('2026-12-05-moved', { 'seal.json': { files: {}, repos: { [repo]: { base: 'main', baseSha: first } } } });
  assert.equal(run(home, ['list']).out, `sealed  2026-12-05  -  ${dir}\n`);
  git(home, repo, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(run(home, ['list']).out, `stale  2026-12-05  -  ${dir}\n`);
});

test('list: a seal.json of the wrong shape or naming a directory is stale, and list still prints every plan', (t) => {
  const { home, repo, mk } = listRepo(t);
  const a = mk('2026-12-01-null', { 'seal.json': null });
  const b = mk('2026-12-02-dir', { 'seal.json': { files: { briefs: 'x' } } });
  mkdirSync(join(b, 'briefs'));
  const c = mk('2026-12-03-repo', { 'seal.json': { files: {}, repos: { [repo]: null } } });
  const r = run(home, ['list']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, [`stale  2026-12-03  -  ${c}`, `stale  2026-12-02  -  ${b}`, `stale  2026-12-01  -  ${a}`].map((l) => l + '\n').join(''));
});

test('list: a plan that lists the current repo as a member, hosted elsewhere, comes first', (t) => {
  const { base, home, repo, mk } = listRepo(t);
  const other = join(base, 'other');
  const member = mk('2026-12-01-member', { 'recon.json': { host: other, repos: { [other]: {}, [repo]: {} } } });
  const newer = mk('2026-12-04-elsewhere', { 'recon.json': { host: other, repos: { [other]: {} } } });
  const r = run(home, ['list'], repo);
  assert.equal(r.out, `draft  2026-12-01  ${other}  ${member}\ndraft  2026-12-04  ${other}  ${newer}\n`);
});

test('list: a missing map lists nothing and exits 0; arguments are a usage error', (t) => {
  const { home } = sandbox(t);
  assert.deepEqual(run(home, ['list']), { code: 0, out: '', err: '' });
  assert.equal(run(home, ['list', 'x']).code, 2);
});

// Contract: the stable outputs of the public contract

const FILE_NAMES = ['plan.md', 'decisions.md', 'cases.md', 'ux.md', 'hydra-args.json', 'briefs/<id>.md', 'launch.json', 'recon.json', 'facts.md'];
const RECON_KEYS = ['host', 'repos'];
const RECON_REPO_KEYS = ['key', 'base', 'baseSha', 'gate', 'harness', 'surface', 'worktree'];
const FRONTMATTER_KEYS = ['tier', 'target', 'ui', 'mode', 'heuristic', 'ux_by', 'review', 'sizing'];
const MARKERS = ['<!-- blueprint:generated:start -->', '<!-- blueprint:generated:end -->'];
const DECISION_GRAMMARS = [['decision', 'D-'], ['contract', 'CONTRACT '], ['pair', 'PAIR '], ['mockup', 'MOCKUP ']];
const frontmatterKeys = (text) => /^---\n([\s\S]*?)\n---\n/.exec(text)[1].split('\n').map((l) => l.split(':')[0]);
const golden = (f) => readFileSync(join(GOLDEN, f), 'utf8');
const template = (f) => readFileSync(join(TEMPLATES, f), 'utf8');
// A template line with its slots filled the way a planner fills them.
const filled = (line) =>
  line.replaceAll('YYYY-MM-DD', '2026-12-05').replace('<absolute path>', '/plans/x.html').replace('<64 hex>', 'a'.repeat(64)).replace(/<[^<>]+>/g, 'x');

test('contract: golden holds every stable file name', () => {
  const ids = JSON.parse(golden('hydra-args.json')).workstreams.map((w) => w.id).sort();
  for (const f of FILE_NAMES) {
    if (f === 'briefs/<id>.md') assert.deepEqual(readdirSync(join(GOLDEN, 'briefs')).sort(), ids.map((id) => `${id}.md`));
    else assert.ok(existsSync(join(GOLDEN, f)), f);
  }
});

test('contract: recon.json keys', () => {
  const recon = JSON.parse(golden('recon.json'));
  for (const k of RECON_KEYS) assert.ok(k in recon, k);
  for (const r of Object.values(recon.repos)) for (const k of RECON_REPO_KEYS) assert.ok(k in r, k);
});

test('contract: plan.md frontmatter keys and marker comments, in golden and the shipped template', () => {
  assert.deepEqual([MARKER_START, MARKER_END], MARKERS);
  for (const text of [golden('plan.md'), template('plan.md')]) {
    assert.deepEqual(frontmatterKeys(text), FRONTMATTER_KEYS);
    for (const m of MARKERS) assert.equal(text.split('\n').filter((l) => l === m).length, 1, m);
  }
  for (const k of frontmatterKeys(template('quick.md'))) assert.ok(FRONTMATTER_KEYS.includes(k), k);
});

test('contract: D-, CONTRACT, PAIR, MOCKUP lines in golden and in the shipped template', () => {
  for (const [text, fill] of [[golden('decisions.md'), (l) => l], [template('decisions.md'), filled]]) {
    const lines = text.split('\n');
    for (const [name, prefix] of DECISION_GRAMMARS) {
      const own = lines.filter((l) => l.startsWith(prefix));
      assert.ok(own.length, `no ${prefix} line`);
      for (const l of own) assert.match(fill(l), GRAMMAR[name]);
    }
  }
});

test('contract: F- lines and ### Surface: blocks', () => {
  const facts = golden('facts.md').trim().split('\n');
  assert.ok(facts.length);
  for (const l of facts) assert.ok(l.startsWith('F-') && GRAMMAR.fact.test(l), l);
  for (const text of [golden('ux.md'), template('ux.md')]) {
    const lines = text.split('\n');
    const at = lines.findIndex((l) => l.startsWith('### Surface: '));
    assert.ok(at >= 0 && GRAMMAR.surface.test(lines[at]));
    assert.deepEqual(lines.slice(at + 1, at + 5).map((l) => l.split(':')[0]), ['- ideal', '- empty', '- loading', '- error']);
  }
});

test('golden launch.json: no null, files on every workstream, one spelling per repo', () => {
  const launch = JSON.parse(golden('launch.json'));
  const walk = (v) => v !== null && (typeof v !== 'object' || Object.values(v).every(walk));
  assert.ok(walk(launch), 'a null value');
  assert.ok(launch.workstreams.every((w) => Array.isArray(w.files) && w.files.length));
  for (const r of [...launch.workstreams, ...(launch.repos ?? [])]) assert.match(r.repo, /^\/repos\/(server|web)$/);
});
