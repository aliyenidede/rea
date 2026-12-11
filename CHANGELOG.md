# Changelog

All notable changes to `readev-tools` are documented in this file. The format follows
[Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and this project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.3.0] - 2026-12-11

### Changed

- **Behaviour change:** `setup` no longer installs both targets when it has nothing to go on. With no
  `--tools`, no saved choice and no detected AI coding tool, it writes nothing, exits 1 and asks for
  `--tools`. This affects unattended runs on a machine with no detected tool, such as CI: add
  `--tools=claude`, `--tools=agents` or `--tools=claude,agents` to the command. Runs with the flag, a
  saved choice or a detected tool work as before.
- `INSTALL.md` is rewritten. The agent checks which AI coding tools are in use, picks the `--tools`
  target by a written rule, says why and asks the user to confirm; when unsure it asks instead of
  installing both. A re-install proposes the saved target, and a change is applied to the full list
  of tools so that no tool still in use loses its skills.
- `INSTALL.md` ends differently for a new project. With no code yet, the agent stops after `verify`
  and gives the user the order: restart the tool, then `rea-grill`, `rea-init`, `rea-plan` and
  `rea-execute`. With existing code, the install still ends with `rea-init`.
- `rea-execute` reviews each batch with one combined reviewer by default: spec, craft, tests, bugs and
  a security checklist in one read of the diff. A separate security scan joins when the batch touches
  the filesystem, auth or input parsing. The four-reviewer flow is still there: ask for a thorough
  review. Consecutive units that share files can now run as one batch and share one review.
- `rea-execute` no longer starts a subagent to group units into batches when only one unit is ready to
  run. That unit is its own batch, shown as `Batch 1 (single)`. With two or more units the subagent
  still runs.
- The plan review in `rea-plan` now also reads `brief.md` and `spec.md`; before, it got only `plan.md`
  and `todo.md`. It reports a spec that drops or contradicts a decision you made in the brief, an item
  in scope that no unit builds, and a unit that does something out of scope. Corrections after the
  review can now change `spec.md` too, but never `brief.md`.
- `rea-plan` records every decision made during planning in the `## Decisions` table of `spec.md`, not
  only when there are two or more. A new `Decided by` column says `user` (you stated or explicitly
  confirmed it) or `agent` (everything else). A `user` decision wins over the brief. An `agent`
  decision that contradicts the brief is reported to you. In a spec without the column, every row
  counts as `agent`.
- `rea-grill` asks only about decisions that are still open. It no longer insists on at least two
  questions when the request is already clear. It proposes design alternatives only when the approach
  is open. If nothing is open, it says so and writes the brief, which you still approve.
- `rea-execute` gives each reviewer its role and output format in its own task, not in a context shared by
  several subagents, where one role could leak into another review. A report in another reviewer's format
  counts as a review that did not run, and it runs again.
- `rea-wrap` is rewritten around one goal: a new session can continue the right work from the note. It
  reads your messages again and keeps what you decided, with your own words, apart from what the agent
  only proposed or you only nodded through. The note also lists the state of every open item, including work outside a plan, what
  did not work, and one next step with whether you approved it. Older notes that name an outdated next
  step are marked. It still writes only under `.rea/` and never commits.

### Removed

- The step near the end of `rea-execute` that looked for recurring patterns in the run and suggested
  new skills.
- Leftover notes about earlier versions in the skills and `core/` files, including a reference to a
  document that is not in the package. The `.rea/` format is unchanged.

### Fixed

- `rea-init` treated every project as already documented, because it checked whether `AGENTS.md`
  exists and `setup` always writes that file. It now checks for project content outside the managed
  markers, then for code, so new projects and projects with undocumented code get their own path.
- `rea-execute` marked a unit left over from an interrupted run as done as soon as it had a commit. It
  now reviews the unit first.
- The plan check in `rea-plan` assumed a monorepo with `packages/` and `apps/` directories and could
  report correctly placed files as errors in other projects. It now judges file placement by your
  project's own rules and directories.
- `rea-tidy` said that `npx readev-tools verify` checks GitHub configuration and branch protection. It
  does not; the skill now lists what `verify` reports.
- `setup --full` is still rejected, but its message no longer points to `/rea-init --full`, which 0.2.0
  removed.

## [0.2.0] - 2026-12-09

Most of the old slash-command and agent surface duplicated what AI CLIs now ship built in. This
release keeps what they do not have: the typed `.rea/` project memory and the spec, plan and todo
dependency graph in plain repo files. That core now ships as portable Agent Skills (`SKILL.md`).

### Added

- Six Agent Skills (`rea-init`, `rea-grill`, `rea-plan`, `rea-execute`, `rea-wrap`, `rea-tidy`),
  placed into `.claude/skills/` and/or `.agents/skills/`. Claude Code reads the first; Codex reads
  the second; OpenCode and omp read both.
- `setup --tools=claude|agents|claude,agents` picks the install targets. The choice is saved in the
  manifest and reused on later runs; deselecting a target prunes its skills. `--tools` also
  repairs an invalid saved choice.
- Target detection when neither `--tools` nor a saved choice exists: `setup` looks for the `claude`,
  `codex`, `opencode` and `omp` binaries on `PATH` and for `.claude/`, `.codex/`, `.opencode/` and
  `.omp/` in the project. If nothing is found it installs both targets. `setup` never prompts.
- `INSTALL.md`: a short guide an AI agent can follow from a GitHub link to install, verify and
  start `rea-init`, so the user does not need a terminal.
- `verify` checks the skills layout, including each skill's `references/` files.
- `setup` and `verify` print the targets they used and any paths they refused.

### Changed

- `rea-init` runs the quick tier only.
- The skills hand the reviewer and worker prompts kept in each skill's `references/` to the host's
  subagents. A host without subagents follows them inline, and the skill says the self-review is
  weaker than an independent one.
- `setup` owns only the exact `core/` files it ships, not the whole `core/` directory.

### Removed

**Breaking.**

- The nine slash commands are replaced by the six skills above. `rea-ship`, `rea-fix` and
  `rea-write-skill` are dropped.
- All custom agent definitions, including `debugger`, `explorer` and `skill-writer`. The reviewer,
  scanner, implementer, dispatcher and plan-validator prompts now live in the owning skill's
  `references/`.
- The `migrate` verb and the `--dry-run` flag, with the 0.7.x `rea-dev` migration code behind them.
- The `.gemini/settings.json` shim. Gemini CLI users point their tool at `AGENTS.md` themselves.
- The Python `rea-dev` PyPI shim.
- The `rea-init --full` tier.

### Security

- Prune deletes only regular files under installer-owned prefixes or exact shipped `core/` files.
  It refuses directories, symlinks, protected paths and their ancestors.
- The manifest temp file is contained against symlink planting, and is removed if a save fails.
- The manifest shape is validated before any write.
- Empty skill directories are removed non-recursively, through the same path-containment checks.

### Upgrading from 0.1.x

Re-run `npx readev-tools@latest setup .` in the project, then restart your AI tool so it loads the
skills. Setup prunes the old command and agent files it placed in `.claude/commands/` and
`.claude/agents/`. The empty directories stay, and so does any file of your own in them; delete
those by hand if you want them gone. Slash commands such as `/rea-ship` no longer exist.

## [0.1.3] - 2026-07-26

### Added

- `readev-tools --help` / `-h` and `readev-tools --version` — print the usage and the package
  version to stdout and exit 0. Both short-circuit before the unknown-option check and verb dispatch.
- Contributor and transparency scaffolding: `CONTRIBUTING.md`, `SECURITY.md` (private vulnerability
  reporting), `CODE_OF_CONDUCT.md`, GitHub issue/PR templates, `.editorconfig`, and a user-facing
  `docs/` entry point (`docs/README.md` index + `docs/faq.md`).

### Removed

- `setup --full` — the flag looked like it mirrored the `/rea-init --full` slash command but never
  did CI/branch-protection work; it only changed what `setup` printed. The CLI now rejects `--full`
  with usage plus a one-line pointer to `/rea-init --full` inside the AI tool.

### Security

- The `claude-review` GitHub Actions workflow now runs only when the comment author is trusted
  (`OWNER`/`MEMBER`/`COLLABORATOR`), so an arbitrary public commenter can no longer trigger the paid,
  write-scoped action.

### Changed

- README front door: the command and agent tables now match the shipped set (nine commands, eleven
  agents), badges are dynamic and clickable, and a name-map plus learn-more links were added.
  `package.json` and `pyproject.toml` `keywords` were aligned to one discovery vocabulary.

## [0.1.2] - 2026-07-25

### Fixed

- `/rea-write-skill` was installed into host projects but its `skill-writer` agent was never
  shipped with it, leaving the command dead for every user of the published package. `src/place.js`
  no longer excludes `skill-writer.md`, so it ships and becomes manifest-owned like every other
  agent.

### Added

- `skill-writer` now detects source vs. host mode. In host mode it derives the agent/command
  directories from `.rea/.rea-manifest.json`'s `ownedFiles` instead of a hardcoded tool folder, so
  it works for any installed tool, not just `.claude/`.
- Three refusal gates on `skill-writer`: a missing or unreadable manifest, a name a later `setup`
  would overwrite (manifest-owned), and a name the one-time legacy bridge would delete (retired
  stem+type collision). Each refusal names `npx readev-tools setup` as the fix.

### Changed

- `rea-write-skill` orchestration aligned to the two-mode (source/host) agent.

## [0.1.1] - 2026-07-24

### Fixed

- `setup <target> --dry-run` performed a full, silent install instead of a preview — `--dry-run` is
  `migrate`'s flag, but the CLI's flag table was global and the `setup` handler ignored it. The CLI
  now refuses `--dry-run` for every verb except `migrate`, before any handler runs.
- `setup` printed nothing on success or failure. It now reports placed/pruned/failed counts and
  names every pruned path, so a run's outcome is visible without re-running `verify`.
- `verify` reported a shim as intact even when it had two marker pairs — a state the installer
  itself treats as ambiguous and refuses to write to. `verify` now counts markers the same way
  `shims.js` does and fails, reporting both counts, when a shim is ambiguous.

### Changed

- CLI usage text is now per-verb, so a flag's scope (e.g. `--dry-run` belonging only to `migrate`)
  is visible without reading the source.

## [0.1.0] - 2026-07-24

### Added

- `npx readev-tools setup <project>` — installs the nine slash commands, review agents, the
  `core/` trio (`principles.md`, `craft-checklist.md`, `rea-schema.md`), the `.rea/` memory scaffold,
  and per-tool shims (`AGENTS.md`, `CLAUDE.md`, `.gemini/settings.json`) into a host project.
- `verify` and `migrate` verbs alongside `setup`, plus an ownership manifest
  (`.rea/.rea-manifest.json`) that tracks installer-owned files for safe re-run and pruning.

### Changed

- Supersedes the `rea-dev` PyPI Python CLI as the project's distribution channel; `rea-dev` is now
  frozen at 0.7.2 as a deprecation notice.

[Unreleased]: https://github.com/aliyenidede/rea/compare/readev-tools-v0.3.0...HEAD
[0.3.0]: https://github.com/aliyenidede/rea/compare/readev-tools-v0.2.0...readev-tools-v0.3.0
[0.2.0]: https://github.com/aliyenidede/rea/compare/readev-tools-v0.1.3...readev-tools-v0.2.0
[0.1.3]: https://github.com/aliyenidede/rea/compare/readev-tools-v0.1.2...readev-tools-v0.1.3
[0.1.2]: https://github.com/aliyenidede/rea/compare/readev-tools-v0.1.1...readev-tools-v0.1.2
[0.1.1]: https://github.com/aliyenidede/rea/compare/readev-tools-v0.1.0...readev-tools-v0.1.1
[0.1.0]: https://github.com/aliyenidede/rea/releases/tag/readev-tools-v0.1.0
