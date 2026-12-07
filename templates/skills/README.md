# templates/skills/

`templates/skills/` holds the product: six Agent Skills (`rea-grill`, `rea-plan`, `rea-execute`,
`rea-wrap`, `rea-tidy`, `rea-init`), authored tool-agnostic in the
[agentskills.io](https://agentskills.io) format. The installer places this tree into each host
tool's skills folder (e.g. `.claude/skills/`), recursively, and records every placed file in the
ownership manifest.

A skill directory contains:

- `SKILL.md` — required. `name`/`description` frontmatter (`name` equals the directory name), then
  the workflow body. Kept under 500 lines.
- `references/` — optional. Prompts and supporting files the skill loads on demand. The prompts in
  `rea-execute/references/` and `rea-plan/references/` are handed to a fresh subagent; each must
  work standalone.

This README is maintainer-facing and is not placed into host projects.
