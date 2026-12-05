import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const buf = readFileSync(resolve(root, 'skills', 'plan', 'SKILL.md'));
const text = buf.toString('utf8');

const MAX_LINES = 250;
const MAX_BYTES = 12 * 1024;
const CUT_OFF = 6000;
const RULES = '## Hard rules';
const NEXT = '## Path by tier';

test('SKILL.md is at most 250 lines', () => {
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
  assert.ok(lines.length <= MAX_LINES, `SKILL.md has ${lines.length} lines`);
});

test('SKILL.md is at most 12 KB', () => {
  assert.ok(buf.length <= MAX_BYTES, `SKILL.md has ${buf.length} bytes`);
});

test('the heading after the hard rules starts within the first 6,000 bytes', () => {
  const at = buf.indexOf(`\n${NEXT}\n`);
  assert.ok(at >= 0, `no "${NEXT}" heading`);
  assert.ok(at + 1 < CUT_OFF, `"${NEXT}" starts at byte ${at + 1}`);
});

test('hard rules 1 to 8 stand under the hard-rules heading, before the cut-off heading', () => {
  const start = text.indexOf(`\n${RULES}\n`);
  const end = text.indexOf(`\n${NEXT}\n`);
  assert.ok(start >= 0, `no "${RULES}" heading`);
  assert.ok(end > start, `"${NEXT}" must follow "${RULES}"`);
  const section = text.slice(start + RULES.length + 2, end).split('\n');
  assert.ok(!section.some((l) => l.startsWith('## ')), 'no other heading between them');
  const numbers = section.map((l) => l.match(/^(\d+)\. \S/)?.[1]).filter(Boolean).map(Number);
  assert.deepEqual(numbers, [1, 2, 3, 4, 5, 6, 7, 8]);
});
