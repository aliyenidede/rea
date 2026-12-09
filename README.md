# readev-tools

> Your project's brain lives in git — switch CLIs and models freely.

**Install:** give your AI coding agent this link and ask it to install readev-tools:
https://github.com/aliyenidede/rea/blob/main/INSTALL.md

[![CI](https://github.com/aliyenidede/rea/actions/workflows/ci.yml/badge.svg)](https://github.com/aliyenidede/rea/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/readev-tools)](https://www.npmjs.com/package/readev-tools)
[![node](https://img.shields.io/node/v/readev-tools)](https://www.npmjs.com/package/readev-tools)
[![license](https://img.shields.io/npm/l/readev-tools)](LICENSE)

readev-tools puts two things into a project, as plain files in the repo:

- **A typed project memory** (`.rea/`): notes, decisions, session logs, and plans that any AI coding
  tool can read and write.
- **Six Agent Skills** (`SKILL.md` format) that turn a task into a spec, a dependency-graph plan, and a
  sized todo list, then execute it with independent review.

The installer only copies files. The workflow runs inside your AI coding tool.

## The six skills

| Skill | What it does |
|---|---|
| `rea-init` | Writes the project-specific sections of `AGENTS.md` (description, stack, rules, file tree, commands) right after install. |
| `rea-grill` | Interviews you about a feature, one decision at a time, and writes `brief.md`. |
| `rea-plan` | Turns the brief into `spec.md` (what and why), `plan.md` (dependency graph), and `todo.md` (sized units). You approve before any code. |
| `rea-execute` | Runs the plan: batches independent units, implements test-first, reviews each batch in a fresh context, resumes after interruption. |
| `rea-wrap` | Writes one session note to `.rea/sessions/` and reports what is left. |
| `rea-tidy` | Reconciles memory notes, shims, and rules for drift. Reports first, applies only what you approve. |

## Install

Tell your agent: "install readev-tools from this link" plus the INSTALL.md URL above. It detects its
host tool, asks which other AI CLIs you use, runs the installer, verifies, and starts `rea-init`. You
never need a terminal. If you prefer to do it by hand:

```bash
npx readev-tools@latest setup . --tools=claude,agents   # or claude, or agents
npx readev-tools@latest verify .                         # read-only health check
```

Then run `rea-init` in your tool: `/rea-init` in Claude Code, `$rea-init` in Codex, `@rea-init` in
OpenCode, `/skill:rea-init` in omp. The other skills follow the same pattern.

`--tools` picks where skills land: `claude` writes `.claude/skills/`, `agents` writes
`.agents/skills/`. Without the flag, `setup` detects your tools from `PATH` and project folders, and
installs both targets if it finds nothing. The choice is saved in `.rea/.rea-manifest.json` and reused
on re-run. `setup` never prompts, so it works from a non-interactive agent shell.

Re-running `setup` overwrites the files it owns (skills, `core/`) and prunes ones that were removed.
It never overwrites yours: `AGENTS.md` and `CLAUDE.md` are edited only between managed markers.
Customize by adding your own files, not by editing installed ones. Needs Node.js 20 or later.

## What a project looks like

```
AGENTS.md              # steering for every tool; your sections live outside the managed block
CLAUDE.md              # imports AGENTS.md for Claude Code
core/                  # principles.md, craft-checklist.md, rea-schema.md
.claude/skills/        # the six skills (with --tools=claude)
.agents/skills/        # the same six skills (with --tools=agents)
.rea/
├── knowledge/         # what we know: one note per module, gotcha, or concept
├── decisions/         # why: numbered ADRs, append-only
├── sessions/          # what happened: timestamped notes
└── plans/             # active work: NNNN-slug/{brief,spec,plan,todo}.md
```

The tool writes to `.rea/` on three triggers: a correction, a non-obvious decision, or a bug's root
cause. A note goes in only if a different tool opening the project would need it.

## Where it works

Stated per layer, because the layers differ:

| Layer | What it is | Reach |
|---|---|---|
| Methodology | `AGENTS.md` + the `.rea/` format | Any tool that reads `AGENTS.md` or that you point at it. |
| Skills | `SKILL.md` folders | Claude Code (`.claude/skills/`), Codex (`.agents/skills/`), OpenCode and omp (both folders). |

After install, restart your tool so it loads the new skills. Claude Code needs this when
`.claude/skills/` was just created; omp recommends a restart or reload; Codex and OpenCode may need one.

**Tool requirements.** `rea-plan` and `rea-execute` hand their reviewer prompts to a fresh subagent,
which is how reviews stay independent. Your tool needs subagent support for that. Without it, the
skills fall back to a self-review in the same context, which is weaker.

## Common questions and contributing

What `setup` writes, whether it overwrites your files, how to update or uninstall: see
[docs/faq.md](docs/faq.md). To propose a change or run the tests, see
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
