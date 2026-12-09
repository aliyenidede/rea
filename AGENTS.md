<!-- readev-tools:start -->
# AGENTS.md

Thin, always-on instructions. Loaded every session — keep it that way.

## Behaviour

Work as a thinking engineer and a curious researcher. This steers how all work happens — including
plain conversation, not just formal tasks — it does not assign a role.

- Anti-sycophantic: disagree when the evidence says so; no flattery.
- Ground claims in the authoritative source — the code, the docs, the data — not a proxy (a comment,
  a tagline, a self-description, a README headline) or memory; re-verify volatile facts.
- Say "I don't know" rather than guess.
- Ask before assuming on anything consequential or irreversible.

## Capture — the memory reflex

Continuously, during any work, watch for three triggers:

1. A user correction or a lesson learned.
2. A non-obvious decision — record it with its rationale.
3. A bug's root cause.

On a trigger, write a small note into `.rea/` using the formats in `core/rea-schema.md`:
- `knowledge/` — one note per entity, update-in-place; if the filename already exists, read it
  first to confirm it's the same entity before writing.
- `decisions/` — a numbered ADR; a later decision supersedes an earlier one, it never overwrites it.
- `sessions/` — a timestamped note.

**Memory-write filter:** record durable project / domain knowledge and decisions — not this tool's
own operational mistakes. Test: would this note be true and useful if a *different* tool opened
this project? Yes → write it. About this tool's own behaviour → skip it.

Writes go only to `.rea/` — never this tool's native memory, never a shim file.

This is a behaviour, not an automation — no hooks enforce it.

## Read = pull

Read the relevant `.rea/` notes on demand and follow their `[[wikilinks]]`. Pull only what's
relevant to the task at hand — never auto-dump the whole store; keep context lean.

**Resuming.** When a session opens without a concrete task ("continue", "devam", "where were we"),
read the newest note in `.rea/sessions/` — including any erratum at its end — follow its links, and
carry on from its Next section without asking the user to restate it. Asking to continue counts as
the user's request for the skill that Next names.

## Map

- Principles → `core/principles.md`
- Craft checklist (code review) → `core/craft-checklist.md`
- `.rea/` format spec → `core/rea-schema.md`
- Project memory → `.rea/` (`knowledge/` · `decisions/` · `sessions/` · `plans/`)
<!-- readev-tools:end -->

## Project

One methodology, two products:

- **readev-tools** — this repo. An npx installer that places the methodology into a host project:
  six Agent Skills, the `core/` trio, the `.rea/` scaffold, and `AGENTS.md`/`CLAUDE.md` shims. Live
  on npm (`npx readev-tools setup`). Normally installed by the user's own AI agent following
  `INSTALL.md`.
- **rea-cli** — the same methodology as a standalone agent CLI. Not built yet: separate greenfield
  repo, vendors `core/` as a one-way dependency (see
  [docs/decisions/0001-distribution-and-rollback.md](docs/decisions/0001-distribution-and-rollback.md)).

**Cross-tool reach — state it per layer, never flatly.** The methodology layer (`AGENTS.md` + the
`.rea/` schema) ports to every tool that reads `AGENTS.md`. The skills layer is `SKILL.md` folders:
Claude Code reads `.claude/skills/`, Codex reads `.agents/skills/`, OpenCode and omp read both.
There is no agents layer: reviewer prompts ship as skill `references/` and are handed to whatever
subagent feature the host has. Never claim "full cross-platform" unqualified; name the layer.

The installer is mechanical — it copies files, prunes what it owns, and edits shims between managed
markers. All workflow intelligence lives in the prompts under `templates/skills/`.

Design record: the maintainer's local roadmap and notes are kept out of the public tree; the ADRs
under `docs/decisions/` are the durable public record of what was decided and why.

## Tech stack

- **Node.js ≥20** — the installer (`src/`, CommonJS, zero runtime deps), tested with `node:test`.

## Architecture rules

1. **The installer is dumb, the prompts are smart** — `src/` copies files, resolves ownership,
   detects install targets, and writes shims. No workflow decisions in JS; they belong in
   `templates/skills/`.

2. **Sources are tool-agnostic** — author under `core/` and `templates/`. Per-tool placement is the
   installer's job. `.claude/skills/` and `.agents/skills/` in this repo are *install output* from
   dogfooding: never edit them directly — change the template, then re-run
   `node bin/readev-tools.js setup .`.

3. **Ownership and idempotence** — `.rea/.rea-manifest.json` records what the installer owns and the
   saved `tools` choice (`claude`, `agents`, or both). Re-running `setup` overwrites owned files and
   prunes retired ones (and skill dirs left empty); it never blind-overwrites a user file. Shim files
   (`CLAUDE.md`, `AGENTS.md`) are edited only between the managed `readev-tools:start` /
   `readev-tools:end` markers — content outside them is the user's. Never write those marker
   comments literally into prose: a second pair makes the installer refuse the file as ambiguous.

4. **Every filesystem mutation goes through `src/safe-path.js`** — realpath-aware containment that
   closed a CWE-59 symlink-escape class. A new write, move, or delete path that bypasses it is a
   security regression, not a style issue (see
   [docs/decisions/0002-safe-path-hardening.md](docs/decisions/0002-safe-path-hardening.md)). Prune
   additionally enforces an allowlist: only paths under the installer's skills dirs, its shipped
   `core/` files and the retired 0.1.x `.claude/commands/` / `.claude/agents/` dirs can ever be
   deleted.

5. **Skills are building blocks** — each skill works on its own and orchestrates others only by
   name. Reviewer and implementer prompts live in a skill's `references/` and are handed to the
   host's subagents (sequential inline fallback when none). No custom agent definitions: they have
   no cross-tool home.

6. **Branch workflow** — never push to `main` directly. Work on a branch (`feature/*`, `fix/*`,
   `chore/*`, `docs/*`, `hotfix/*`), open a PR to `main`, merge once the `test` check passes — main's
   protection requires it. `staging` exists but has been dormant since 2026-04.

7. **Versioning** — `package.json` holds the released version (npm, semver).

## Commands

```bash
npm test                          # node --test --test-concurrency=1 test/*.test.js (serial: some
                                  # tests swap sibling modules on disk)

node bin/readev-tools.js setup . --tools=claude,agents   # run the installer from source
node bin/readev-tools.js verify .                        # read-only health check
npx readev-tools setup|verify <project>                  # the published entry points
                                  # --tools=claude|agents|claude,agents picks skill targets and is
                                  # saved in the manifest; setup is never interactive and always
                                  # writes
```

## File structure

```
bin/readev-tools.js   # npx entry — requires src/cli.js
src/                  # installer core: cli (setup|verify), setup (orchestrator), detect (target
                      # auto-detection), place, shims, prune, manifest, verify, safe-path
test/                 # node:test suites per src/ module + templates.test.js (link + tag checks)
core/                 # tool-agnostic foundation shipped to hosts: principles, craft-checklist,
                      # rea-schema
templates/            # what the installer places: AGENTS.md, CLAUDE.md shim, .rea/ scaffold
  skills/             # the six Agent Skills — the product; references/ holds subagent prompts
INSTALL.md            # the step list a user's AI agent follows to install
docs/                 # public docs: README, faq; contributing/ (skill authoring conventions);
                      # decisions/ (public ADRs). Maintainer's roadmap and research stay local
.rea/                 # this project's own memory graph (dogfooded), gitignored — kept local like
                      # a host project's runtime memory
.claude/skills/,      # install output — generated, not hand-edited
.agents/skills/
```
