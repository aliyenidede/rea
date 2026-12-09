# Install readev-tools (instructions for an AI coding agent)

You are installing readev-tools into the user's current project. Follow these steps in order.

## 1. Identify your host tool

Know which AI coding tool you are running in: Claude Code, Codex, OpenCode or omp.

## 2. Ask the user one question

Ask: "Do you also use other AI coding CLIs (Claude Code, Codex, OpenCode, omp) on this project?"

## 3. Map the answer to `--tools`

Skills install to `.claude/skills/` (`claude`) and/or `.agents/skills/` (`agents`). OpenCode and omp
also read `.claude/skills/`, so never install both when one is enough.

- Claude Code only (or with OpenCode/omp): `--tools=claude`
- Claude Code plus Codex, or the project already has `.agents/`: `--tools=claude,agents`
- No Claude Code, but Codex, OpenCode or omp: `--tools=agents`
- Unsure: `--tools=claude,agents`

Tell the user which target you chose and why.

## 4. Install and verify

```bash
npx readev-tools@latest setup . --tools=<choice>
npx readev-tools@latest verify .
```

`@latest` avoids a stale npx cache. If `verify` reports problems, show them to the user and stop.

## 5. Run rea-init

Read `.claude/skills/rea-init/SKILL.md` (or `.agents/skills/rea-init/SKILL.md` if you installed only
`agents`) and follow it. In Claude Code, skills in a freshly created `.claude/skills/` are not loaded
in the current session, so you cannot invoke `rea-init` as a skill yet; reading the file directly
works.

## 6. Tell the user how to use it

- Invocation: `/rea-init` in Claude Code, `$rea-init` in Codex, `@rea-init` in OpenCode,
  `/skill:rea-init` in omp. Other skills follow the same pattern.
- Restart: restart the tool so the skills load. Claude Code needs it when `.claude/skills/` was just
  created. omp: a restart or reload is recommended. Codex and OpenCode: a restart may be needed.
- Reviews need a tool with subagents. Without them, review falls back to a weaker self-review.
