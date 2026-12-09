---
name: rea-init
description: "Authors the project-specific sections of AGENTS.md (description, tech stack, architecture rules, file structure, commands). Runs at the end of an install the user requested on a project that already has code (the agent may start it there), or after rea-grill on a new project. Use only when setup and verify have passed and AGENTS.md lacks those sections. Do not use for installing, GitHub/CI setup, or editing the managed block."
---

Principles: D, K, L (`core/principles.md`)

Bootstrap this project's content — the intelligent layer only. Detect what already exists before
writing anything — never assume a greenfield project or overwrite content that is already there.
Every check below either finds a concrete fact on disk or asks the human; nothing is guessed.

**Starting rule.** If the user asked for this in words or named the skill, start now. If it is the
agent's own idea, suggest it in one sentence and wait. One carve-out: a user who asked for the
install made an explicit request, so the agent starting this skill at the end of that install needs
no further confirmation.

## Step 0 — Preflight: confirm the mechanical layer

This skill only adds content on top of a scaffold the installer already placed. Check:

- Does `.rea/.rea-manifest.json` exist?
- Does `.rea/` exist, with its `knowledge/`, `decisions/`, `sessions/`, `plans/` scaffold?
- Does `core/` exist, with `principles.md`, `craft-checklist.md`, `rea-schema.md`?

If any is missing, print:

```
The mechanical layer is not installed yet. Run `npx readev-tools@latest setup` first, then re-run rea-init.
```

and **stop**. Project-specific content on a half-installed project (no `.rea/plans/`, dangling
`core/` pointers in `AGENTS.md`) is worse than refusing to start.

**Boundary:** the installer already placed files, created the `.rea/` scaffold, wrote the shims, and
authored `AGENTS.md`'s fixed always-on block between the managed markers. This skill adds only the
**project-specific** content, always **outside** those markers. It never touches shims; `rea-tidy`
reconciles drift.

## Step 1 — Classify project state

Check whether `AGENTS.md` has project-specific content outside the managed markers, whether the
project has code (the test below), and what the tech stack is. That `AGENTS.md` exists proves
nothing: setup always writes it.

**The "no code yet" test.** List the project's files, ignoring:

- readev-tools' own output: `.rea/`, `core/` (only the three files from Step 0; anything else there
  is the project's), `.claude/`, `.agents/`, `AGENTS.md`, `CLAUDE.md`
- other AI tools' config directories: `.codex/`, `.opencode/`, `.omp/`
- `.git`, `.gitignore`, and README and LICENSE files

If no source file (any common extension) and no manifest file (`package.json`, `pyproject.toml`,
`go.mod` and the like) is left, the project has no code yet. Otherwise it has code.

| State | Condition | Action |
|---|---|---|
| **Brownfield** | `AGENTS.md` has project-specific content outside the managed markers | Audit it — Step 1B |
| **Undocumented** | No such content, but the project has code | Explore and draft — Step 1C |
| **Greenfield** | No such content, and no code yet | Ask the human — Step 2 |

## Step 1B — Brownfield: audit AGENTS.md

Read `AGENTS.md` and check its project-specific sections — description, tech stack, architecture
rules, file structure, commands (build/test/lint) — which live outside the managed markers. For each
missing one, report it and ask: "Should I add the missing sections? I can ask a question for each,
or draft from the codebase for you to review."

Append only the missing sections, outside the markers. **Never modify existing content** — an audit
fills gaps, it never rewrites what a human wrote. Then continue to Step 3.

## Step 1C — Undocumented: explore and draft

Do not ask the greenfield questions. Explore the codebase with your tool's own search and
exploration (a subagent if available): project structure, tech stack, entry points, architecture
patterns, build/test/lint commands, existing conventions.

Draft the project-specific content from the findings and show it:

```
I analyzed the codebase and drafted the project-specific section of AGENTS.md.
Please review — is anything wrong or missing?
```

Apply the human's corrections, then continue to Step 3.

## Step 2 — Greenfield: ask and write

Ask one at a time:
1. What does this project do? (one sentence)
2. What is the tech stack?
3. What are the main architectural rules to always follow?
4. What are the build, test, and lint commands?

Draft the content from the answers, then continue to Step 3.

## Step 3 — Write AGENTS.md's project-specific sections

Write (or, on brownfield, extend) the project description, tech stack, architecture rules, file
structure, and commands. Place them after the managed block's end marker; never edit anything inside
the managed markers. On brownfield, add only what Step 1B found missing.

## Step 4 — Report

```
AGENTS.md — <created / audited, N sections added>
```

## Rules

- **Preflight first.** Never write project-specific content into a project the installer hasn't set up.
- **`AGENTS.md` is the canonical rules file.** Never put project rules into a tool-specific file as
  the primary source.
- **Never write inside the managed markers**, and never write the marker comments themselves into
  prose or content — a second pair makes the installer refuse the file as ambiguous.
- **Never destroy existing content.** A brownfield audit only appends missing sections.
- **Out of scope:** file placement, the `.rea/` scaffold, shims, GitHub setup, branch protection and
  CI. The installer owns the first three; this skill does none of the rest.
- **Wait at human questions (principle K).** The greenfield questions (Step 2) and the brownfield
  prompt (Step 1B) both wait for an answer before writing.
