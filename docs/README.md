# docs

Public documentation for readev-tools. Internal planning notes and this repo's own `.rea/` runtime
memory live outside the tracked tree. This directory is the adopter-facing entry point.

- **[faq.md](faq.md)**: what `setup` writes, whether it overwrites your files, what `.rea/` is and
  whether to commit it, how to update or uninstall, per-tool reach, data handling.
- **[../README.md](../README.md)**: the project front door: the six skills, install, the `.rea/` tree.
- **[../INSTALL.md](../INSTALL.md)**: the step list your AI agent follows to install.
- **[../CONTRIBUTING.md](../CONTRIBUTING.md)**: how to propose a change, run the tests, and the
  branch/PR workflow.
- **[contributing/skill-writer-patterns.md](contributing/skill-writer-patterns.md)**: conventions for
  authoring a skill or reference prompt in this repo.
- **[decisions/](decisions/)**: public architecture decision records:
  - [0001-distribution-and-rollback.md](decisions/0001-distribution-and-rollback.md): why
    `readev-tools` and the planned `rea-cli` are separate repos.
  - [0002-safe-path-hardening.md](decisions/0002-safe-path-hardening.md): the shared
    `src/safe-path.js` symlink-escape (CWE-59) guard every filesystem write routes through.
