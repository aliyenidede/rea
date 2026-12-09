# Install readev-tools (instructions for an AI coding agent)

You are installing readev-tools into the user's current project. Follow these steps in order. Run
every command in the root of the user's project, not in a clone of the readev-tools repository.

## 1. Check which AI coding tools are in use

Start with the tool you are running in. It counts as found even if the commands below miss it. Then
look for others:

```bash
for t in claude codex opencode omp; do command -v "$t" || true; done
ls -d .claude .codex .opencode .omp .agents 2>/dev/null || true
```

On Windows without a POSIX shell, use `Get-Command` and `Test-Path` for the same names.

A binary on PATH or a project directory is a signal for that tool: `claude` or `.claude/` for Claude
Code, `codex` or `.codex/` for Codex, `opencode` or `.opencode/` for OpenCode, `omp` or `.omp/` for
omp. An `.agents/` directory is a signal of its own.

## 2. Choose the `--tools` target and confirm it

Each target is one skills directory:

- `claude` installs to `.claude/skills/`, read by Claude Code, OpenCode and omp.
- `agents` installs to `.agents/skills/`, read by Codex, OpenCode and omp.

OpenCode and omp read both, so installing both when one is enough shows them every skill twice. Use
the first rule that matches:

1. Nothing found: do not choose. Ask the user which AI coding tools they use on this project, then
   apply rules 2-4 to the answer.
2. No Claude Code signal: `--tools=agents`.
3. Claude Code signal, plus a Codex signal or an existing `.agents/`: `--tools=claude,agents`.
4. Claude Code signal otherwise: `--tools=claude`.

Tell the user what you found, which target you chose and why, and ask one question to confirm it: "Is
that right, or do you use another AI coding tool on this project, for example on another machine?"
Wait for the answer. If it names another tool, count that tool as found and apply the rules again.
For a tool not listed above, check its documentation for which of the two directories it reads.

If you are still unsure, ask. Never install both targets as a guess.

## 3. Install and verify

Always pass `--tools`:

```bash
npx readev-tools@latest setup . --tools=<target>
npx readev-tools@latest verify .
```

`@latest` avoids a stale npx cache. If `setup` exits asking for `--tools`, it has written nothing:
ask the user which tools they use, then run it again with the target. If either command reports any
other problem, show it to the user and stop.

## 4. Finish: does the project have code yet?

Open the installed `.claude/skills/rea-init/SKILL.md` (or `.agents/skills/rea-init/SKILL.md` if you
installed only `agents`) and apply **The "no code yet" test** from its Step 1.

**No code yet.** Do not run rea-init, and do not start designing the project. Tell the user the
install is done and what to do next, in this order:

1. Restart the AI coding tool so the skills load.
2. Run `rea-grill` to think the idea through.
3. Run `rea-init` to write the project's sections of `AGENTS.md`.
4. Run `rea-plan`, then `rea-execute`.

**The project has code.** Follow that `rea-init/SKILL.md` now, from its beginning. Read the file
directly: in Claude Code, skills in a `.claude/skills/` created during the session are not loaded
until a restart, so you cannot invoke `rea-init` as a skill yet. When it is done, tell the user to
restart the tool so the skills load.

In both cases, also tell the user:

- How to run a skill, in the syntax of their tool: `/rea-grill` in Claude Code, `$rea-grill` in
  Codex, `@rea-grill` in OpenCode, `/skill:rea-grill` in omp. Other skills follow the same pattern.
- Restart: Claude Code needs it when `.claude/skills/` was just created. omp: a restart or reload is
  recommended. Codex and OpenCode: a restart may be needed.
- Reviews need a tool with subagents. Without them, review falls back to a weaker self-review.
