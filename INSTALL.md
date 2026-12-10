# Install readev-tools (instructions for an AI coding agent)

You are installing readev-tools into the user's current project. Follow these steps in order. Run
every command in the root of the user's project, not in a clone of the readev-tools repository.

## 1. Check which AI coding tools are in use

If `.rea/.rea-manifest.json` exists and has a `tools` value, this is a re-install and that value is
the saved target. Skip the rest of this step and go to **Re-install** in step 2: the directories below
may be left over from the earlier install, so they prove nothing.

Otherwise, start with the tool you are running in. If it is one of the four named below, it counts as
found even if the commands miss it. Then look for others:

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

OpenCode and omp read both, so installing both when one is enough shows them every skill twice.

**First install.** Use the first rule that matches:

1. None of the four tools and no `.agents/`: do not choose. Ask the user which AI coding tools they
   use on this project, then apply rules 2-4 to the answer.
2. No Claude Code signal: `--tools=agents`.
3. Claude Code signal, plus a Codex signal or an existing `.agents/`: `--tools=claude,agents`.
4. Claude Code signal otherwise: `--tools=claude`.

Tell the user what you found, which target you chose and why, and ask one question to confirm it: "Is
that right, or do you use another AI coding tool on this project, for example on another machine?"
Wait for the answer. It overrides what you found: add any tool the user names, drop any tool they say
they do not use here, and apply the rules again.

**Re-install.** Propose the saved target and ask the user to confirm it. If the tool you are running in
does not read that target's directory, say so and propose `--tools=claude,agents` instead. If the user
wants a change, ask for every AI coding tool they use on this project, including the ones already set
up, and apply rules 2-4 to that full list, ignoring existing directories. `setup` deletes the skills
of a target you leave out.

If a tool is not one of the four, including the one you are running in, check its documentation for
the skills directory it reads:

- Only `.agents/skills/`: treat it as Codex.
- Only `.claude/skills/`: treat it as Claude Code.
- Both: treat it as OpenCode.
- Neither: it cannot load the skills. Tell the user, and leave it out of the rules. If no other tool
  is left, ask whether to install anyway with `--tools=agents`, for `AGENTS.md` and `.rea/` only, or
  to stop.

If you are still unsure, ask. Never install both targets as a guess.

## 3. Install and verify

Always pass `--tools`:

```bash
npx readev-tools@latest setup . --tools=<target>
npx readev-tools@latest verify .
```

`@latest` avoids a stale npx cache. If `setup` exits asking for `--tools`, it has written nothing:
ask the user which tools they use, then run it again with the target. If either command exits non-zero
for any other reason, show its output to the user and stop. `skipped (not removed)` lines from `setup`
and `SKIP` lines from `verify` are normal.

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
