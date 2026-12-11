'use strict';

const test = require('node:test');
const { before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const manifest = require('../src/manifest.js');
const { place } = require('../src/place.js');

/**
 * Requires the REAL ../src/setup.js, retrying a bounded number of times on a
 * specific transient condition before giving up.
 *
 * test/cli.test.js's withTempSetup()/withoutSetup() helpers briefly mutate
 * the actual src/setup.js FILE ON DISK (deleting it, or overwriting it with
 * a fake stub) to exercise src/cli.js's lazy-load dispatch paths, then
 * restore it in a `finally` block. `node --test <files...>` runs each test
 * FILE as its own OS process (independently verified), but both this file
 * and cli.test.js resolve/read the exact same physical src/setup.js path —
 * so there is a narrow, purely timing-dependent window where this module's
 * top-level require() can observe cli.test.js's process mid-swap: either the
 * file is briefly absent (MODULE_NOT_FOUND) or briefly holds a fake stub
 * (which also exports a `run` function, but one that does nothing real).
 * The swap is always self-correcting — cli.test.js's `finally` blocks
 * guarantee the real file returns within milliseconds — so a short bounded
 * retry recovers deterministically instead of this file failing on a purely
 * transient race that has nothing to do with the code under test here.
 * Uses a real (non-busy) synchronous sleep between attempts.
 */
function requireRealSetupModule() {
  const maxAttempts = 25;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      // require.resolve() itself throws MODULE_NOT_FOUND while cli.test.js
      // has the file deleted — resolved and cache-cleared INSIDE the try so
      // that transient failure is caught by the same retry logic below,
      // rather than escaping uncaught before the loop even starts.
      const setupPath = require.resolve('../src/setup.js');
      delete require.cache[setupPath];
      const mod = require('../src/setup.js');
      // A fake stub from cli.test.js's withTempSetup() also exports a `run`
      // function, so "require() succeeded" alone is not proof this is the
      // real orchestrator — resolveTools is only ever exported by the real
      // src/setup.js, never by any of cli.test.js's fake stub bodies.
      if (mod && typeof mod.run === 'function' && typeof mod.resolveTools === 'function') {
        return mod;
      }
    } catch (e) {
      // Only retry a MODULE_NOT_FOUND for OUR OWN require of setup.js
      // (cli.test.js's withoutSetup() briefly deleting it) — never swallow
      // an unrelated error (e.g. a genuine missing dependency).
      const isOwnRequireMissing = e && e.code === 'MODULE_NOT_FOUND' && /setup\.js/.test(e.message);
      if (!isOwnRequireMissing || attempt === maxAttempts) {
        throw e;
      }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
  }
  throw new Error('requireRealSetupModule: could not load a well-formed ../src/setup.js after retries');
}

const realSetup = requireRealSetupModule();
// Tests never depend on the developer's real PATH: unless a test injects its
// own `detect`, detection reports signals for both targets.
const bothSignalsDetect = () => ({ tools: ['claude', 'agents'], signals: ['.claude/', '.agents/'] });
const run = (targetRoot, opts = {}) => realSetup.run(targetRoot, { detect: bothSignalsDetect, ...opts });

// The real readev-tools package root (this repo) — templates/ and core/ live here.
const REPO_ROOT = path.resolve(__dirname, '..');

/** Creates a unique tmp dir under the OS temp dir; returns its absolute path. */
function makeTmpRoot(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'rea-setup-test-'));
}

/** Writes `content` to `relPath` under `root`, creating parent dirs as needed. */
function writeFile(root, relPath, content) {
  const abs = path.join(root, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content ?? 'content\n', 'utf8');
  return abs;
}

/** Copies a single file, creating the destination's parent dir as needed. */
function copyFile(srcAbs, destAbs) {
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  fs.copyFileSync(srcAbs, destAbs);
}

/**
 * Captures console.log/console.error/console.warn calls made during `fn()`
 * and returns the concatenated output alongside `fn`'s return value.
 */
function captureConsole(fn) {
  const logs = [];
  const origLog = console.log;
  const origError = console.error;
  const origWarn = console.warn;
  console.log = (...args) => logs.push(args.join(' '));
  console.error = (...args) => logs.push(args.join(' '));
  console.warn = (...args) => logs.push(args.join(' '));
  try {
    const result = fn();
    return { result, out: logs.join('\n') };
  } finally {
    console.log = origLog;
    console.error = origError;
    console.warn = origWarn;
  }
}

/**
 * Builds a minimal fixture readev-tools source tree (mirroring the layout
 * place.js/shims.js/setup.js expect) under a fresh tmp dir:
 *   templates/skills/{a,b}/SKILL.md
 *   templates/skills/c/references/x.md
 *   core/{principles.md,craft-checklist.md,rea-schema.md}
 *   templates/.rea/{knowledge,decisions,sessions,plans}/README.md
 *   templates/AGENTS.md + templates/shims/{CLAUDE.md}
 *     (copied from the real repo so writeShims has well-formed marker
 *     templates to read).
 * Returns the fixture root's absolute path.
 */
function buildFixtureSourceRoot() {
  const fixtureRoot = makeTmpRoot('rea-setup-fixture-');

  writeFile(fixtureRoot, 'templates/skills/a/SKILL.md', '# skill a\n');
  writeFile(fixtureRoot, 'templates/skills/b/SKILL.md', '# skill b\n');
  writeFile(fixtureRoot, 'templates/skills/c/references/x.md', '# reference x\n');
  writeFile(fixtureRoot, 'core/principles.md', '# principles\n');
  writeFile(fixtureRoot, 'core/craft-checklist.md', '# craft checklist\n');
  writeFile(fixtureRoot, 'core/rea-schema.md', '# rea schema\n');
  for (const typeName of ['knowledge', 'decisions', 'sessions', 'plans']) {
    writeFile(fixtureRoot, `templates/.rea/${typeName}/README.md`, `# ${typeName}\n`);
  }
  copyFile(
    path.join(REPO_ROOT, 'templates', 'AGENTS.md'),
    path.join(fixtureRoot, 'templates', 'AGENTS.md')
  );
  copyFile(
    path.join(REPO_ROOT, 'templates', 'shims', 'CLAUDE.md'),
    path.join(fixtureRoot, 'templates', 'shims', 'CLAUDE.md')
  );

  return fixtureRoot;
}

// A single READ-ONLY fixture source tree, shared by every test below that
// never mutates it (Case 4 and Case 5) — built once instead of once per
// test to keep this file's total tmp-dir/file-copy load down, since this
// suite runs concurrently (as a separate process) alongside five other test
// files. Cases 2 and 3 still build their OWN fixture, since they mutate it
// (deleting templates/skills/b/SKILL.md).
let sharedReadonlyFixtureRoot;

before(() => {
  sharedReadonlyFixtureRoot = buildFixtureSourceRoot();
});

after(() => {
  fs.rmSync(sharedReadonlyFixtureRoot, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Case 1: first run on a host with pre-existing files and no manifest.
// ---------------------------------------------------------------------------

test('run(): first run with no manifest — places the set, creates the .rea scaffold, leaves unowned and user files alone, prints no legacy notice', () => {
  const targetRoot = makeTmpRoot();
  try {
    // An unowned command file from an older install: no manifest owns it, so
    // setup must leave it alone (there is no bridge deletion any more).
    const unownedCommand = writeFile(
      targetRoot,
      '.claude/commands/rea-commit.md',
      '# legacy rea-commit\n'
    );
    // A user CLAUDE.md preamble, written above any managed markers.
    const claudeMdPath = writeFile(
      targetRoot,
      'CLAUDE.md',
      '# My Project Notes\n\nThis is a user-written preamble line.\n'
    );
    // Legacy (pre-typed-memory) project memory.
    const legacyLog = writeFile(targetRoot, '.rea/log/old.md', '# old session log\n');

    // Sanity: no manifest yet.
    assert.equal(fs.existsSync(path.join(targetRoot, manifest.MANIFEST_REL_PATH)), false);

    const { result, out } = captureConsole(() => run(targetRoot, { sourceRoot: REPO_ROOT }));

    // A redesign command is placed.
    assert.ok(
      fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'rea-init', 'SKILL.md')),
      'expected the redesigned rea-init skill to be placed'
    );

    // The .rea/ typed scaffold exists.
    for (const typeName of ['knowledge', 'decisions', 'sessions', 'plans']) {
      assert.ok(
        fs.existsSync(path.join(targetRoot, '.rea', typeName, 'README.md')),
        `expected the .rea/${typeName}/README.md scaffold file to exist`
      );
    }

    // The unowned file is untouched.
    assert.ok(fs.existsSync(unownedCommand), 'an unowned rea-commit.md must not be pruned');

    // User CLAUDE.md preamble survives.
    const claudeMdAfter = fs.readFileSync(claudeMdPath, 'utf8');
    assert.ok(
      claudeMdAfter.includes('This is a user-written preamble line.'),
      'the user CLAUDE.md preamble must survive'
    );

    // Legacy memory survives (protected by prune's deny-list).
    assert.ok(fs.existsSync(legacyLog), '.rea/log/old.md must survive');

    // The manifest now exists and lists an owned set.
    const manifestPath = path.join(targetRoot, manifest.MANIFEST_REL_PATH);
    assert.ok(fs.existsSync(manifestPath), 'the manifest file must now exist');
    const owned = manifest.listOwned(manifest.load(targetRoot));
    assert.ok(owned.length > 0, 'the manifest must list a non-empty owned set');

    // No legacy/pip notice is printed.
    assert.doesNotMatch(out, /pip uninstall|legacy/i);

    // Return value sanity.
    assert.deepEqual(Object.keys(result).sort(), ['failed', 'placed', 'pruned', 'reason', 'refused', 'tools']);
    assert.ok(!('full' in result), 'the full concept was removed — run() must not return a `full` key');
    assert.ok(result.placed > 0);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Case 2: second-run-after-template-shrink — prune via the manifest diff.
// ---------------------------------------------------------------------------

test('run(): second run after a template file is dropped prunes it via the manifest diff, while a surviving file remains', () => {
  const fixtureRoot = buildFixtureSourceRoot();
  const targetRoot = makeTmpRoot();
  try {
    // Run 1: both a.md and b.md are placed.
    const run1 = run(targetRoot, { sourceRoot: fixtureRoot });
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'a', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'b', 'SKILL.md')));

    // Shrink the template set: b.md no longer exists in the source.
    fs.unlinkSync(path.join(fixtureRoot, 'templates', 'skills', 'b', 'SKILL.md'));

    // Run 2: b.md was owned last run, absent this run -> pruned via the diff.
    const run2 = run(targetRoot, { sourceRoot: fixtureRoot });
    assert.equal(
      fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'b', 'SKILL.md')),
      false,
      'b.md must be pruned after being dropped from the template set'
    );
    assert.ok(
      fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'a', 'SKILL.md')),
      'a.md must survive — it is still in the current template set'
    );
    assert.ok(
      run2.pruned.includes('.claude/skills/b/SKILL.md'),
      'the pruned list returned from run() must name .claude/skills/b/SKILL.md'
    );
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Case 3: a failed deletion must be re-recorded as owned, so the next run
// retries it instead of orphaning it forever.
// ---------------------------------------------------------------------------

test('run(): a file that fails to delete during prune is re-recorded as owned in the saved manifest, so the next run retries pruning it', () => {
  const fixtureRoot = buildFixtureSourceRoot();
  const targetRoot = makeTmpRoot();
  // node:fs is a singleton module instance shared by every `require('node:fs')`
  // call in this process, including the one inside src/prune.js — patching
  // `fs.unlinkSync` here is therefore visible to prune()'s own delete call, with
  // no need to touch/monkeypatch src/prune.js itself.
  const originalRmSync = fs.rmSync;
  const originalUnlinkSync = fs.unlinkSync;
  try {
    // Run 1: both a.md and b.md are placed.
    run(targetRoot, { sourceRoot: fixtureRoot });
    const bPath = path.join(targetRoot, '.claude', 'skills', 'b', 'SKILL.md');
    assert.ok(fs.existsSync(bPath));

    // Shrink the template set: b.md no longer exists in the source, so run 2
    // will try to prune it.
    fs.unlinkSync(path.join(fixtureRoot, 'templates', 'skills', 'b', 'SKILL.md'));

    // Simulate a locked/undeletable file (e.g. EBUSY/EPERM on Windows): make
    // unlinkSync throw only for b.md's resolved path, pass every other call
    // through untouched.
    const resolvedBPath = path.resolve(bPath);
    fs.unlinkSync = (target) => {
      if (path.resolve(target) === resolvedBPath) {
        throw new Error('simulated EBUSY: file is locked');
      }
      return originalUnlinkSync(target);
    };

    const { result: run2 } = captureConsole(() => run(targetRoot, { sourceRoot: fixtureRoot }));

    // The delete failed, so b.md is still on disk...
    assert.ok(fs.existsSync(bPath), 'b.md must still exist on disk — the simulated delete failed');
    // ...and run() reports it in `failed`, not `pruned`.
    assert.ok(
      run2.failed.includes('.claude/skills/b/SKILL.md'),
      'the failed list returned from run() must name .claude/skills/b/SKILL.md'
    );
    assert.equal(
      run2.pruned.includes('.claude/skills/b/SKILL.md'),
      false,
      'a failed delete must not also be reported as pruned'
    );

    // The saved manifest must still list b.md as owned (FIX 2): a failed
    // deletion dropping out of ownedFiles would mean the next run's
    // `previouslyOwned` never includes it again, so prune would never retry
    // it — silently orphaning an obsolete-but-undeletable file forever. This
    // is the exact condition the next run's diff needs to re-attempt the
    // delete (proven directly by prune.test.js's own diff-based prune
    // coverage — not re-proven here via a third run() call, to keep this
    // integration test's IO footprint down).
    const savedOwned = manifest.listOwned(manifest.load(targetRoot));
    assert.ok(
      savedOwned.includes('.claude/skills/b/SKILL.md'),
      'the saved manifest must still list .claude/skills/b/SKILL.md as owned after a failed delete, ' +
        'so the next run retries pruning it'
    );
  } finally {
    fs.unlinkSync = originalUnlinkSync;
    originalRmSync(targetRoot, { recursive: true, force: true });
    originalRmSync(fixtureRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Case 4: sourceRoot === targetRoot (the dogfood scenario) must not corrupt
// core/ via a self-copy.
// ---------------------------------------------------------------------------

test('place(): sourceRoot === targetRoot (running the installer against its own dev checkout) does not truncate or throw copying core/ onto itself', () => {
  // Uses the shared READ-ONLY fixture tree (never the real repo root —
  // place() would otherwise write .claude/skills and
  // .rea/ scaffold files straight into this actual repository's working
  // tree) as BOTH source and target, reproducing the ADR 0001 dogfood
  // scenario in miniature: LAYOUT's `core -> core` entry means srcDirAbs
  // === destDirAbs for the core/ files when sourceRoot === targetRoot. This
  // test only reads from the fixture beforehand and re-places into it
  // (idempotent, content-preserving), so it is safe to share with Case 5.
  const fixtureRoot = sharedReadonlyFixtureRoot;

  const beforeContent = {};
  for (const fileName of ['principles.md', 'craft-checklist.md', 'rea-schema.md']) {
    beforeContent[fileName] = fs.readFileSync(path.join(fixtureRoot, 'core', fileName), 'utf8');
  }

  const m = manifest.createEmptyManifest();
  assert.doesNotThrow(() => {
    place(fixtureRoot, fixtureRoot, m);
  });

  for (const fileName of ['principles.md', 'craft-checklist.md', 'rea-schema.md']) {
    const afterContent = fs.readFileSync(path.join(fixtureRoot, 'core', fileName), 'utf8');
    assert.equal(
      afterContent,
      beforeContent[fileName],
      `core/${fileName} must be unchanged (not truncated) after a self-copy`
    );
  }

  const owned = manifest.listOwned(m);
  assert.ok(
    owned.includes('core/principles.md'),
    'core/principles.md must still be recorded as owned even though the physical copy was skipped'
  );
});

// ---------------------------------------------------------------------------
// Case 5: crash safety — manifest is saved LAST; a crash mid-run leaves the
// old (or absent) manifest on disk, and a corrected retry converges.
// ---------------------------------------------------------------------------

test('run(): a mid-run crash (ambiguous CLAUDE.md markers) throws, leaves no manifest on disk, and a corrected retry converges to the expected placed state', () => {
  // Uses the shared READ-ONLY fixture as sourceRoot — this test only ever
  // writes into its own separate targetRoot, never into the fixture.
  const fixtureRoot = sharedReadonlyFixtureRoot;
  const targetRoot = makeTmpRoot();
  try {
    // An ambiguous marker state (an orphan start marker, no matching end) —
    // real and portable: writeShims() (called after place() inside run())
    // throws on this via applyMarkerBlock's "refuse to guess" guard.
    const claudeMdPath = writeFile(
      targetRoot,
      'CLAUDE.md',
      '# My Project Notes\n\n<!-- readev-tools:start -->\nstray content, no end marker\n'
    );

    const manifestPath = path.join(targetRoot, manifest.MANIFEST_REL_PATH);
    assert.equal(fs.existsSync(manifestPath), false, 'sanity: no manifest before the crashing run');

    // (a) run() throws (not swallowed).
    assert.throws(
      () => run(targetRoot, { sourceRoot: fixtureRoot }),
      /[Aa]mbiguous/
    );

    // (b) the manifest is still absent — manifest.save() is the LAST step,
    // so a crash in writeShims() (which runs before prune/save) must never
    // leave a manifest behind.
    assert.equal(
      fs.existsSync(manifestPath),
      false,
      'no manifest must be written when run() crashes before reaching manifest.save()'
    );

    // Fix the ambiguous marker state so a retry can succeed.
    fs.writeFileSync(claudeMdPath, '# My Project Notes\n\nfixed, no stray markers.\n', 'utf8');

    // (c) a corrected retry converges: no throw, manifest now exists, and
    // the expected placed files are present.
    const retryResult = run(targetRoot, { sourceRoot: fixtureRoot });
    assert.ok(fs.existsSync(manifestPath), 'the manifest must now exist after a successful retry');
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'a', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'b', 'SKILL.md')));
    assert.ok(retryResult.placed > 0);
  } finally {
    // fixtureRoot is the shared read-only fixture (cleaned up once, by the
    // module-level after() hook) — only targetRoot belongs to this test.
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// A retired tool-settings shim: setup creates no such dir, and an upgrade over
// an old manifest that still lists it never deletes or rewrites the user file.
// ---------------------------------------------------------------------------

const LEGACY_SETTINGS_REL = '.gemini/settings.json';

test('run(): creates no legacy tool-settings dir on a clean host', () => {
  const targetRoot = makeTmpRoot();
  try {
    run(targetRoot, { sourceRoot: REPO_ROOT });
    assert.equal(fs.existsSync(path.join(targetRoot, path.dirname(LEGACY_SETTINGS_REL))), false);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): over an old manifest with a stale shimRegion for the retired settings file, the user file stays byte-identical and the region is dropped', () => {
  const targetRoot = makeTmpRoot();
  try {
    const userContent = '{"userKey": {"nested": true}, "context": {"fileName": ["AGENTS.md", "OTHER.md"]}}\n';
    const settingsPath = writeFile(targetRoot, LEGACY_SETTINGS_REL, userContent);

    // Old (pre-0.2.0) manifest: the settings file was tracked as a shimRegion
    // (never as an owned file).
    const old = manifest.createEmptyManifest();
    manifest.recordShimRegion(old, LEGACY_SETTINGS_REL, 'context.fileName');
    manifest.save(targetRoot, old);

    // Loading the stale manifest must not throw.
    assert.equal(manifest.load(targetRoot).shimRegions.length, 1);

    run(targetRoot, { sourceRoot: REPO_ROOT });

    assert.equal(fs.readFileSync(settingsPath, 'utf8'), userContent);
    const after = manifest.load(targetRoot);
    assert.ok(!after.shimRegions.some((r) => r.file === LEGACY_SETTINGS_REL), 'stale region must be dropped');
    assert.ok(!manifest.listOwned(after).includes(LEGACY_SETTINGS_REL));
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// --tools targets with a saved choice (plan 0014 U6)
// ---------------------------------------------------------------------------

/** Asserts `err` tells the user every valid way to pass `--tools`. */
function assertAsksForTools(err) {
  assert.match(err.message, /--tools=claude(?!,)/);
  assert.match(err.message, /--tools=agents/);
  assert.match(err.message, /--tools=claude,agents/);
}

test('run(): no flag and no saved choice installs every detected target and saves tools in the manifest', () => {
  const targetRoot = makeTmpRoot();
  try {
    run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot });
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude/skills/a/SKILL.md')));
    assert.ok(fs.existsSync(path.join(targetRoot, '.agents/skills/c/references/x.md')));
    assert.deepEqual(manifest.load(targetRoot).tools, ['claude', 'agents']);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): no flag, no saved choice and no detected signal throws asking for --tools and writes nothing', () => {
  const targetRoot = makeTmpRoot();
  try {
    assert.throws(
      () =>
        run(targetRoot, {
          sourceRoot: sharedReadonlyFixtureRoot,
          detect: () => ({ tools: [], signals: [] }),
        }),
      (err) => {
        assertAsksForTools(err);
        assert.doesNotMatch(err.message, /already have been written/);
        return true;
      }
    );
    assert.deepEqual(fs.readdirSync(targetRoot), [], 'the host must stay empty');
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): tools=["agents"] places only .agents/skills; a later run without tools reuses the saved choice', () => {
  const targetRoot = makeTmpRoot();
  try {
    run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['agents'] });
    assert.ok(fs.existsSync(path.join(targetRoot, '.agents/skills/a/SKILL.md')));
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude')), false);
    run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot });
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude')), false, 'saved choice reused');
    assert.deepEqual(manifest.load(targetRoot).tools, ['agents']);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): changing both -> claude prunes the deselected .agents/skills owned files', () => {
  const targetRoot = makeTmpRoot();
  try {
    run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['claude', 'agents'] });
    const res = run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['claude'] });
    assert.ok(res.pruned.includes('.agents/skills/a/SKILL.md'));
    assert.equal(fs.existsSync(path.join(targetRoot, '.agents/skills/a/SKILL.md')), false);
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude/skills/a/SKILL.md')));
    assert.deepEqual(manifest.load(targetRoot).tools, ['claude']);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): an invalid tools value (flag or saved) throws naming valid values and places nothing', () => {
  const { resolveTools } = require('../src/setup.js');
  assert.throws(() => resolveTools({ flag: ['constructor'] }), /claude, agents/);
  assert.throws(() => resolveTools({ saved: ['cursor'] }), /claude, agents/);
  const targetRoot = makeTmpRoot();
  try {
    assert.throws(() => run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['cursor'] }), /claude, agents/);
    assert.deepEqual(fs.readdirSync(targetRoot), []);
    fs.mkdirSync(path.join(targetRoot, '.rea'));
    fs.writeFileSync(path.join(targetRoot, manifest.MANIFEST_REL_PATH), '{"tools":["constructor"]}');
    assert.throws(() => run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot }), /claude, agents/);
    assert.equal(fs.existsSync(path.join(targetRoot, 'core')), false);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): --tools repairs an invalid saved tools choice, warning once, and saves the flag value', () => {
  const targetRoot = makeTmpRoot();
  try {
    fs.mkdirSync(path.join(targetRoot, '.rea'));
    fs.writeFileSync(path.join(targetRoot, manifest.MANIFEST_REL_PATH), '{"tools":["bogus"]}');
    const { result, out } = captureConsole(() =>
      run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['claude'] })
    );
    assert.deepEqual(result.tools, ['claude']);
    assert.match(out, /saved tools choice was invalid and has been replaced/);
    assert.deepEqual(manifest.load(targetRoot).tools, ['claude']);
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude/skills/a/SKILL.md')));
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): an invalid saved tools choice without --tools throws a clean error naming valid values and --tools, placing nothing', () => {
  const targetRoot = makeTmpRoot();
  try {
    fs.mkdirSync(path.join(targetRoot, '.rea'));
    fs.writeFileSync(path.join(targetRoot, manifest.MANIFEST_REL_PATH), '{"tools":["bogus"]}');
    assert.throws(
      () => run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot }),
      (err) =>
        /saved tools choice.*invalid[\s\S]*claude, agents[\s\S]*--tools/.test(err.message) &&
        !/already have been written/.test(err.message)
    );
    assert.equal(fs.existsSync(path.join(targetRoot, 'core')), false);
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude')), false);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): a failure after files were written says so and leaves the previous manifest in place', () => {
  const targetRoot = makeTmpRoot();
  const originalSave = manifest.save;
  try {
    run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['claude'] });
    const manifestPath = path.join(targetRoot, manifest.MANIFEST_REL_PATH);
    const before = fs.readFileSync(manifestPath, 'utf8');

    manifest.save = () => {
      throw new Error('simulated ENOSPC');
    };
    assert.throws(
      () => run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['agents'] }),
      (err) =>
        /simulated ENOSPC/.test(err.message) &&
        /may already have been written/.test(err.message) &&
        /re-run setup/.test(err.message)
    );
    assert.equal(fs.readFileSync(manifestPath, 'utf8'), before, 'the previous manifest must be untouched');
  } finally {
    manifest.save = originalSave;
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('resolveTools(): flag beats saved, and reports the reason', () => {
  const { resolveTools } = require('../src/setup.js');
  assert.deepEqual(resolveTools({ flag: ['agents'], saved: ['claude'] }), { tools: ['agents'], reason: 'flag' });
  assert.deepEqual(resolveTools({ saved: ['claude'] }), { tools: ['claude'], reason: 'saved' });
});

test('resolveTools(): with no flag, no saved choice and no signal it throws asking for --tools', () => {
  const { resolveTools } = require('../src/setup.js');
  for (const sources of [undefined, {}, { detected: { tools: [], signals: [] } }]) {
    assert.throws(
      () => resolveTools(sources),
      (err) => {
        assertAsksForTools(err);
        return true;
      }
    );
  }
});

test('resolveTools(): detected signals are used only without a flag or saved choice and name their reason', () => {
  const { resolveTools } = require('../src/setup.js');
  const detected = { tools: ['agents'], signals: ['codex on PATH', '.agents/'] };
  assert.deepEqual(resolveTools({ detected }), { tools: ['agents'], reason: 'detected: codex on PATH, .agents/' });
  assert.deepEqual(resolveTools({ saved: ['claude'], detected }), { tools: ['claude'], reason: 'saved' });
  assert.deepEqual(resolveTools({ flag: ['claude'], detected }), { tools: ['claude'], reason: 'flag' });
});

test('run(): with no flag and no saved choice it uses injected detection and reports tools + reason; a saved choice skips detection', () => {
  const targetRoot = makeTmpRoot();
  try {
    let calls = 0;
    const detect = () => {
      calls += 1;
      return { tools: ['agents'], signals: ['.codex/'] };
    };
    const res = run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, detect });
    assert.deepEqual(res.tools, ['agents']);
    assert.equal(res.reason, 'detected: .codex/');
    assert.ok(!fs.existsSync(path.join(targetRoot, '.claude/skills/a/SKILL.md')));
    assert.ok(fs.existsSync(path.join(targetRoot, '.agents/skills/c/references/x.md')));
    const again = run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, detect });
    assert.equal(again.reason, 'saved');
    assert.equal(calls, 1);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): a manifest with non-string ownedFiles entries does not half-apply the install', () => {
  const targetRoot = makeTmpRoot();
  try {
    fs.mkdirSync(path.join(targetRoot, '.rea'));
    fs.writeFileSync(path.join(targetRoot, manifest.MANIFEST_REL_PATH), '{"ownedFiles":[null,1]}');
    run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot });
    assert.ok(fs.existsSync(path.join(targetRoot, '.claude/skills/a/SKILL.md')));
    assert.ok(manifest.load(targetRoot).ownedFiles.every((f) => typeof f === 'string'));
    fs.writeFileSync(path.join(targetRoot, manifest.MANIFEST_REL_PATH), 'null');
    assert.throws(() => run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot }), /not a JSON object/);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('run(): returns tools, reason and refused, and prints no targets line itself (the CLI report does)', () => {
  const targetRoot = makeTmpRoot();
  try {
    fs.mkdirSync(path.join(targetRoot, '.rea'));
    fs.writeFileSync(
      path.join(targetRoot, manifest.MANIFEST_REL_PATH),
      JSON.stringify({ ownedFiles: ['.env'] })
    );
    fs.writeFileSync(path.join(targetRoot, '.env'), 'SECRET=1');
    const { result, out } = captureConsole(() =>
      run(targetRoot, { sourceRoot: sharedReadonlyFixtureRoot, tools: ['claude'] })
    );
    assert.deepEqual(result.tools, ['claude']);
    assert.equal(result.reason, 'flag');
    assert.deepEqual(result.refused, ['.env']);
    assert.equal(fs.existsSync(path.join(targetRoot, '.env')), true);
    assert.doesNotMatch(out, /targets /);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});
