'use strict';

/**
 * src/setup.js — setup orchestrator
 *
 * Wires the mechanical placement pipeline (manifest -> place -> shims ->
 * prune -> manifest) into a single `run(targetRoot, opts)` call: this is the
 * only module that knows the ORDER those pieces run in. Each piece
 * (src/place.js, src/shims.js, src/prune.js, src/manifest.js) stays a small,
 * standalone, pure-IO module; this file adds no placement/shim/deletion
 * logic of its own.
 *
 * Orchestration order (see the inline comments in run() for why):
 *   1. load the PRE-RUN manifest into memory (captured before any write)
 *   2. place   (into a FRESH in-memory manifest for this run)
 *   3. shims
 *   4. prune   (diffs the pre-run snapshot vs this run's owned set — never a
 *               fresh disk re-read)
 *   5. save the fresh manifest LAST — a terminal, all-or-nothing commit. A
 *      crash before this step leaves the OLD manifest on disk, so a retry
 *      keeps the correct previously-owned basis.
 *
 * The installer never touches GitHub or CI; setup is the mechanical placement + shims +
 * prune + manifest only.
 *
 * Node built-ins only, plus the sibling modules listed above.
 *
 * Exported API:
 *   resolveTools({flag, saved, detected}) - flag > saved > detected; returns
 *                               { tools, reason }, or throws asking for
 *                               `--tools` when none of them names a target.
 *                               Adding a host tool is a data addition to
 *                               place.js's LAYOUT.targets and manifest.VALID_TOOLS.
 *   run(targetRoot, opts)    - opts: { tools, sourceRoot =
 *                               path.resolve(__dirname, '..') }. Runs the
 *                               full setup pipeline against targetRoot,
 *                               reading source content from sourceRoot (the
 *                               readev-tools package root — defaults to this
 *                               package's own root so a normal CLI install
 *                               needs no override; tests inject a fixture
 *                               sourceRoot). Returns { placed, pruned,
 *                               failed, refused, tools, reason } — placed is the
 *                               count of files owned by this run, pruned/
 *                               failed/refused are prune()'s deleted/failed/refused arrays.
 */

const path = require('node:path');

const manifest = require('./manifest.js');
const { place } = require('./place.js');
const { writeShims } = require('./shims.js');
const { prune } = require('./prune.js');
const { detectTools } = require('./detect.js');

/**
 * Resolves which targets this run installs into. Precedence: the `--tools`
 * flag, then the choice saved in the manifest, then `detected` ({tools,
 * signals}, from detect.js). Both the flag and the saved value are validated
 * against the allowlist (throws on an unknown value). Never reads stdin or
 * prompts, and never guesses: with no flag, no saved choice and no detected
 * signal it throws an error asking for `--tools`.
 *
 * @param {{flag?: string[], saved?: string[], detected?: {tools: string[], signals: string[]}}} sources
 * @returns {{tools: string[], reason: string}} reason is `flag`, `saved` or
 *   `detected: <signals>`.
 */
function resolveTools({ flag, saved, detected } = {}) {
  if (flag !== undefined) {
    return { tools: manifest.validateTools(flag), reason: 'flag' };
  }
  if (saved !== undefined) {
    return { tools: manifest.validateTools(saved), reason: 'saved' };
  }
  if (detected && detected.signals && detected.signals.length > 0) {
    return {
      tools: manifest.validateTools(detected.tools),
      reason: `detected: ${detected.signals.join(', ')}`,
    };
  }
  throw new Error(
    'No install target: no saved choice and no AI coding tool detected. Pass ' +
      '--tools=claude (.claude/skills), --tools=agents (.agents/skills) or --tools=claude,agents (both).'
  );
}

/**
 * Runs the full setup pipeline against `targetRoot`: load the pre-run
 * manifest snapshot -> place -> shims -> prune (diffed against that
 * snapshot) -> save the new manifest last. See the module docstring for the
 * full order rationale.
 *
 * @param {string} targetRoot - the host project root to set up.
 * @param {object} [opts]
 * @param {string[]} [opts.tools] - the `--tools` choice (validated); when
 *   omitted the saved manifest choice, else detection, is used (throws when
 *   detection finds nothing).
 * @param {Function} [opts.detect] - `(hostRoot) => {tools, signals}`; only
 *   consulted when there is neither a flag nor a saved choice. Injectable so
 *   tests never depend on the real PATH.
 * @param {string} [opts.sourceRoot] - the readev-tools package root containing
 *   `templates/` and `core/`. Defaults to this package's own root; tests
 *   inject a fixture tree here.
 * @returns {{placed: number, pruned: string[], failed: string[], refused: string[], tools: string[], reason: string}}
 *   `refused` are prune candidates skipped by a guard; `tools`/`reason` are the
 *   resolved targets and why (printed by the CLI report, not here).
 */
function run(targetRoot, { sourceRoot = path.resolve(__dirname, '..'), tools, detect = detectTools } = {}) {
  targetRoot = path.resolve(targetRoot);
  sourceRoot = path.resolve(sourceRoot);

  // 1. Load the PRE-RUN manifest into memory now, before any write below —
  // this snapshot is prune's diff basis, never a fresh disk re-read.
  const preRun = manifest.load(targetRoot, { lenientTools: true });
  const previouslyOwned = manifest.listOwned(preRun);

  // An invalid saved `tools` must not block a `--tools` repair; without the
  // flag it is a clean error (nothing placed yet).
  if (preRun.invalidToolsError !== undefined) {
    if (tools === undefined) {
      throw new Error(`The saved tools choice is invalid. ${preRun.invalidToolsError} Pass --tools=<${manifest.VALID_TOOLS.join(',')}> to replace it.`);
    }
    console.warn('readev-tools setup: the saved tools choice was invalid and has been replaced by --tools');
  }

  // Resolve (and validate) the targets BEFORE any write, so an invalid
  // choice places nothing.
  const needsDetect = tools === undefined && preRun.tools === undefined;
  const resolved = resolveTools({
    flag: tools,
    saved: preRun.tools,
    detected: needsDetect ? detect(targetRoot) : undefined,
  });

  // Everything above only reads. From here on files are written, so a failure
  // may leave a partial install; the old manifest stays on disk until step 5,
  // which is what makes a plain re-run safe.
  try {
    return writeInstall(sourceRoot, targetRoot, resolved, previouslyOwned);
  } catch (err) {
    err.message =
      `${err.message} — some files may already have been written; the previous manifest is ` +
      'unchanged, so re-run setup once the cause is fixed.';
    throw err;
  }
}

/** Steps 2-5 of run(): the writing half of the pipeline. */
function writeInstall(sourceRoot, targetRoot, resolved, previouslyOwned) {
  // 2. Build a FRESH manifest for this run and place into it.
  const current = manifest.createEmptyManifest();
  current.tools = resolved.tools;
  place(sourceRoot, targetRoot, current, resolved.tools);

  // 3. Shims (AGENTS.md / CLAUDE.md managed blocks) also record into the
  // same fresh manifest.
  writeShims(sourceRoot, targetRoot, current);

  const currentOwned = manifest.listOwned(current);

  // 4. Prune: diff the pre-run snapshot against this run's owned set.
  const pruneResult = prune({ targetRoot, previouslyOwned, currentOwned });

  // A file whose delete threw (e.g. a locked file on Windows) is obsolete
  // but still present on disk — and it is NOT in `current` (this run's fresh owned set), since it is no
  // longer part of the placed/shimmed content. If we saved `current` as-is,
  // that path would drop out of the manifest's ownedFiles entirely, so the
  // next run's `previouslyOwned` would never include it again and prune
  // would never retry deleting it — it would be silently orphaned forever.
  // Re-record it as owned so it stays a prune candidate on the next run.
  for (const relPath of pruneResult.failed) {
    manifest.recordOwned(current, relPath);
  }

  // 5. Save LAST — a terminal, all-or-nothing commit. A crash before this
  // point leaves the OLD manifest on disk, so a retry still diffs against
  // the correct previously-owned basis.
  manifest.save(targetRoot, current);

  if (pruneResult.failed.length > 0) {
    console.warn(
      `readev-tools setup: could not remove ${pruneResult.failed.length} obsolete file(s): ` +
        pruneResult.failed.join(', ')
    );
  }

  return {
    placed: currentOwned.length,
    pruned: pruneResult.deleted,
    failed: pruneResult.failed,
    refused: pruneResult.refused,
    tools: resolved.tools,
    reason: resolved.reason,
  };
}

module.exports = {
  resolveTools,
  run,
};
