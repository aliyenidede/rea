# templates/

`templates/` holds the install artifacts that the `readev-tools` installer places into a **host
project**: `AGENTS.md`, the per-tool shims under `shims/`, the `.rea/` scaffold, and the six Agent
Skills under `skills/`. These files are not consumed here; they are the source the installer copies
(and merges, for shim files) outward. See [`skills/README.md`](skills/README.md) for the skill
layout.
