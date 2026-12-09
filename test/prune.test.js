'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  prune,
  isProtected,
  isInsideRoot,
  toCanonicalRel,
  DENY_PREFIXES,
  DENY_FILES,
} = require('../src/prune.js');
const { handleLinkCreationFailure, createDirLinkOrSkip } = require('./helpers/symlink-fixtures');

/** Creates a unique tmp dir under the OS temp dir; returns its absolute path. */
function makeTmpRoot(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'rea-prune-test-'));
}

/** Writes `content` to `relPath` under `root`, creating parent dirs as needed. */
function writeFile(root, relPath, content) {
  const abs = path.join(root, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content ?? 'content', 'utf8');
  return abs;
}

// --- (a) an owned-but-removed file is pruned -------------------------------

test('(a) an owned-but-removed file is deleted and reported', () => {
  const targetRoot = makeTmpRoot();
  try {
    const abs = writeFile(targetRoot, '.claude/commands/old-command.md');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['.claude/commands/old-command.md'],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(abs), false, 'the owned-but-removed file must be deleted');
    assert.deepEqual(deleted, ['.claude/commands/old-command.md']);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('(a) a file still present in currentOwned is NOT deleted', () => {
  const targetRoot = makeTmpRoot();
  try {
    const abs = writeFile(targetRoot, '.claude/commands/still-here.md');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['.claude/commands/still-here.md'],
      currentOwned: ['.claude/commands/still-here.md'],
    });

    assert.equal(fs.existsSync(abs), true, 'a file still owned by the current template set must survive');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- (b) an unowned user file survives --------------------------------------

test('(b) an unowned user file survives (never a candidate)', () => {
  const targetRoot = makeTmpRoot();
  try {
    const userFile = writeFile(targetRoot, 'notes.md', 'my own notes');
    const ownedRemoved = writeFile(targetRoot, '.claude/commands/old-command.md');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['.claude/commands/old-command.md'],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(userFile), true, 'a user file never in previouslyOwned must survive');
    assert.equal(fs.existsSync(ownedRemoved), false, 'the actual owned-and-removed file must still be deleted');
    assert.deepEqual(deleted, ['.claude/commands/old-command.md']);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- (c) new-schema typed memory paths are never deleted --------------------

test('(c) new-schema typed memory paths survive even if wrongly passed in as owned-but-removed', () => {
  const targetRoot = makeTmpRoot();
  try {
    const knowledge = writeFile(targetRoot, '.rea/knowledge/x.md');
    const decision = writeFile(targetRoot, '.rea/decisions/0001-x.md');
    const session = writeFile(targetRoot, '.rea/sessions/y.md');
    const planDir = path.join(targetRoot, '.rea/plans/0001-x');
    fs.mkdirSync(planDir, { recursive: true });
    const planFile = writeFile(targetRoot, '.rea/plans/0001-x/plan.md');

    const previouslyOwned = [
      '.rea/knowledge/x.md',
      '.rea/decisions/0001-x.md',
      '.rea/sessions/y.md',
      '.rea/plans/0001-x/',
    ];

    const { deleted } = prune({
      targetRoot,
      previouslyOwned,
      currentOwned: [], // wrongly "removed" from the current template set
    });

    assert.equal(fs.existsSync(knowledge), true, '.rea/knowledge/ must never be pruned');
    assert.equal(fs.existsSync(decision), true, '.rea/decisions/ must never be pruned');
    assert.equal(fs.existsSync(session), true, '.rea/sessions/ must never be pruned');
    assert.equal(fs.existsSync(planDir), true, '.rea/plans/<slug>/ directory must never be pruned');
    assert.equal(fs.existsSync(planFile), true, 'a file inside .rea/plans/<slug>/ must never be pruned');
    assert.deepEqual(deleted, [], 'nothing should have been deleted');
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- (c2) legacy .rea/log/ + .rea/lessons.md survive (legacy user data) -----

test('(c2) legacy .rea/log/x.md and .rea/lessons.md survive even if wrongly passed in', () => {
  const targetRoot = makeTmpRoot();
  try {
    const logFile = writeFile(targetRoot, '.rea/log/2026-07-01.md');
    const lessons = writeFile(targetRoot, '.rea/lessons.md');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['.rea/log/2026-07-01.md', '.rea/lessons.md'],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(logFile), true, 'legacy .rea/log/ must never be pruned');
    assert.equal(fs.existsSync(lessons), true, 'legacy .rea/lessons.md must never be pruned');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('(c2b) CLAUDE.md and .claude/settings.json survive even if wrongly passed in', () => {
  const targetRoot = makeTmpRoot();
  try {
    const claudeMd = writeFile(targetRoot, 'CLAUDE.md', 'user project instructions');
    const settings = writeFile(targetRoot, '.claude/settings.json', '{}');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['CLAUDE.md', '.claude/settings.json'],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(claudeMd), true, 'CLAUDE.md must never be pruned');
    assert.equal(fs.existsSync(settings), true, '.claude/settings.json must never be pruned');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- (e) an escaping or absolute path is refused (containment) -------------

test('(e) a ../escape relative path is refused; the real external file survives', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-inner-');
  const outsideRoot = makeTmpRoot('rea-prune-test-outside-');
  try {
    const externalFile = writeFile(outsideRoot, 'secret.md', 'do not delete me');
    const escapeRelPath = path
      .relative(targetRoot, externalFile)
      .replace(/\\/g, '/');
    // Sanity: this really is an escaping (parent-traversing) relative path.
    assert.ok(escapeRelPath.startsWith('..'), `expected an escaping path, got: ${escapeRelPath}`);

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: [escapeRelPath],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(externalFile), true, 'an escaping path must never be unlinked');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
    fs.rmSync(outsideRoot, { recursive: true, force: true });
  }
});

test('(e2) an absolute path outside targetRoot is refused; the real external file survives', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-inner-');
  const outsideRoot = makeTmpRoot('rea-prune-test-outside-');
  try {
    const externalFile = writeFile(outsideRoot, 'secret2.md', 'do not delete me either');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: [externalFile], // absolute path, outside targetRoot
      currentOwned: [],
    });

    assert.equal(fs.existsSync(externalFile), true, 'an absolute escaping path must never be unlinked');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
    fs.rmSync(outsideRoot, { recursive: true, force: true });
  }
});

// --- isProtected() unit tests -----------------------------------------------

test('isProtected() blocks every deny-list prefix and exact file', () => {
  assert.equal(isProtected('.rea/knowledge/x.md'), true);
  assert.equal(isProtected('.rea/decisions/0001-x.md'), true);
  assert.equal(isProtected('.rea/sessions/y.md'), true);
  assert.equal(isProtected('.rea/plans/0001-x/'), true);
  assert.equal(isProtected('.rea/plans/0001-x/plan.md'), true);
  assert.equal(isProtected('.rea/plans'), true, 'the bare typed-memory dir itself must be protected');
  assert.equal(isProtected('.rea/log/2026-07-01.md'), true);
  assert.equal(isProtected('.rea/lessons.md'), true);
  assert.equal(isProtected('CLAUDE.md'), true);
  assert.equal(isProtected('.claude/settings.json'), true);
});

test('isProtected() does not block a normal owned template file', () => {
  assert.equal(isProtected('.claude/commands/rea-plan.md'), false);
  assert.equal(isProtected('core/principles.md'), false);
  assert.equal(isProtected('AGENTS.md'), false);
});

test('isProtected() does not false-positive on a similarly-prefixed but distinct path', () => {
  // '.rea/plans-backup.md' must NOT match the '.rea/plans/' prefix.
  assert.equal(isProtected('.rea/plans-backup.md'), false);
  assert.equal(isProtected('.rea/lessons-archive.md'), false);
});

test('DENY_PREFIXES and DENY_FILES are exported as module constants', () => {
  assert.ok(Array.isArray(DENY_PREFIXES));
  assert.ok(Array.isArray(DENY_FILES));
  assert.ok(DENY_PREFIXES.includes('.rea/knowledge/'));
  assert.ok(DENY_FILES.includes('CLAUDE.md'));
});

// --- isInsideRoot() unit tests ----------------------------------------------

test('isInsideRoot() accepts a normal relative path inside the root', () => {
  const targetRoot = makeTmpRoot();
  try {
    assert.equal(isInsideRoot(targetRoot, '.claude/commands/rea-plan.md'), true);
    assert.equal(isInsideRoot(targetRoot, 'core/principles.md'), true);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('isInsideRoot() refuses a ../ escaping path and an absolute path outside root', () => {
  const targetRoot = makeTmpRoot();
  try {
    assert.equal(isInsideRoot(targetRoot, '../escape/secret.md'), false);
    assert.equal(isInsideRoot(targetRoot, '../../etc/passwd'), false);

    const elsewhere = makeTmpRoot('rea-prune-test-elsewhere-');
    try {
      assert.equal(isInsideRoot(targetRoot, path.join(elsewhere, 'x.md')), false);
    } finally {
      fs.rmSync(elsewhere, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('isInsideRoot() refuses a root-equal candidate (targetRoot itself)', () => {
  const targetRoot = makeTmpRoot();
  try {
    assert.equal(isInsideRoot(targetRoot, ''), false, 'an empty relPath must not count as inside root');
    assert.equal(isInsideRoot(targetRoot, '.'), false, 'a "." relPath must not count as inside root');
    assert.equal(isInsideRoot(targetRoot, './'), false, 'a "./" relPath must not count as inside root');
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- toCanonicalRel() unit tests ---------------------------------------------

test('toCanonicalRel() collapses ".." segments and normalizes to forward-slash', () => {
  const targetRoot = makeTmpRoot();
  try {
    assert.equal(toCanonicalRel(targetRoot, 'x/../CLAUDE.md'), 'CLAUDE.md');
    assert.equal(toCanonicalRel(targetRoot, '.claude/commands/rea-plan.md'), '.claude/commands/rea-plan.md');
    assert.equal(toCanonicalRel(targetRoot, ''), '');
    assert.equal(toCanonicalRel(targetRoot, '.'), '');
    assert.equal(toCanonicalRel(targetRoot, './'), '');
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- FIX 1 (CRITICAL): a root-equal candidate must never reach rmSync ------
// Regression for: isInsideRoot's `=== resolvedRoot` allowance let a
// candidate of '', '.', or './' resolve to targetRoot itself, pass both
// guards, and fs.rmSync(targetRoot, {recursive:true,force:true}) would have
// deleted the entire project.

test('FIX1: a root-equal candidate ("", ".", "./") is refused; targetRoot and a file inside it survive', () => {
  for (const rootEqualCandidate of ['', '.', './']) {
    const targetRoot = makeTmpRoot();
    try {
      const innerFile = writeFile(targetRoot, 'keep-me.md', 'must survive');

      const { deleted } = prune({
        targetRoot,
        previouslyOwned: [rootEqualCandidate],
        currentOwned: [],
      });

      assert.equal(fs.existsSync(targetRoot), true, `targetRoot must survive for candidate ${JSON.stringify(rootEqualCandidate)}`);
      assert.equal(
        fs.existsSync(innerFile),
        true,
        `a file inside targetRoot must survive for candidate ${JSON.stringify(rootEqualCandidate)}`
      );
      assert.deepEqual(deleted, [], `nothing should have been deleted for candidate ${JSON.stringify(rootEqualCandidate)}`);
    } finally {
      fs.rmSync(targetRoot, { recursive: true, force: true });
    }
  }
});

// --- FIX 2 (CRITICAL): the deny-list must be checked against the SAME -----
// canonical form that gets deleted, not the raw candidate string.
// Regression for: isProtected() matched the raw candidate, but the delete
// target was path.resolve(targetRoot, relPath) (which collapses '..' and
// honors absolute paths) — so a non-canonical spelling of a protected file
// bypassed the deny-list while isInsideRoot said "inside".

test('FIX2: a "../"-laden candidate that canonicalizes to a protected file does not delete the real file', () => {
  const targetRoot = makeTmpRoot();
  try {
    const claudeMd = writeFile(targetRoot, 'CLAUDE.md', 'user project instructions');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['x/../CLAUDE.md'],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(claudeMd), true, 'the real CLAUDE.md must survive a "../"-laden alias candidate');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('FIX2: an absolute-path candidate that resolves inside a denied prefix does not delete the real file', () => {
  const targetRoot = makeTmpRoot();
  try {
    const knowledgeFile = writeFile(targetRoot, '.rea/knowledge/n.md', 'real knowledge content');
    const absoluteCandidate = path.join(targetRoot, '.rea/knowledge/n.md');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: [absoluteCandidate],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(knowledgeFile), true, 'the real .rea/knowledge/ file must survive an absolute-path candidate');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- FIX 3 (HIGH): the deny-list comparison is case-folded ------------------
// Regression for: on a case-insensitive filesystem (Windows, default macOS),
// 'claude.md' resolves to the same file as 'CLAUDE.md', but the deny-list
// string compare was case-sensitive, so it wasn't protected.

test('FIX3: a lowercase-spelled candidate ("claude.md") does not delete the real CLAUDE.md', () => {
  const targetRoot = makeTmpRoot();
  try {
    const claudeMd = writeFile(targetRoot, 'CLAUDE.md', 'user project instructions');

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['claude.md'],
      currentOwned: [],
    });

    // Assert against the REAL (uppercase) file, so this holds regardless of
    // whether the host filesystem is case-sensitive or case-insensitive.
    assert.equal(fs.existsSync(claudeMd), true, 'the real CLAUDE.md must never be deleted, regardless of candidate case');
    assert.deepEqual(deleted, []);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('isProtected() case-folds the comparison', () => {
  assert.equal(isProtected('claude.md'), true);
  assert.equal(isProtected('CLAUDE.MD'), true);
  assert.equal(isProtected('.REA/KNOWLEDGE/x.md'), true);
});

// --- FIX 4 (IMPORTANT): a delete failure is caught, not thrown -------------
// Regression for: fs.rmSync in the loop had no try/catch; a locked/
// permission-denied file (EBUSY/EPERM) would throw and abort the whole
// prune, contradicting the module's "skip, not throw" invariant.

test('FIX4: a delete failure on one candidate does not abort a subsequent good candidate; failures land in `failed`', () => {
  const targetRoot = makeTmpRoot();
  const fsModule = require('node:fs');
  const originalUnlinkSync = fsModule.unlinkSync;
  try {
    const goodAbs = writeFile(targetRoot, '.claude/skills/x/good-file.md');
    const badAbs = writeFile(targetRoot, '.claude/skills/x/bad-file.md');
    const badAbsResolved = path.resolve(badAbs);

    fsModule.unlinkSync = (targetPath) => {
      if (path.resolve(targetPath) === badAbsResolved) {
        const err = new Error('EBUSY: resource busy or locked');
        err.code = 'EBUSY';
        throw err;
      }
      return originalUnlinkSync(targetPath);
    };

    const result = prune({
      targetRoot,
      previouslyOwned: ['.claude/skills/x/bad-file.md', '.claude/skills/x/good-file.md'],
      currentOwned: [],
    });

    assert.equal(fs.existsSync(goodAbs), false, 'the good candidate must still be deleted despite the bad one failing');
    assert.equal(fs.existsSync(badAbs), true, 'the failing candidate is left on disk, not force-removed some other way');
    assert.deepEqual(result.deleted, ['.claude/skills/x/good-file.md']);
    assert.deepEqual(result.failed, ['.claude/skills/x/bad-file.md']);
  } finally {
    fsModule.unlinkSync = originalUnlinkSync;
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- FIX 5 (MEDIUM): a symlink/junction escape is refused (CWE-59) ---------
// Regression for: isInsideRoot was lexical-only (no realpath); a symlinked
// directory under targetRoot pointing outside means a legitimately-named
// candidate lexically passes but the OS deletes outside root.

test('FIX5: a symlink/junction inside root pointing outside root is refused; the external file survives', (t) => {
  const targetRoot = makeTmpRoot('rea-prune-test-inner-');
  const outsideRoot = makeTmpRoot('rea-prune-test-outside-');
  const linkPath = path.join(targetRoot, 'escape-link');
  try {
    const externalFile = writeFile(outsideRoot, 'external-secret.md', 'do not delete me via symlink');

    try {
      if (process.platform === 'win32') {
        fs.symlinkSync(outsideRoot, linkPath, 'junction');
      } else {
        fs.symlinkSync(outsideRoot, linkPath);
      }
    } catch (err) {
      if (!handleLinkCreationFailure(t, err)) {
        return;
      }
    }

    const { deleted } = prune({
      targetRoot,
      previouslyOwned: ['escape-link/external-secret.md'],
      currentOwned: [],
    });

    assert.equal(
      fs.existsSync(externalFile),
      true,
      'a file outside root, reached only via a symlink inside root, must survive'
    );
    assert.deepEqual(deleted, []);
  } finally {
    try {
      fs.unlinkSync(linkPath);
    } catch {
      // no-op: link may not have been created, or already removed
    }
    fs.rmSync(targetRoot, { recursive: true, force: true });
    fs.rmSync(outsideRoot, { recursive: true, force: true });
  }
});

// --- FIX5b (superseded by plan 0014 U8) — prune only ever deletes regular
// files (or links that do not resolve to a directory). A symlink/junction to
// a directory — even one pointing at root itself — is refused, never removed.

test('a symlink/junction inside root pointing at root ITSELF is refused (directory link); root and its contents survive', (t) => {
  const targetRoot = makeTmpRoot('rea-prune-test-selflink-');
  const linkPath = path.join(targetRoot, 'self-link');
  try {
    const canary = writeFile(targetRoot, 'keep-me.txt', 'canary content');

    if (!createDirLinkOrSkip(t, targetRoot, linkPath)) {
      return;
    }

    const { deleted, failed } = prune({
      targetRoot,
      previouslyOwned: ['self-link'],
      currentOwned: [],
    });

    assert.deepEqual(deleted, []);
    assert.deepEqual(failed, []);
    assert.equal(fs.readFileSync(canary, 'utf8'), 'canary content');
    assert.equal(fs.lstatSync(linkPath).isSymbolicLink(), true, 'the directory link is left in place');
  } finally {
    try {
      fs.unlinkSync(linkPath);
    } catch {
      // no-op
    }
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// --- U8: regular files only; ancestors of protected paths; skill dirs -------

test('U8: a manifest listing `.rea` and `.claude` deletes nothing and reports them refused', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-ancestor-');
  try {
    const lessons = writeFile(targetRoot, '.rea/lessons.md');
    const log = writeFile(targetRoot, '.rea/log/2026.md');
    const settings = writeFile(targetRoot, '.claude/settings.json', '{}');
    const cmd = writeFile(targetRoot, '.claude/commands/mine.md');
    writeFile(targetRoot, '.agents/skills/x/SKILL.md');

    const result = prune({
      targetRoot,
      previouslyOwned: ['.rea', '.claude', '.agents', '.claude/commands', '.rea/'],
      currentOwned: [],
    });

    assert.deepEqual(result.deleted, []);
    assert.deepEqual(result.failed, []);
    assert.ok(result.refused.includes('.rea'));
    assert.ok(result.refused.includes('.claude'));
    for (const f of [lessons, log, settings, cmd]) {
      assert.equal(fs.existsSync(f), true, `${f} must survive`);
    }
    assert.equal(fs.existsSync(path.join(targetRoot, '.agents/skills/x/SKILL.md')), true);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('U8: a directory candidate is never removed, even an unprotected one with contents', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-dircand-');
  try {
    const inner = writeFile(targetRoot, 'somedir/inner.txt');
    const result = prune({ targetRoot, previouslyOwned: ['somedir'], currentOwned: [] });
    assert.deepEqual(result.deleted, []);
    assert.deepEqual(result.refused, ['somedir']);
    assert.equal(fs.existsSync(inner), true);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('U8: deselecting a skills target removes emptied skill dirs bottom-up and the empty skills/ dir, never .claude/ or .agents/', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-skilldirs-');
  try {
    const owned = [
      '.claude/skills/rea-plan/SKILL.md',
      '.claude/skills/rea-plan/references/a.md',
      '.agents/skills/rea-plan/SKILL.md',
    ];
    for (const rel of owned) writeFile(targetRoot, rel);

    const result = prune({ targetRoot, previouslyOwned: owned, currentOwned: [] });

    assert.equal(result.deleted.length, 3);
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude/skills')), false);
    assert.equal(fs.existsSync(path.join(targetRoot, '.agents/skills')), false);
    assert.equal(fs.statSync(path.join(targetRoot, '.claude')).isDirectory(), true, '.claude root is never removed');
    assert.equal(fs.statSync(path.join(targetRoot, '.agents')).isDirectory(), true, '.agents root is never removed');
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('U8: a user file inside a skill directory keeps that directory (and skills/) alive', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-userfile-');
  try {
    writeFile(targetRoot, '.claude/skills/rea-plan/SKILL.md');
    writeFile(targetRoot, '.claude/skills/rea-plan/references/a.md');
    const mine = writeFile(targetRoot, '.claude/skills/rea-plan/references/my-notes.md', 'user');
    writeFile(targetRoot, '.claude/skills/other/SKILL.md');

    prune({
      targetRoot,
      previouslyOwned: ['.claude/skills/rea-plan/SKILL.md', '.claude/skills/rea-plan/references/a.md'],
      currentOwned: ['.claude/skills/other/SKILL.md'],
    });

    assert.equal(fs.readFileSync(mine, 'utf8'), 'user');
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude/skills/rea-plan/SKILL.md')), false);
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude/skills/other/SKILL.md')), true);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('U8: a symlinked skills/ dir is refused — owned files inside go, but no directory is removed through the link', (t) => {
  const targetRoot = makeTmpRoot('rea-prune-test-skilllink-');
  try {
    writeFile(targetRoot, 'real-skills/rea-plan/SKILL.md');
    fs.mkdirSync(path.join(targetRoot, '.claude'), { recursive: true });
    if (!createDirLinkOrSkip(t, path.join(targetRoot, 'real-skills'), path.join(targetRoot, '.claude/skills'))) {
      return;
    }

    prune({
      targetRoot,
      previouslyOwned: ['.claude/skills/rea-plan/SKILL.md'],
      currentOwned: [],
    });

    assert.equal(fs.lstatSync(path.join(targetRoot, '.claude/skills')).isSymbolicLink(), true, 'link survives');
    assert.equal(
      fs.statSync(path.join(targetRoot, 'real-skills/rea-plan')).isDirectory(),
      true,
      'the emptied directory behind the symlinked parent is not removed'
    );
  } finally {
    try {
      fs.unlinkSync(path.join(targetRoot, '.claude/skills'));
    } catch {
      // no-op
    }
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('U8: 0.1.x upgrade — owned old commands/agents are pruned, an unowned user command survives, nothing else is touched', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-upgrade-');
  try {
    writeFile(targetRoot, '.claude/commands/rea-plan.md');
    writeFile(targetRoot, '.claude/agents/implementer.md');
    const mine = writeFile(targetRoot, '.claude/commands/mine.md', 'user');
    const settings = writeFile(targetRoot, '.claude/settings.json', '{}');
    const lessons = writeFile(targetRoot, '.rea/lessons.md', 'keep');
    const skill = writeFile(targetRoot, '.claude/skills/rea-plan/SKILL.md');

    const result = prune({
      targetRoot,
      previouslyOwned: ['.claude/commands/rea-plan.md', '.claude/agents/implementer.md'],
      currentOwned: ['.claude/skills/rea-plan/SKILL.md'],
    });

    assert.deepEqual(result.deleted.sort(), ['.claude/agents/implementer.md', '.claude/commands/rea-plan.md']);
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude/commands/rea-plan.md')), false);
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude/agents/implementer.md')), false);
    for (const f of [mine, settings, lessons, skill]) assert.equal(fs.existsSync(f), true);
    // leftover empty .claude/agents/ is accepted (manual upgrade); commands/ is kept by mine.md
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude/commands')), true);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('a manifest owning paths outside installer prefixes (.env, notes/todo.md, .git hook) deletes none and reports them refused', () => {
  const targetRoot = makeTmpRoot('rea-prune-test-allowlist-');
  try {
    const env = writeFile(targetRoot, '.env');
    const todo = writeFile(targetRoot, 'notes/todo.md');
    const hook = writeFile(targetRoot, '.git/hooks/pre-push');
    // core/ is flat and shared with the host: only the exact files the package
    // ships there are ownable, never a host's own core/ file.
    const hostCore = writeFile(targetRoot, 'core/secrets.txt');
    const owned = writeFile(targetRoot, 'core/craft-checklist.md');
    const result = prune({
      targetRoot,
      previouslyOwned: ['.env', 'notes/todo.md', '.git/hooks/pre-push', 'core/secrets.txt', 'core/craft-checklist.md'],
      currentOwned: [],
    });
    for (const f of [env, todo, hook, hostCore]) {
      assert.equal(fs.existsSync(f), true, `${f} must survive`);
    }
    assert.deepEqual(result.refused.sort(), ['.env', '.git/hooks/pre-push', 'core/secrets.txt', 'notes/todo.md']);
    assert.deepEqual(result.deleted, ['core/craft-checklist.md']);
    assert.equal(fs.existsSync(owned), false);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});
