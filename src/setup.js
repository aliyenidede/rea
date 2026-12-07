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
 * prune + manifest only. GitHub/CI wiring lives in `/rea-init --full`
 * inside the AI coding tool, never in this CLI.
 *
 * Node built-ins only, plus the sibling modules listed above.
 *
 * Exported API:
 *   HOST_LAYOUT              - the host-layout descriptor this orchestrator
 *                               wires today ({ tool: 'claude' }). Adding a
 *                               new host tool is a data addition to
 *                               place.js's LAYOUT table plus this
 *                               descriptor — never a scattered layout
 *                               literal in this file.
 *   run(targetRoot, opts)    - opts: { sourceRoot =
 *                               path.resolve(__dirname, '..') }. Runs the
 *                               full setup pipeline against targetRoot,
 *                               reading source content from sourceRoot (the
 *                               readev-tools package root — defaults to this
 *                               package's own root so a normal CLI install
 *                               needs no override; tests inject a fixture
 *                               sourceRoot). Returns { placed, pruned,
 *                               failed } — placed is the
 *                               count of files owned by this run, pruned/
 *                               failed are prune()'s deleted/failed arrays.
 */

const path = require('node:path');

const manifest = require('./manifest.js');
const { place } = require('./place.js');
const { writeShims } = require('./shims.js');
const { prune } = require('./prune.js');

/**
 * The host-layout descriptor this orchestrator wires today. `tool` selects
 * the per-tool copy layout from place.js's LAYOUT table by name. Adding a
 * new host tool means adding a data entry to that table (and, eventually,
 * letting this descriptor vary) — not scattering a new layout literal
 * through this orchestrator.
 */
const HOST_LAYOUT = { tool: 'claude' };

/**
 * Runs the full setup pipeline against `targetRoot`: detect -> load the
 * pre-run manifest snapshot -> place -> shims -> prune (diffed against that
 * snapshot) -> save the new manifest last. See the module docstring for the
 * full order rationale.
 *
 * @param {string} targetRoot - the host project root to set up.
 * @param {object} [opts]
 * @param {string} [opts.sourceRoot] - the readev-tools package root containing
 *   `templates/` and `core/`. Defaults to this package's own root; tests
 *   inject a fixture tree here.
 * @returns {{placed: number, pruned: string[], failed: string[]}}
 */
function run(targetRoot, { sourceRoot = path.resolve(__dirname, '..') } = {}) {
  targetRoot = path.resolve(targetRoot);
  sourceRoot = path.resolve(sourceRoot);

  // 1. Load the PRE-RUN manifest into memory now, before any write below —
  // this snapshot is prune's diff basis, never a fresh disk re-read.
  const preRun = manifest.load(targetRoot);
  const previouslyOwned = manifest.listOwned(preRun);

  // 2. Build a FRESH manifest for this run and place into it.
  const current = manifest.createEmptyManifest();
  place(sourceRoot, targetRoot, current, HOST_LAYOUT.tool);

  // 3. Shims (AGENTS.md / CLAUDE.md managed blocks + the Gemini settings
  // merge) also record into the same fresh manifest.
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
  };
}

module.exports = {
  HOST_LAYOUT,
  run,
};
