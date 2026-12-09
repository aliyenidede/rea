'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { detectTools } = require('../src/detect.js');

const HOST = path.join(path.sep, 'host');

/** Runs detection against a fake filesystem: `present` is a list of absolute paths. */
function detect(present, env = { PATH: ['/bin', '/usr/local/bin'].join(path.delimiter) }, extra = {}) {
  const set = new Set(present.map((p) => path.normalize(p)));
  return detectTools(HOST, { env, exists: (p) => set.has(path.normalize(p)), ...extra });
}
const bin = (name) => path.join(path.sep, 'usr', 'local', 'bin', name);
const dir = (name) => path.join(HOST, name);

test('no signal at all -> both targets, empty signals', () => {
  assert.deepEqual(detect([]), { tools: ['claude', 'agents'], signals: [] });
});

test('claude on PATH or .claude/ -> claude only', () => {
  assert.deepEqual(detect([bin('claude')]), { tools: ['claude'], signals: ['claude on PATH'] });
  assert.deepEqual(detect([dir('.claude')]), { tools: ['claude'], signals: ['.claude/'] });
});

test('reads-both tools (opencode, omp) alone -> agents only; with claude -> claude only', () => {
  assert.deepEqual(detect([bin('opencode')]).tools, ['agents']);
  assert.deepEqual(detect([dir('.omp')]).tools, ['agents']);
  assert.deepEqual(detect([dir('.opencode')]).tools, ['agents']);
  assert.deepEqual(detect([bin('omp')]).tools, ['agents']);
  assert.deepEqual(detect([bin('claude'), bin('opencode'), dir('.omp')]).tools, ['claude']);
});

test('claude plus a codex signal or .agents/ adds agents', () => {
  assert.deepEqual(detect([bin('claude'), bin('codex')]).tools, ['claude', 'agents']);
  assert.deepEqual(detect([dir('.claude'), dir('.codex')]).tools, ['claude', 'agents']);
  assert.deepEqual(detect([dir('.claude'), dir('.agents')]).tools, ['claude', 'agents']);
});

test('codex or .agents/ without claude -> agents', () => {
  assert.deepEqual(detect([bin('codex')]), { tools: ['agents'], signals: ['codex on PATH'] });
  assert.deepEqual(detect([dir('.agents')]), { tools: ['agents'], signals: ['.agents/'] });
});

test('empty PATH entries never resolve against the cwd', () => {
  const seen = [];
  const res = detectTools(HOST, {
    env: { PATH: `${path.delimiter}${path.delimiter}` },
    exists: (p) => {
      seen.push(p);
      return p === 'claude';
    },
  });
  assert.deepEqual(res.signals, []);
  assert.ok(!seen.includes('claude'));
});

test('missing PATH is handled', () => {
  assert.deepEqual(detect([], {}), { tools: ['claude', 'agents'], signals: [] });
});

test('on Windows PATHEXT extensions are tried and ; delimits', () => {
  const present = new Set([path.join('C:\\bin', 'claude.CMD')]);
  const res = detectTools(HOST, {
    platform: 'win32',
    env: { PATH: 'C:\\x;C:\\bin', PATHEXT: '.EXE;.CMD' },
    exists: (p) => present.has(p),
  });
  assert.deepEqual(res, { tools: ['claude'], signals: ['claude on PATH'] });
});
