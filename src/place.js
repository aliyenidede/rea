'use strict';

/**
 * src/place.js — Placement module
 *
 * Copies the readev-tools source content (the Agent Skills tree, the core reference
 * trio, and the `.rea/` typed-memory scaffold) from the readev-tools package
 * root into a target host project, per a per-tool layout table, and records
 * every written path in the ownership manifest (src/manifest.js).
 *
 * This module is pure file IO (Node built-ins only). It has no content
 * authoring logic ("CLI is dumb, Claude is smart") — it only places files
 * that already exist in `sourceRoot`.
 *
 * Layout is DATA: LAYOUT.shared holds the parts placed once (core, the `.rea/`
 * scaffold); LAYOUT.targets maps each tool name (e.g. 'claude', 'agents') to one
 * skills source-dir -> host-dest-dir copy. Adding a new host tool is a data
 * addition to LAYOUT.targets (and manifest.VALID_TOOLS), not new copy logic.
 *
 * Exported API:
 *   LAYOUT                                    - the per-tool layout table (data)
 *   place(sourceRoot, targetRoot, manifest, [tools=VALID_TOOLS])
 *                                              - copies every file per LAYOUT.shared + LAYOUT.targets[tool], creating
 *                                                parent dirs, excluding per-dir exclusions, and
 *                                                placing the `.rea/` typed scaffold (only adding
 *                                                the README where a typed dir is missing/empty —
 *                                                never touching an already-populated dir). Records
 *                                                every written path in `manifest` (mutated) via
 *                                                manifest.recordOwned. Throws on an unknown tool.
 *                                                Returns the mutated manifest.
 */

const fs = require('node:fs');
const path = require('node:path');

const manifest = require('./manifest.js');
const safePath = require('./safe-path.js');

/**
 * Host layout, as data. Each dir spec copies source-dir -> host-dest-dir:
 * flat by default, the whole tree with `recursive: true`; `exclude` names are skipped. The
 * `.rea/` scaffold is handled separately (`reaScaffoldSrcDir`/`reaScaffoldDestDir`)
 * because it has "only add what's missing" semantics rather than a plain copy.
 */
const LAYOUT = {
  // Placed once regardless of the chosen targets.
  shared: {
    dirs: [{ srcDir: 'core', destDir: 'core', exclude: ['README.md'] }],
    reaScaffoldSrcDir: 'templates/.rea',
    reaScaffoldDestDir: '.rea',
  },
  // One skills entry per target; keys are exactly manifest.VALID_TOOLS.
  targets: {
    claude: { srcDir: 'templates/skills', destDir: '.claude/skills', exclude: ['README.md'], recursive: true },
    agents: { srcDir: 'templates/skills', destDir: '.agents/skills', exclude: ['README.md'], recursive: true },
  },
};

/**
 * The single guarded file-placement path. Copies `srcPath` to `destPath`
 * (creating parent dirs lazily) and returns the destination as a
 * forward-slash path relative to `targetRoot`.
 */
function placeFile(srcPath, destPath, targetRoot) {
  // Refuse BEFORE any fs write if destPath escapes targetRoot — e.g. a
  // planted directory symlink/junction at destPath's parent (or an ancestor
  // of it) redirecting this write outside the project root (CWE-59).
  // fs.mkdirSync/copyFileSync FOLLOW such a link and would write outside
  // root; resolving containment first makes this throw before either op
  // runs, so the outside target is never touched.
  safePath.resolveInsideRoot(targetRoot, destPath);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  // When sourceRoot === targetRoot (e.g. running the installer from a dev
  // checkout against itself — the dogfood scenario), a LAYOUT entry like
  // core -> core resolves srcPath and destPath to the SAME file.
  // fs.copyFileSync() with equal source/dest can truncate or throw, so
  // skip the physical copy in that case — but the file IS still owned
  // (it is exactly the content this run would have placed), so it must
  // still be reported for the manifest.
  if (!safePath.isSamePath(srcPath, destPath)) {
    fs.copyFileSync(srcPath, destPath);
  }
  return manifest.normalizeRelPath(destPath, targetRoot);
}

/**
 * Copies every file (non-recursive) directly inside `sourceDirAbs` to
 * `destDirAbs`, skipping names in `exclude`, and records each destination
 * path (relative to `targetRoot`) in `manifestObj`.
 */
function copyFlatDir(sourceDirAbs, destDirAbs, exclude, targetRoot, manifestObj) {
  const entries = fs.readdirSync(sourceDirAbs, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || exclude.includes(entry.name)) {
      continue;
    }
    const rel = placeFile(
      path.join(sourceDirAbs, entry.name),
      path.join(destDirAbs, entry.name),
      targetRoot
    );
    manifest.recordOwned(manifestObj, rel);
  }
}

/**
 * Recursively copies the tree under `sourceDirAbs` to `destDirAbs` via
 * placeFile (CWE-59 guard per file; directories are created lazily, only when
 * a file lands in them). Symlinked SOURCE entries (file or dir) are skipped
 * explicitly — never followed. `exclude` names are skipped at every depth.
 * Entries are visited in sorted order so the result is deterministic.
 * Returns the placed files as forward-slash paths relative to `targetRoot`
 * (suitable for manifest.recordOwned); it does not touch any manifest itself.
 */
function copyTree(sourceDirAbs, destDirAbs, exclude, targetRoot) {
  const placed = [];
  const entries = fs
    .readdirSync(sourceDirAbs, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (entry.isSymbolicLink() || exclude.includes(entry.name)) {
      continue;
    }
    const srcPath = path.join(sourceDirAbs, entry.name);
    const destPath = path.join(destDirAbs, entry.name);
    if (entry.isDirectory()) {
      placed.push(...copyTree(srcPath, destPath, exclude, targetRoot));
    } else if (entry.isFile()) {
      placed.push(placeFile(srcPath, destPath, targetRoot));
    }
  }
  return placed;
}

/**
 * Places the `.rea/` typed-memory scaffold: for each typed subdir under
 * `templates/.rea/` (e.g. knowledge/decisions/sessions/plans), copies its
 * README.md into the matching host `.rea/<type>/` dir — but only when that
 * host dir is missing or empty. An already-populated typed dir is left
 * completely untouched.
 */
function placeReaScaffold(sourceRoot, targetRoot, srcRelDir, destRelDir, manifestObj) {
  const srcDirAbs = path.join(sourceRoot, srcRelDir);
  const destDirAbs = path.join(targetRoot, destRelDir);
  const entries = fs.readdirSync(srcDirAbs, { withFileTypes: true });

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const typeName = entry.name;
    const srcReadme = path.join(srcDirAbs, typeName, 'README.md');
    if (!fs.existsSync(srcReadme)) {
      continue;
    }

    const hostTypeDir = path.join(destDirAbs, typeName);
    // Refuse BEFORE any fs op — including the "already populated?" READS
    // below — if hostTypeDir escapes targetRoot: e.g. a planted directory
    // symlink/junction at hostTypeDir (or an ancestor of it, such as `.rea`
    // itself) redirecting this call outside the project root (CWE-59).
    // fs.existsSync/readdirSync FOLLOW such a link, so checking containment
    // only after those reads would let an escaping junction leak whether the
    // OUTSIDE target is populated and silently change control flow (a quiet
    // `continue` vs. throwing) before any write-side guard ever ran. A
    // legitimate non-existent or in-root hostTypeDir still resolves cleanly
    // here via nearest-existing-ancestor.
    safePath.resolveInsideRoot(targetRoot, hostTypeDir);

    const alreadyPopulated =
      fs.existsSync(hostTypeDir) && fs.readdirSync(hostTypeDir).length > 0;
    if (alreadyPopulated) {
      continue;
    }

    fs.mkdirSync(hostTypeDir, { recursive: true });
    const destReadme = path.join(hostTypeDir, 'README.md');
    // Defense-in-depth: guard the leaf write too (same pattern as
    // copyFlatDir), even though hostTypeDir containment was already
    // confirmed above.
    safePath.resolveInsideRoot(targetRoot, destReadme);
    fs.copyFileSync(srcReadme, destReadme);
    manifest.recordOwned(manifestObj, manifest.normalizeRelPath(destReadme, targetRoot));
  }
}

/**
 * Places the readev-tools source content into `targetRoot`: the shared parts
 * (core reference trio, `.rea/` typed scaffold) plus the skills tree for each
 * chosen target. Records every written path in `manifestObj` (mutated).
 * `tools` is validated against the manifest allowlist (throws on an unknown
 * value); it defaults to every valid target. Returns `manifestObj`.
 */
function place(sourceRoot, targetRoot, manifestObj, tools = manifest.VALID_TOOLS) {
  // Resolve both roots to absolute paths up front (mirrors shims.js/prune.js).
  // A relative targetRoot would otherwise flow into path.join() dest paths as
  // a relative path, which manifest.normalizeRelPath() only relativizes when
  // the input is absolute — leaving the targetRoot prefix baked into the
  // recorded manifest key instead of a clean root-relative path.
  sourceRoot = path.resolve(sourceRoot);
  targetRoot = path.resolve(targetRoot);

  const chosen = manifest.validateTools(tools);
  const dirSpecs = [
    ...LAYOUT.shared.dirs,
    ...chosen.map((tool) => LAYOUT.targets[tool]),
  ];

  for (const dirSpec of dirSpecs) {
    const srcDirAbs = path.join(sourceRoot, dirSpec.srcDir);
    const destDirAbs = path.join(targetRoot, dirSpec.destDir);
    if (dirSpec.recursive) {
      for (const rel of copyTree(srcDirAbs, destDirAbs, dirSpec.exclude || [], targetRoot)) {
        manifest.recordOwned(manifestObj, rel);
      }
    } else {
      copyFlatDir(srcDirAbs, destDirAbs, dirSpec.exclude || [], targetRoot, manifestObj);
    }
  }

  placeReaScaffold(
    sourceRoot,
    targetRoot,
    LAYOUT.shared.reaScaffoldSrcDir,
    LAYOUT.shared.reaScaffoldDestDir,
    manifestObj
  );

  return manifestObj;
}

module.exports = {
  LAYOUT,
  copyTree,
  place,
};
