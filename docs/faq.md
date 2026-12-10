# FAQ

Answers grounded in the actual installer code (`src/`) and the shipped templates (`templates/`),
not aspirational behavior. If something here ever drifts from the code, the code wins: file an
issue.

## What does `setup` write?

`npx readev-tools setup <project> [--tools=claude,agents]` runs a fixed, mechanical pipeline
(`src/setup.js`):

1. **Place**: copies the six skills from `templates/skills/` (each `SKILL.md` plus its
   `references/`) into `.claude/skills/` and/or `.agents/skills/`, depending on the chosen targets;
   copies the `core/` reference trio (`principles.md`, `craft-checklist.md`, `rea-schema.md`) into
   `core/`; and creates the `.rea/` typed-memory scaffold (`knowledge/`, `decisions/`, `sessions/`,
   `plans/`, each with a placeholder `README.md`, added only where the dir is missing or empty and
   never over real notes).
2. **Shims**: writes `AGENTS.md` and `CLAUDE.md` inside managed regions (see the next question).
3. **Prune**: deletes files a previous `setup` placed that the current run no longer owns, and
   removes skill directories that are left empty. Only paths under the installer's own skills dirs,
   shipped `core/` files and the retired 0.1.x `.claude/commands/` / `.claude/agents/` dirs are
   ever eligible.
4. **Manifest**: records every owned file and region, plus your `tools` choice, in
   `.rea/.rea-manifest.json`, which the next `setup` and `verify` read back.

Every write goes through `src/safe-path.js`'s containment guard, so a symlink or junction planted
under the target project can't redirect a write outside it.

## Which `--tools` value do I want?

- `claude`: `.claude/skills/`. Read by Claude Code, OpenCode, and omp.
- `agents`: `.agents/skills/`. Read by Codex, OpenCode, and omp.
- `claude,agents`: both. Use it when you run Claude Code and Codex on the same project.

OpenCode and omp read both folders, so installing both for them only loads every skill twice. Without
`--tools`, `setup` reuses the saved choice, else detects from `PATH` and project folders. If it
detects nothing, it writes nothing, exits 1 and asks for `--tools`; it does not pick a target for you.
An unattended run with no saved choice and no detected tool, such as a CI job, needs the flag. `setup`
never prompts.

`--tools` replaces the saved choice, and `setup` prunes the skills of a target you leave out. To add
Codex to a project set up for Claude Code, pass `--tools=claude,agents`, not `--tools=agents`.

## Does it overwrite my files?

- **Owned files**: everything under the skills dirs and the shipped `core/` files, are replaced with
  the current version on every `setup` run and pruned if retired. Don't hand-edit them; edit the
  source template and re-run `setup`, or your edits are overwritten.
- **The `.rea/` scaffold's placeholder `README.md`s** are written once, when a typed dir is first
  created (missing or empty). After that `setup` never touches the dir. These dirs are also
  permanently protected from pruning by `src/prune.js`'s deny-list.
- **Shimmed files**: `AGENTS.md` and `CLAUDE.md` are never overwritten wholesale. They are touched
  only inside the managed `readev-tools:start` ... `readev-tools:end` markers; everything outside
  (e.g. the project sections `rea-init` writes) is left alone. If a file has no markers yet, the
  managed block is appended. If the markers are ambiguous (one missing, or duplicated), `setup`
  refuses to touch that file rather than guess.
- Anything else in your project `setup` never looks at.

## What is `.rea/`, and should I commit it?

`.rea/` is the plain-file memory graph: `knowledge/` (one note per module or concept, updated in
place), `decisions/` (numbered ADRs, append-only), `sessions/` (timestamped work notes), `plans/`
(active `rea-plan` output), plus `.rea-manifest.json` (the installer's ownership record, not memory
content). The format is tool-agnostic (`core/rea-schema.md`); any AI tool reading `AGENTS.md` can
read and write the same notes.

Whether to commit it is your call. Some teams treat it like ADRs: durable, reviewable, checked in.
This repository gitignores its own `.rea/` as private working memory; that is this project's
choice, not a rule the installer enforces.

## How do I update, or re-run setup?

`npx readev-tools@latest setup <project>` again. It's the same command for the first install and every
update, and it is idempotent. It re-places owned files at the current version, prunes anything
retired since your last run, and leaves content outside the managed markers untouched. Restart your
tool afterwards so it reloads the skills.

## How do I uninstall or roll back?

There's no `uninstall` verb. `.rea/.rea-manifest.json` is the list of everything `setup` owns, so
removing it by hand means:

- delete `.claude/skills/rea-*`, `.agents/skills/rea-*`, and `core/` (keep any file of yours there);
- remove the managed block from `AGENTS.md` and `CLAUDE.md` (or delete those files if nothing else
  in them is yours);
- delete `.rea/` only if you don't want the memory; it holds your notes.

To roll back to an older version, pin it: `npx readev-tools@0.1.3 setup <project>`.

## Which tools does it work with?

Per layer:

- **Methodology** (`AGENTS.md` + `.rea/`): plain files. Any tool that reads `AGENTS.md`, or that you
  point at it, gets the same steering and memory.
- **Skills**: placed in `.claude/skills/` for Claude Code and in `.agents/skills/` for Codex.
  OpenCode and omp read both folders. A tool outside this list gets the methodology layer but not
  the skills.

Invocation differs per tool: `/rea-plan` in Claude Code, `$rea-plan` in Codex, `@rea-plan` in
OpenCode, `/skill:rea-plan` in omp. You can also just say "let's plan this" in plain language.

## Do I need subagent support?

For independent review, yes. `rea-plan` and `rea-execute` hand their reviewer prompts (under each
skill's `references/`) to a fresh subagent. A tool without subagents runs them in the same context as
a self-review, which is weaker.

## Is any code or data sent anywhere?

The installer (`bin/`, `src/`) has zero runtime dependencies and does local file I/O only: no
network calls, no telemetry. The skills run inside your own AI coding tool; that tool's model calls
and data handling apply as they would for any other prompt you run in it. readev-tools adds no
network surface of its own.

## Why run `rea-init` after `setup`?

`setup` is the mechanical layer: it places files but writes nothing specific to your project.
`rea-init` runs inside your AI tool and writes `AGENTS.md`'s project sections (description, tech
stack, architecture rules, file structure, commands) outside the managed markers. `rea-execute` reads
the test and lint commands from there. `rea-init` refuses to run until `setup` has placed its files.

When to run it depends on whether the project has code:

- **Existing code:** right away. An agent following `INSTALL.md` does it as the last step of the
  install. `rea-init` drafts the sections from the code, or audits them if `AGENTS.md` already has
  project content of its own.
- **New project, no code yet:** after `rea-grill`. With no code to read, `rea-init` asks you for the
  stack, the architecture rules and the commands, and the grill is where you work those out. The
  order is install, restart the tool, `rea-grill`, `rea-init`, `rea-plan`, `rea-execute`.

A project has no code yet when it holds no source file and no manifest file such as `package.json`.
A README, a LICENSE and the files `setup` writes do not count.

## What are the requirements?

Node.js 20 or later (`engines.node` in `package.json`). `npx` fetches and runs the installer on
demand; no separate install step.

## `verify` reports `SKIP` for CI. Is that a problem?

No. `npx readev-tools verify <project>` is a read-only health check (`src/verify.js`). Its `CI` check
always reports `skip`, whether or not workflows exist, because CI is optional and informational only.
`SKIP CI` in the output is expected on every run.
