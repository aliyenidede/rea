'use strict';

/**
 * Install-target auto-detection, used only when `--tools` is absent and no
 * choice is saved in the manifest. A pure, read-only lookup: PATH entries and
 * `fs.existsSync` — no process spawning, no network.
 *
 * The no-duplicates rule (OpenCode and omp read both `.claude/skills` and
 * `.agents/skills`, so placing both would load every skill twice):
 *   - a Claude signal            -> `claude` (also serves OpenCode and omp)
 *   - plus a Codex signal or an existing `.agents/` -> add `agents`
 *   - no Claude signal, any other signal -> `agents`
 *   - no signal at all           -> both
 *
 * Signals: `claude` on PATH or `.claude/` in the host; `codex` on PATH or
 * `.codex/`; `opencode`/`omp` on PATH or `.opencode/`/`.omp/` (reads-both
 * tools); an `.agents/` directory.
 *
 * Exported API:
 *   detectTools(hostRoot, {env, platform, exists}) -> { tools, signals }
 *     No signal at all yields both targets with
 *     `signals: []` (the caller reports that as the default).
 */

const path = require('node:path');
const fs = require('node:fs');

const ALL_TOOLS = ['claude', 'agents'];

/**
 * True when executable `name` resolves in a PATH directory. Empty PATH
 * entries are skipped (they would otherwise resolve against the cwd). On
 * Windows the PATHEXT extensions are tried as well.
 */
function onPath(name, { env, platform, exists }) {
  const win = platform === 'win32';
  const pathVar = env.PATH !== undefined ? env.PATH : env.Path;
  if (!pathVar) {
    return false;
  }
  const exts = win
    ? ['', ...(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)]
    : [''];
  const delimiter = win ? ';' : ':';
  for (const dir of pathVar.split(delimiter)) {
    if (dir.trim() === '') {
      continue;
    }
    for (const ext of exts) {
      if (exists(path.join(dir, name + ext))) {
        return true;
      }
    }
  }
  return false;
}

function detectTools(hostRoot, opts = {}) {
  const env = opts.env || process.env;
  const platform = opts.platform || process.platform;
  const exists = opts.exists || fs.existsSync;
  const ctx = { env, platform, exists };
  const hasDir = (d) => exists(path.join(hostRoot, d));

  const claude = [];
  const codex = [];
  const other = [];
  if (onPath('claude', ctx)) claude.push('claude on PATH');
  if (hasDir('.claude')) claude.push('.claude/');
  if (onPath('codex', ctx)) codex.push('codex on PATH');
  if (hasDir('.codex')) codex.push('.codex/');
  for (const bin of ['opencode', 'omp']) {
    if (onPath(bin, ctx)) other.push(`${bin} on PATH`);
    if (hasDir(`.${bin}`)) other.push(`.${bin}/`);
  }
  const agentsDir = hasDir('.agents') ? ['.agents/'] : [];

  const signals = [...claude, ...codex, ...other, ...agentsDir];
  if (signals.length === 0) {
    return { tools: [...ALL_TOOLS], signals };
  }
  if (claude.length === 0) {
    return { tools: ['agents'], signals };
  }
  const tools = ['claude'];
  if (codex.length > 0 || agentsDir.length > 0) {
    tools.push('agents');
  }
  return { tools, signals };
}

module.exports = { detectTools };
