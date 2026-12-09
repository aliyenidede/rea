'use strict';

/**
 * src/prune.js — G1 obsolete-file prune (security-critical)
 *
 * Deletes files readev-tools previously placed but no longer owns. The prune
 * basis is a caller-supplied diff of two owned-path snapshots (never a fresh
 * disk scan) — see prune()'s parameters below.
 *
 * Every candidate is first reduced to ONE canonical relative form
 * (toCanonicalRel — forward-slash, `..`-collapsed, absolute-resolved) and
 * every guard below, plus the eventual delete target, run against that SAME
 * canonical form — never the raw candidate string. This is what prevents a
 * non-canonical spelling (`x/../CLAUDE.md`, a redundant `./`, an absolute
 * path resolving inside root) from bypassing a guard that a plain-looking
 * candidate would have hit. Guards, in order, BEFORE any unlink, regardless
 * of what the manifest says:
 *   - a whole-project guard that refuses a candidate whose canonical form is
 *     `''`/`.` (i.e. targetRoot itself)
 *   - a deny-list (isProtected, case-folded) that blocks the new-schema
 *     typed memory dirs, the legacy memory dirs/files, and user-content
 *     files
 *   - a containment check (isInsideRoot) that refuses any path resolving
 *     outside — or equal to — the target project root (../escape, an
 *     absolute path)
 *   - an allowlist (OWNED_PREFIXES + OWNED_EXACT_FILES, derived from place.LAYOUT + the 0.1.x
 *     legacy dirs) that refuses anything the installer could never have placed
 *   - a real-path containment check that refuses a symlink/junction under
 *     targetRoot which resolves outside it (CWE-59)
 *
 * The canonicalization, lexical containment, and real-path containment
 * guards are NOT reimplemented here — they delegate to the shared
 * `src/safe-path.js` (the single tested source of truth for every module
 * that resolves a caller-influenced path against a project root).
 * `isInsideRoot`/`toCanonicalRel` are re-exported from safe-path below so
 * this module's public API is unchanged (safe-path's versions are
 * byte-identical to this module's originals). The real-path re-check calls
 * safe-path's NON-THROWING `isRealpathInsideRoot` and `continue`s on
 * `false` — it deliberately never calls the throwing `resolveInsideRoot`,
 * which would turn "skip one bad candidate" into "abort the whole prune".
 *
 * A guard violation is skipped, not thrown — a single bad candidate must
 * never abort the rest of the prune. Likewise a delete that throws
 * (EBUSY/EPERM on a locked file) is caught and the candidate is recorded in
 * `failed`, not thrown.
 *
 * Node built-ins only.
 *
 * Exported API:
 *   DENY_PREFIXES                - directory-prefix denylist (forward-slash,
 *                                   trailing-slash-terminated)
 *   DENY_FILES                   - exact-file denylist (forward-slash)
 *   isProtected(relPath)         - true if relPath is under a denied prefix
 *                                   or equals a denied file
 *   isInsideRoot(targetRoot, relPath)
 *                                 - true if relPath resolves STRICTLY inside
 *                                   targetRoot (root-equal is refused).
 *                                   Re-exported from src/safe-path.js.
 *   toCanonicalRel(targetRoot, relPath)
 *                                 - the single canonical (forward-slash,
 *                                   `..`-collapsed) relative form a candidate
 *                                   is checked and deleted under.
 *                                   Re-exported from src/safe-path.js.
 *   prune({ targetRoot, previouslyOwned, currentOwned })
 *                                 - deletes owned-and-removed files; returns
 *                                   { deleted, failed, refused } — arrays of
 *                                   forward-slash paths relative to
 *                                   targetRoot. A candidate that fails to
 *                                   delete (e.g. EBUSY/EPERM) lands in
 *                                   `failed`, not thrown — it never aborts
 *                                   the rest of the prune. `refused`
 *                                   lists candidates skipped by a guard
 *                                   (protected path, ancestor of one, a
 *                                   directory or directory link).
 *
 * Only REGULAR FILES (or links that do not resolve to a directory) are ever
 * deleted — via lstat + `fs.unlinkSync`; there is no recursive removal on
 * this path. A candidate that is a protected path OR an ancestor of one
 * (`.rea`, `.claude`, ...) is refused, as is any directory. After deleting,
 * skill directories under `.claude/skills/` / `.agents/skills/` left empty are
 * removed bottom-up via safe-path's non-recursive, link-refusing
 * `removeEmptyDirInsideRoot`, up to and including `skills/` but never the
 * `.claude/` / `.agents/` roots.
 */

const fs = require('node:fs');
const path = require('node:path');

const manifest = require('./manifest');
const safePath = require('./safe-path');
const { LAYOUT } = require('./place');

/**
 * Directory prefixes that are never eligible for deletion, no matter what
 * the manifest says. Every entry ends with a trailing slash
 * so prefix-matching cannot false-positive on a sibling like
 * `.rea/plans-backup.md` matching `.rea/plans/`.
 */
const DENY_PREFIXES = [
  '.rea/knowledge/',
  '.rea/decisions/',
  '.rea/sessions/',
  '.rea/plans/',
  '.rea/log/', // legacy (pre-typed-memory) log dir — user data
];

/** Exact files that are never eligible for deletion. */
const DENY_FILES = [
  '.rea/lessons.md', // legacy (pre-typed-memory) lessons file
  'CLAUDE.md',
  '.claude/settings.json',
];

/**
 * Returns true if `relPath` is under a denied directory prefix or equals a
 * denied file. Independent of the manifest — this guard is
 * checked before every unlink regardless of why the path was a candidate.
 *
 * The comparison is case-folded (both sides lowercased) so a
 * case-insensitive filesystem (Windows, default macOS) cannot be used to
 * spell around the deny-list (e.g. `claude.md` resolving to the same file
 * as `CLAUDE.md`). Case-folding can only ever cause an *extra* safe skip on
 * a case-sensitive filesystem — never a false negative.
 */
function isProtected(relPath) {
  const normalized = manifest.normalizeRelPath(relPath).replace(/\/+$/, '').toLowerCase();
  if (DENY_FILES.some((denyFile) => denyFile.toLowerCase() === normalized)) {
    return true;
  }
  const withTrailingSlash = `${normalized}/`;
  return DENY_PREFIXES.some((prefix) => withTrailingSlash.startsWith(prefix.toLowerCase()));
}

/**
 * True if `relPath` is a protected path OR a strict ancestor of one (e.g.
 * `.rea`, `.rea/log`, `.claude`) — deleting an ancestor would take protected
 * content with it.
 */
function isProtectedOrAncestor(relPath) {
  if (isProtected(relPath)) {
    return true;
  }
  const normalized = manifest.normalizeRelPath(relPath).replace(/\/+$/, '').toLowerCase();
  const prefix = `${normalized}/`;
  return (
    DENY_PREFIXES.some((p) => p.toLowerCase().startsWith(prefix)) ||
    DENY_FILES.some((f) => f.toLowerCase().startsWith(prefix))
  );
}

/**
 * Legacy 0.1.x placement dirs: the installer owned these before the skills
 * layout, so an upgrade must still prune what it placed there.
 */
const LEGACY_OWNED_PREFIXES = ['.claude/commands/', '.claude/agents/'];

const PACKAGE_ROOT = path.join(__dirname, '..');

/**
 * Directory prefixes the installer can ever own, derived from place.LAYOUT:
 * every recursive dest (each target's skills dir, which is tool-owned) plus
 * the legacy 0.1.x dirs. The `.rea/` scaffold READMEs live under the
 * deny-listed typed memory dirs and are never prunable, so `.rea/` needs no
 * entry here.
 */
const OWNED_PREFIXES = [
  ...LAYOUT.shared.dirs.filter((spec) => spec.recursive).map((spec) => `${spec.destDir}/`),
  ...Object.values(LAYOUT.targets).map((spec) => `${spec.destDir}/`),
  ...LEGACY_OWNED_PREFIXES,
];

/**
 * Exact files the installer can own in a flat shared dest such as `core/`.
 * A host may keep its own unrelated files in a dir of that name, so only the
 * file names this package ships there are ownable, never the whole dir.
 */
const OWNED_EXACT_FILES = new Set(
  LAYOUT.shared.dirs
    .filter((spec) => !spec.recursive)
    .flatMap((spec) => {
      const exclude = new Set(spec.exclude || []);
      return fs
        .readdirSync(path.join(PACKAGE_ROOT, spec.srcDir), { withFileTypes: true })
        .filter((entry) => entry.isFile() && !exclude.has(entry.name))
        .map((entry) => `${spec.destDir}/${entry.name}`);
    })
);

/**
 * True if `canonicalRel` is a file the installer can own. A manifest naming
 * anything else is hostile or corrupt: refused.
 */
function isInstallerOwnable(canonicalRel) {
  return (
    OWNED_EXACT_FILES.has(canonicalRel) ||
    OWNED_PREFIXES.some((prefix) => `${canonicalRel}/`.startsWith(prefix))
  );
}

function linkResolvesToDirectory(absPath) {
  try {
    return fs.statSync(absPath).isDirectory();
  } catch {
    return false; // dangling link: it is only a link entry, safe to unlink
  }
}

const SKILLS_ROOTS = ['.claude/skills', '.agents/skills'];

/**
 * After `deletedRel` was removed, removes each now-empty parent directory
 * bottom-up, stopping at the first non-empty/refused level, and never going
 * above a `skills/` root.
 */
function pruneEmptySkillDirs(targetRoot, deletedRel) {
  const skillsRoot = SKILLS_ROOTS.find((root) => deletedRel.startsWith(`${root}/`));
  if (!skillsRoot) {
    return;
  }
  let dir = path.posix.dirname(deletedRel);
  while (dir === skillsRoot || dir.startsWith(`${skillsRoot}/`)) {
    if (safePath.removeEmptyDirInsideRoot(targetRoot, dir) !== 'removed') {
      return;
    }
    dir = path.posix.dirname(dir);
  }
}

/**
 * Deletes files readev-tools previously owned but no longer owns.
 *
 * @param {object} args
 * @param {string} args.targetRoot - absolute path to the host project root.
 * @param {string[]} [args.previouslyOwned] - the PRE-RUN manifest's owned-set
 *   snapshot (forward-slash relative paths), captured in memory BEFORE
 *   placement — never a fresh disk/manifest read.
 * @param {string[]} [args.currentOwned] - the current template/owned set
 *   (forward-slash relative paths) after this run's placement.
 * @returns {{deleted: string[], failed: string[], refused: string[]}} `deleted` — the
 *   forward-slash relative paths actually deleted. `failed` — candidates
 *   that were eligible (passed every guard, existed on disk) but whose
 *   delete threw (e.g. a locked file); these are skipped, not thrown.
 */
function prune({ targetRoot, previouslyOwned = [], currentOwned = [] }) {
  const currentSet = new Set(currentOwned.map((relPath) => manifest.normalizeRelPath(relPath)));

  const candidates = new Set();
  for (const relPath of previouslyOwned) {
    const normalized = manifest.normalizeRelPath(relPath);
    if (!currentSet.has(normalized)) {
      candidates.add(normalized);
    }
  }

  const deleted = [];
  const failed = [];
  const refused = [];
  for (const relPath of candidates) {
    // Canonicalize ONCE. Every guard below, and the eventual delete target,
    // run against this SAME resolved form — never the raw candidate string —
    // so a non-canonical spelling (`x/../CLAUDE.md`, a redundant `./`, an
    // absolute path that still resolves inside root) cannot disagree with
    // what actually gets unlinked.
    const canonicalRel = safePath.toCanonicalRel(targetRoot, relPath);

    if (canonicalRel === '' || canonicalRel === '.') {
      continue; // root-equal candidate: never eligible (whole-project guard)
    }
    if (isProtectedOrAncestor(canonicalRel)) {
      refused.push(canonicalRel); // deny-list guard (incl. ancestors): refuse
      continue;
    }
    if (!safePath.isInsideRoot(targetRoot, canonicalRel)) {
      continue; // containment guard: refuse, do not unlink
    }

    if (!isInstallerOwnable(canonicalRel)) {
      refused.push(canonicalRel); // allowlist guard: never a path the installer could own
      continue;
    }

    const absPath = path.resolve(targetRoot, canonicalRel);
    let stat;
    try {
      stat = fs.lstatSync(absPath);
    } catch {
      continue; // nothing on disk to delete (lstat: a dangling link still counts)
    }

    // Lexical containment above only guards the *named* path; a symlink or
    // junction living under targetRoot can point outside it. Re-check via
    // realpath before the unlink — NON-THROWING: a bad candidate is skipped,
    // never aborts the prune (never the throwing safePath.resolveInsideRoot).
    if (!safePath.isRealpathInsideRoot(targetRoot, canonicalRel)) {
      continue;
    }

    // Regular files only. A real directory, or a link that resolves to a
    // directory (symlink/junction), is refused: unlinking a directory link
    // is not what a file manifest entry means, and a directory entry would
    // otherwise take its contents with it.
    if (stat.isDirectory() || (stat.isSymbolicLink() && linkResolvesToDirectory(absPath))) {
      refused.push(canonicalRel);
      continue;
    }

    try {
      fs.unlinkSync(absPath);
      deleted.push(canonicalRel);
    } catch {
      // e.g. EBUSY/EPERM on a locked file (realistic on Windows): skip this
      // one candidate, never abort the rest of the prune.
      failed.push(canonicalRel);
      continue;
    }
    pruneEmptySkillDirs(targetRoot, canonicalRel);
  }

  return { deleted, failed, refused };
}

module.exports = {
  DENY_PREFIXES,
  DENY_FILES,
  isProtected,
  // Re-exported from src/safe-path.js (byte-identical to this module's
  // former originals) so the public API is unchanged — test/prune.test.js
  // calls these directly off this module.
  isInsideRoot: safePath.isInsideRoot,
  toCanonicalRel: safePath.toCanonicalRel,
  prune,
};
