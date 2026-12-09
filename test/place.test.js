'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const manifest = require('../src/manifest.js');
const { place, copyTree, LAYOUT } = require('../src/place.js');
const { createDirLinkOrSkip, createFileSymlinkOrSkip } = require('./helpers/symlink-fixtures');

// The real readev-tools package root (this repo) — templates/ and core/ live here.
const SOURCE_ROOT = path.resolve(__dirname, '..');

/** Creates a unique tmp dir under the OS temp dir; returns its absolute path. */
function makeTmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rea-place-test-'));
}

/** Lists file (not dir) names directly inside `dirAbs`. */
function listFiles(dirAbs) {
  return fs
    .readdirSync(dirAbs, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => e.name);
}

/** Lists every file under `dirAbs` recursively, as forward-slash paths relative to it. */
function listFilesRecursive(dirAbs, prefix = '') {
  const out = [];
  for (const e of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (e.isDirectory()) {
      out.push(...listFilesRecursive(path.join(dirAbs, e.name), `${prefix}${e.name}/`));
    } else if (e.isFile()) {
      out.push(`${prefix}${e.name}`);
    }
  }
  return out.sort();
}

test('place() copies the skills tree recursively (minus README.md), core trio, and the .rea scaffold; records the manifest', () => {
  const targetRoot = makeTmpRoot();
  try {
    const m = manifest.load(targetRoot);
    place(SOURCE_ROOT, targetRoot, m);

    // --- skills: every file under templates/skills/ EXCEPT README.md lands under .claude/skills/ ---
    const sourceSkillFiles = listFilesRecursive(path.join(SOURCE_ROOT, 'templates', 'skills'));
    assert.ok(sourceSkillFiles.includes('README.md'), 'sanity: source skills dir has README.md');
    assert.ok(
      sourceSkillFiles.includes('rea-execute/references/implementer.md'),
      'sanity: source has a nested references/ file'
    );
    const expectedSkillFiles = sourceSkillFiles.filter((f) => f !== 'README.md');
    assert.deepEqual(
      listFilesRecursive(path.join(targetRoot, '.claude', 'skills')),
      expectedSkillFiles,
      'placed skills tree must equal the source tree minus README.md'
    );
    // no standalone commands/agents placement remains
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude', 'commands')), false);
    assert.equal(fs.existsSync(path.join(targetRoot, '.claude', 'agents')), false);

    // --- core trio at host-root core/ (exactly the trio — no core/README.md) ---
    for (const fileName of ['principles.md', 'craft-checklist.md', 'rea-schema.md']) {
      const destPath = path.join(targetRoot, 'core', fileName);
      assert.ok(fs.existsSync(destPath), `expected ${destPath} to exist`);
    }
    assert.equal(
      fs.existsSync(path.join(targetRoot, 'core', 'README.md')),
      false,
      'source-tree core/README.md must NOT be placed into the host project'
    );
    assert.deepEqual(
      listFiles(path.join(targetRoot, 'core')).sort(),
      ['craft-checklist.md', 'principles.md', 'rea-schema.md'],
      'host core/ must contain exactly the trio'
    );

    // --- source-tree README.md must not ship into .claude/skills ---
    assert.equal(
      fs.existsSync(path.join(targetRoot, '.claude', 'skills', 'README.md')),
      false,
      'source-tree templates/skills/README.md must NOT be placed'
    );

    // --- .rea/ typed scaffold: the four typed dirs + their README.md ---
    for (const typeName of ['knowledge', 'decisions', 'sessions', 'plans']) {
      const destReadme = path.join(targetRoot, '.rea', typeName, 'README.md');
      assert.ok(fs.existsSync(destReadme), `expected ${destReadme} to exist`);
    }

    // --- manifest recorded every placed path (relative, forward-slash) ---
    const owned = manifest.listOwned(m);
    for (const rel of expectedSkillFiles) {
      assert.ok(owned.includes(`.claude/skills/${rel}`), `manifest should record .claude/skills/${rel}`);
    }
    assert.ok(owned.includes('core/principles.md'), 'manifest should record core/principles.md');
    assert.ok(
      owned.includes('.rea/knowledge/README.md'),
      'manifest should record .rea/knowledge/README.md'
    );
    // source-tree README.md files (maintainer-facing) must never appear in the manifest
    assert.equal(owned.includes('core/README.md'), false, 'manifest must NOT record core/README.md');
    assert.equal(
      owned.includes('.claude/skills/README.md'),
      false,
      'manifest must NOT record .claude/skills/README.md'
    );
    // no absolute / backslash paths ever recorded
    for (const relPath of owned) {
      assert.equal(path.isAbsolute(relPath), false, `${relPath} must not be absolute`);
      assert.equal(relPath.includes('\\'), false, `${relPath} must not contain a backslash`);
    }
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('place() never touches an already-populated .rea/<type> dir', () => {
  const targetRoot = makeTmpRoot();
  try {
    const knowledgeDir = path.join(targetRoot, '.rea', 'knowledge');
    fs.mkdirSync(knowledgeDir, { recursive: true });
    fs.writeFileSync(path.join(knowledgeDir, 'my-notes.md'), 'user content\n', 'utf8');

    const m = manifest.load(targetRoot);
    place(SOURCE_ROOT, targetRoot, m);

    // the user's file survives untouched
    assert.equal(
      fs.readFileSync(path.join(knowledgeDir, 'my-notes.md'), 'utf8'),
      'user content\n'
    );
    // the scaffold README is NOT added to an already-populated dir
    assert.equal(fs.existsSync(path.join(knowledgeDir, 'README.md')), false);

    // an empty/missing typed dir still gets the scaffold README
    assert.ok(fs.existsSync(path.join(targetRoot, '.rea', 'decisions', 'README.md')));
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('place() throws on an unknown tool', () => {
  const targetRoot = makeTmpRoot();
  try {
    const m = manifest.load(targetRoot);
    assert.throws(() => place(SOURCE_ROOT, targetRoot, m, ['nonexistent-tool']), /claude, agents/);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('place() resolves a RELATIVE targetRoot, so manifest keys stay clean root-relative paths', () => {
  const targetRootAbs = makeTmpRoot();
  const originalCwd = process.cwd();
  try {
    // mkdtempSync creates targetRootAbs directly inside os.tmpdir() — so the
    // dir name itself, relative to its parent, is a plain (non-"../") relative
    // path, exactly like the raw positional argument cli.js's parseArgs hands
    // place() for a target such as `rea setup my-app`.
    const parentDir = path.dirname(targetRootAbs);
    const relTargetRoot = path.basename(targetRootAbs);
    process.chdir(parentDir);

    const m = manifest.load(targetRootAbs);
    place(SOURCE_ROOT, relTargetRoot, m);

    // files actually land under the resolved absolute target root
    assert.ok(fs.existsSync(path.join(targetRootAbs, 'core', 'principles.md')));

    const owned = manifest.listOwned(m);
    assert.ok(owned.length > 0, 'sanity: some paths were recorded');
    assert.ok(
      owned.includes('core/principles.md'),
      'manifest should record the clean root-relative key core/principles.md, ' +
        'not prefixed with the relative targetRoot'
    );
    for (const relPath of owned) {
      assert.equal(path.isAbsolute(relPath), false, `${relPath} must not be absolute`);
      assert.equal(relPath.includes('\\'), false, `${relPath} must not contain a backslash`);
      assert.equal(
        relPath.startsWith(relTargetRoot),
        false,
        `${relPath} must not be prefixed with the relative targetRoot (${relTargetRoot})`
      );
    }
  } finally {
    process.chdir(originalCwd);
    fs.rmSync(targetRootAbs, { recursive: true, force: true });
  }
});

test('place() is idempotent — safe to run twice on the same targetRoot', () => {
  const targetRoot = makeTmpRoot();
  try {
    const m = manifest.load(targetRoot);
    place(SOURCE_ROOT, targetRoot, m);

    // an already-placed .rea/<type>/README.md (dir now non-empty from run 1)
    const readmePath = path.join(targetRoot, '.rea', 'knowledge', 'README.md');
    assert.ok(fs.existsSync(readmePath), 'sanity: scaffold README placed on first run');
    const originalReadmeContent = fs.readFileSync(readmePath, 'utf8');
    const originalReadmeMtimeMs = fs.statSync(readmePath).mtimeMs;

    // a normal placed file, dirtied so we can prove run 2 overwrites it cleanly
    const commandPath = path.join(targetRoot, '.claude', 'skills', 'rea-execute', 'references', 'implementer.md');
    assert.ok(fs.existsSync(commandPath), 'sanity: a nested skill file placed on run 1');
    const originalCommandContent = fs.readFileSync(commandPath, 'utf8');
    fs.writeFileSync(commandPath, 'stale content that must be overwritten\n', 'utf8');

    // (a) no error on run 2
    assert.doesNotThrow(() => place(SOURCE_ROOT, targetRoot, m));

    // (b) manifest.listOwned has no duplicate entries after two runs on the same manifest object
    const owned = manifest.listOwned(m);
    assert.equal(
      owned.length,
      new Set(owned).size,
      'manifest.listOwned must have no duplicates after a second run'
    );

    // (c) the already-placed .rea/knowledge/README.md stays untouched on run 2
    assert.equal(fs.readFileSync(readmePath, 'utf8'), originalReadmeContent);
    assert.equal(
      fs.statSync(readmePath).mtimeMs,
      originalReadmeMtimeMs,
      'scaffold README.md must not be rewritten on a second run (dir is now non-empty)'
    );

    // (d) a normal nested .claude/skills/**/*.md file is overwritten cleanly back to the source content
    assert.equal(fs.readFileSync(commandPath, 'utf8'), originalCommandContent);
  } finally {
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// SECURITY — a planted directory symlink/junction at a placed dest dir (e.g.
// `.claude`) must not redirect place()'s writes outside targetRoot (CWE-59).
//
// Fixture shape: an OS tmp dir (`parent`) containing `root/` (the placement
// targetRoot) and `outside/` as SIBLINGS, so an escape genuinely leaves root.
// ---------------------------------------------------------------------------

test(
  'SECURITY: place() refuses to write through a `.claude` directory junction escaping targetRoot; the outside dir it points at is left untouched',
  (t) => {
    const parent = makeTmpRoot();
    const root = path.join(parent, 'root');
    const outside = path.join(parent, 'outside');
    const evilClaudeDir = path.join(outside, 'evil-claude');
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(evilClaudeDir, { recursive: true });

    try {
      const claudeLink = path.join(root, '.claude');
      if (!createDirLinkOrSkip(t, evilClaudeDir, claudeLink)) {
        return;
      }

      const m = manifest.load(root);
      // Pin the matcher to the containment guard's own error (safe-path.js's
      // resolveInsideRoot messages all start with "Refusing to resolve …",
      // for both the lexical and realpath-escape branches) — a plain string
      // 2nd arg to assert.throws is only a failure MESSAGE, not an error
      // matcher, so it would pass for ANY thrown error, not specifically
      // this containment guard.
      assert.throws(() => place(SOURCE_ROOT, root, m), /Refusing to resolve/);

      // The outside target place() would have written into (via the
      // junction) must be completely untouched: no `skills`
      // subdirs, no files — the containment guard must fire BEFORE the
      // first fs.mkdirSync/copyFileSync, not after.
      assert.deepEqual(
        fs.readdirSync(evilClaudeDir),
        [],
        'no file/dir must have been written into the outside target through the junction'
      );
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  }
);

// ---------------------------------------------------------------------------
// SECURITY — placeReaScaffold's containment guard must run BEFORE the
// "already populated?" reads (fs.existsSync/fs.readdirSync), not after. If an
// escaping `.rea/<type>` junction points at a POPULATED outside dir, a guard
// placed AFTER those reads would follow the junction, see `alreadyPopulated
// === true`, and silently `continue` — leaving place() throwing nothing while
// having already read through the junction. The fixed order (guard BEFORE
// the reads) must throw instead, and never touch the outside dir at all.
// ---------------------------------------------------------------------------

test(
  'SECURITY: place() refuses to read through a populated `.rea/knowledge` junction escaping targetRoot before the "already populated?" check; the outside dir it points at is left untouched',
  (t) => {
    const parent = makeTmpRoot();
    const root = path.join(parent, 'root');
    const outside = path.join(parent, 'outside');
    const evilKnowledgeDir = path.join(outside, 'evil-knowledge');
    fs.mkdirSync(root, { recursive: true });
    fs.mkdirSync(evilKnowledgeDir, { recursive: true });

    try {
      // The escape target is POPULATED — this is the exact condition under
      // which the OLD (guard-after-reads) code would have computed
      // alreadyPopulated === true and silently `continue`d instead of
      // throwing.
      const plantedFile = path.join(evilKnowledgeDir, 'already-here.txt');
      fs.writeFileSync(plantedFile, 'planted content\n', 'utf8');

      // `.rea/` must exist as the junction's parent before the junction
      // itself can be created inside it.
      fs.mkdirSync(path.join(root, '.rea'), { recursive: true });

      const knowledgeLink = path.join(root, '.rea', 'knowledge');
      if (!createDirLinkOrSkip(t, evilKnowledgeDir, knowledgeLink)) {
        return;
      }

      const m = manifest.load(root);
      // Pin the matcher to the containment guard's own error (see the
      // `.claude`-junction SECURITY test above for why a plain string 2nd
      // arg would not be a real matcher).
      assert.throws(() => place(SOURCE_ROOT, root, m), /Refusing to resolve/);

      // The outside target the junction points at must be completely
      // untouched: exactly the one planted file, with its original content,
      // and NO scaffold README.md leaked through the junction.
      assert.deepEqual(
        fs.readdirSync(evilKnowledgeDir),
        ['already-here.txt'],
        'the outside dir must contain exactly its original file — nothing added, nothing removed'
      );
      assert.equal(
        fs.readFileSync(plantedFile, 'utf8'),
        'planted content\n',
        'the outside file\'s content must be untouched'
      );
      assert.equal(
        fs.existsSync(path.join(evilKnowledgeDir, 'README.md')),
        false,
        'the scaffold README.md must NOT have been written into the outside dir through the junction'
      );
    } finally {
      fs.rmSync(parent, { recursive: true, force: true });
    }
  }
);

/** Writes `content` to `rootAbs/relPath`, creating parent dirs. */
function writeFile(rootAbs, relPath, content = 'x') {
  const abs = path.join(rootAbs, ...relPath.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
}

test('copyTree() copies nested dirs, excludes at every depth, returns a sorted forward-slash file list', () => {
  const src = makeTmpRoot();
  const targetRoot = makeTmpRoot();
  try {
    writeFile(src, 'SKILL.md', 'top');
    writeFile(src, 'README.md');
    writeFile(src, 'references/b.md', 'b');
    writeFile(src, 'references/a.md', 'a');
    writeFile(src, 'references/README.md');
    writeFile(src, 'references/deep/c.md', 'c');
    writeFile(src, 'references/deep/README.md');

    const dest = path.join(targetRoot, '.claude', 'skills', 's');
    const placed = copyTree(src, dest, ['README.md'], targetRoot);

    assert.deepEqual(placed, [
      '.claude/skills/s/SKILL.md',
      '.claude/skills/s/references/a.md',
      '.claude/skills/s/references/b.md',
      '.claude/skills/s/references/deep/c.md',
    ]);
    assert.equal(fs.readFileSync(path.join(dest, 'references', 'deep', 'c.md'), 'utf8'), 'c');
    assert.equal(fs.existsSync(path.join(dest, 'README.md')), false);
    assert.equal(fs.existsSync(path.join(dest, 'references', 'README.md')), false);
    assert.equal(fs.existsSync(path.join(dest, 'references', 'deep', 'README.md')), false);
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('copyTree() skips symlinked SOURCE entries (file and dir) without following them', (t) => {
  const src = makeTmpRoot();
  const outside = makeTmpRoot();
  const targetRoot = makeTmpRoot();
  try {
    writeFile(src, 'real.md', 'real');
    writeFile(outside, 'secret.md', 'secret');
    writeFile(outside, 'dir/inner.md', 'inner');
    if (!createFileSymlinkOrSkip(t, path.join(outside, 'secret.md'), path.join(src, 'link.md'))) return;
    if (!createDirLinkOrSkip(t, path.join(outside, 'dir'), path.join(src, 'linkdir'))) return;

    const dest = path.join(targetRoot, 'out');
    const placed = copyTree(src, dest, [], targetRoot);

    assert.deepEqual(placed, ['out/real.md']);
    assert.equal(fs.existsSync(path.join(dest, 'link.md')), false);
    assert.equal(fs.existsSync(path.join(dest, 'linkdir')), false);
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('copyTree() refuses a symlinked DESTINATION parent that escapes the root, writing nothing outside', (t) => {
  const src = makeTmpRoot();
  const outside = makeTmpRoot();
  const targetRoot = makeTmpRoot();
  try {
    writeFile(src, 'references/a.md', 'a');
    // destination dir `.claude/skills` is a link to an outside dir
    fs.mkdirSync(path.join(targetRoot, '.claude'));
    if (!createDirLinkOrSkip(t, outside, path.join(targetRoot, '.claude', 'skills'))) return;

    assert.throws(() =>
      copyTree(src, path.join(targetRoot, '.claude', 'skills', 's'), [], targetRoot)
    );
    assert.deepEqual(fs.readdirSync(outside), [], 'nothing may be written through the link');
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('place() copies a LAYOUT dirs entry with recursive: true as a tree and records it in the manifest', () => {
  let saved;
  const src = makeTmpRoot();
  const targetRoot = makeTmpRoot();
  try {
    writeFile(src, 'tree/s/SKILL.md');
    writeFile(src, 'tree/s/references/r.md');
    writeFile(src, 'tree/README.md');
    fs.mkdirSync(path.join(src, 'templates', '.rea'), { recursive: true });
    saved = { claude: LAYOUT.targets.claude, dirs: LAYOUT.shared.dirs };
    LAYOUT.targets.claude = { srcDir: 'tree', destDir: 'dest', exclude: ['README.md'], recursive: true };
    LAYOUT.shared.dirs = [];
    const m = manifest.load(targetRoot);
    place(src, targetRoot, m, ['claude']);
    assert.ok(fs.existsSync(path.join(targetRoot, 'dest', 's', 'references', 'r.md')));
    assert.equal(fs.existsSync(path.join(targetRoot, 'dest', 'README.md')), false);
    assert.ok(m.ownedFiles.includes('dest/s/SKILL.md'));
    assert.ok(m.ownedFiles.includes('dest/s/references/r.md'));
  } finally {
    if (saved) {
      LAYOUT.targets.claude = saved.claude;
      LAYOUT.shared.dirs = saved.dirs;
    }
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('flat LAYOUT dirs still copy only top-level files (subdirectories ignored)', () => {
  let saved;
  const src = makeTmpRoot();
  const targetRoot = makeTmpRoot();
  try {
    writeFile(src, 'tree/top.md');
    writeFile(src, 'tree/sub/nested.md');
    fs.mkdirSync(path.join(src, 'templates', '.rea'), { recursive: true });
    saved = { claude: LAYOUT.targets.claude, dirs: LAYOUT.shared.dirs };
    LAYOUT.targets.claude = { srcDir: 'tree', destDir: 'dest' };
    LAYOUT.shared.dirs = [];
    const m = manifest.load(targetRoot);
    place(src, targetRoot, m, ['claude']);
    assert.deepEqual(m.ownedFiles, ['dest/top.md']);
    assert.equal(fs.existsSync(path.join(targetRoot, 'dest', 'sub')), false);
  } finally {
    if (saved) {
      LAYOUT.targets.claude = saved.claude;
      LAYOUT.shared.dirs = saved.dirs;
    }
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('copyTree() creates no directories for empty or fully-excluded source dirs', () => {
  const src = makeTmpRoot();
  const targetRoot = makeTmpRoot();
  try {
    writeFile(src, 'ok.md');
    fs.mkdirSync(path.join(src, 'empty'));
    writeFile(src, 'onlyexcluded/README.md');
    const dest = path.join(targetRoot, 'out');
    const placed = copyTree(src, dest, ['README.md'], targetRoot);
    assert.deepEqual(placed, ['out/ok.md']);
    assert.deepEqual(fs.readdirSync(dest), ['ok.md']);
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('copyTree() same-tree (dogfood) case leaves files intact and still returns them', () => {
  const root = makeTmpRoot();
  try {
    writeFile(root, 'a.md', 'A');
    writeFile(root, 'sub/b.md', 'B');
    const placed = copyTree(root, root, [], root);
    assert.deepEqual(placed, ['a.md', 'sub/b.md']);
    assert.equal(fs.readFileSync(path.join(root, 'a.md'), 'utf8'), 'A');
    assert.equal(fs.readFileSync(path.join(root, 'sub', 'b.md'), 'utf8'), 'B');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('copyTree() refuses a symlink planted at a NESTED destination subdirectory', (t) => {
  const src = makeTmpRoot();
  const outside = makeTmpRoot();
  const targetRoot = makeTmpRoot();
  try {
    writeFile(src, 'SKILL.md', 's');
    writeFile(src, 'references/a.md', 'a');
    const dest = path.join(targetRoot, 'dest', 's');
    fs.mkdirSync(dest, { recursive: true });
    if (!createDirLinkOrSkip(t, outside, path.join(dest, 'references'))) return;
    assert.throws(() => copyTree(src, dest, [], targetRoot));
    assert.deepEqual(fs.readdirSync(outside), [], 'nothing may be written through the nested link');
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});

test('place() with tools ["claude"] / ["agents"] / both places skills only into the chosen skills dirs, core and scaffold always', () => {
  const cases = [
    [['claude'], true, false],
    [['agents'], false, true],
    [['claude', 'agents'], true, true],
  ];
  for (const [tools, wantClaude, wantAgents] of cases) {
    const targetRoot = makeTmpRoot();
    try {
      const m = manifest.load(targetRoot);
      place(SOURCE_ROOT, targetRoot, m, tools);
      assert.equal(fs.existsSync(path.join(targetRoot, '.claude', 'skills')), wantClaude, `${tools} claude`);
      assert.equal(fs.existsSync(path.join(targetRoot, '.agents', 'skills')), wantAgents, `${tools} agents`);
      assert.ok(fs.existsSync(path.join(targetRoot, 'core', 'principles.md')));
      assert.ok(fs.existsSync(path.join(targetRoot, '.rea', 'knowledge', 'README.md')));
      assert.equal(m.ownedFiles.some((f) => f.startsWith('.claude/skills/')), wantClaude);
      assert.equal(m.ownedFiles.some((f) => f.startsWith('.agents/skills/')), wantAgents);
    } finally {
      fs.rmSync(targetRoot, { recursive: true, force: true });
    }
  }
});

test('place() rejects inherited-key tools (constructor, __proto__) before writing anything', () => {
  for (const bad of ['constructor', '__proto__', 'toString']) {
    const targetRoot = makeTmpRoot();
    try {
      const m = manifest.load(targetRoot);
      assert.throws(() => place(SOURCE_ROOT, targetRoot, m, [bad]), /claude, agents/);
      assert.deepEqual(fs.readdirSync(targetRoot), []);
    } finally {
      fs.rmSync(targetRoot, { recursive: true, force: true });
    }
  }
});

test('LAYOUT has one shared part plus exactly one skills entry per valid tool, no duplicates', () => {
  assert.deepEqual(Object.keys(LAYOUT.targets).sort(), [...manifest.VALID_TOOLS].sort());
  const dests = Object.values(LAYOUT.targets).map((t) => t.destDir);
  assert.equal(new Set(dests).size, dests.length);
  assert.ok(LAYOUT.shared.dirs.every((d) => !d.destDir.endsWith('/skills')));
});
