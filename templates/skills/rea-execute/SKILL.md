---
name: rea-execute
description: "Executes the active plan in .rea/plans/: computes the frontier, dispatches units in batches, implements with TDD, runs fresh-context review, and records Status in todo.md. Use only when the user asks to execute, build, or run a plan. Do not use for planning, one-off fixes, or shipping."
---

Principles: D, E, G, I, C

Execute the active plan using the frontier-driven implementation loop with parallel dispatch.

**Subagent hand-offs.** Every prompt under `references/` is handed off the same way: give
`references/<file>.md` to a fresh subagent as its instructions; if your tool has none, follow it
yourself. This skill never assumes a particular tool's subagent API.

## Step 0 — Find the active plan and resume

**First, check how this was invoked.** If the user asked to execute/build/run the plan in words (in
any language) or named or slash-invoked this skill, start immediately with no confirmation. If it is
only your own idea, do not start: suggest it in one sentence and wait.

Scan `.rea/plans/*/todo.md` for any unit whose `Status:` is `todo`, `in-progress`, or `blocked`. If
more than one plan directory has open units, ask the human which one to run. If none do, report:

```
No active plan found. Run rea-grill then rea-plan first.
```

Stop here.

Otherwise report:

```
Active plan: .rea/plans/<folder>/
```

**Resume — re-verify `in-progress` units first.** For any unit whose `Status:` is `in-progress`
(left over from a session that did not finish cleanly), re-verify before anything else: check
whether a commit already exists that satisfies the unit's `Done when:` (inspect the git log for the
unit's `Files:`). If none does → reset `Status: todo` so the unit re-enters the frontier. If one
does → its review may never have run. Treat all such units as one batch: use the parent of their
earliest commit as `pre-batch-sha`, run Step 4b, and set `Status: done` for the units that clear it.
This check always runs first — it is a no-op on a fresh run where nothing is `in-progress`, per
`core/rea-schema.md`.

**Only this skill writes `Status:` into `todo.md`.** The implementer never touches `todo.md` — it
only reports a status back to this skill, which records it.

## Step 1 — Load context

Read:
- `.rea/plans/<folder>/plan.md` — the dependency graph (`Unit` / `Title` / `Depends on`)
- `.rea/plans/<folder>/todo.md` — per-unit detail (`Files:`, `Done when:`, `Size:`, `Status:`)
- `.rea/plans/<folder>/spec.md` — requirements and constraints, if present
- `AGENTS.md` — project rules, including the project's test and lint commands
- Any `.rea/knowledge/` notes linked from the plan

## Step 2 — Compute the frontier

Per `core/rea-schema.md`: the **frontier** is every unit with `Status: todo` whose every unit listed
in its `plan.md` `Depends on` has `Status: done`. Compute this directly by reading `todo.md`'s
`### U<n>` `Status:` fields together with `plan.md`'s `Depends on` column.

There is no scalar `NEXT:` pointer to scan for — that mechanism is retired. The frontier is always
recomputed from the per-unit `Status:` fields, never read from a leftover pointer.

> **Override note:** target-state §5.4 step 2 describes computing the frontier "via dispatcher."
> This skill overrides that: frontier eligibility is deterministic filtering with no judgment call
> in it, so this skill computes the frontier itself and hands the resulting unit-set to
> the dispatcher for physical file-conflict grouping only — the dispatcher does not recompute
> eligibility.

If the frontier is empty and no unit is `blocked`, every unit is done. Which step comes next depends
on whether this run actually did anything:
- **If any unit's `Status` became `done` during this run** — either by completing a batch in Step 4,
  or via Step 0's resume re-verification of a stale `in-progress` unit to `done` — route to **Step 6**:
  the outer full-suite gate has not run yet for the work this run just did, matching the Step 5
  loop-exit condition below. This is the crash-resume case: the last batch committed but the outer gate
  never ran, so it must run once before finishing.
- **If no unit executed in this run** (this is the very first frontier computation this run made, and
  it is already empty — every unit was already `Status: done` before this run started), skip ahead to
  **Step 8**: this is a genuinely already-complete plan with nothing new to gate.

If the frontier is empty but one or more units are `blocked`, stop and report the blocked units to
the human. Nothing else can proceed until they are resolved.

## Step 3 — Dispatch planning

Give `references/dispatcher.md` to a fresh subagent as its instructions (if your tool has none,
follow it yourself), with:
- The computed frontier (the list of eligible unit ids)
- The `todo.md` path

The dispatcher groups the frontier's units into parallel / sequential / safe-sequential batches by
physical file conflict — it treats the frontier as given and does not re-derive eligibility.

Show the batch plan to the human (informational — no approval needed):

```
Dispatch plan:
  Batch 1 (parallel): U3, U5 — src/auth/, src/billing/
  Batch 2 (sequential): U4, U6 — src/shared/utils.py
  Batch 3 (safe-sequential): U7 — unknown scope
```

If the dispatcher returns BLOCKED, fall back to sequential execution: process the frontier's units one
at a time, in the order given.

## Step 4 — Execute a batch

Process batches in the order given by the dispatch plan.

### 4a — Implement

1. Set every unit in the batch to `Status: in-progress` in `todo.md`.
2. Record `pre-batch-sha` — the current `HEAD` commit, before any implementer touches the tree.
3. Hand off `references/implementer.md` (to a fresh subagent as its instructions; if your tool has none, follow it yourself):
   - **Parallel batch** — one implementer subagent per unit, launched together; wait
     for every one to return (without subagents, run the units one at a time) before continuing.
   - **Sequential / safe-sequential batch** — implementers one at a time, in the batch's
     given order.

   Give each implementer the unit's todo item text verbatim (`Files:` / `Done when:` /
   `Size:`) plus the relevant `plan.md` context.

4. Handle each unit's returned status:
   - **DONE** → leave `Status: in-progress`, continue to review.
   - **DONE_WITH_CONCERNS** → show the concerns to the human; proceed only on explicit confirmation.
     If the human says no → set the unit `Status: blocked` and halt.
   - **BLOCKED** or **NEEDS_CONTEXT** → set the unit `Status: blocked`; show the blocker to the human;
     halt this batch. Units in the same batch that already reached DONE keep `Status: in-progress` —
     they are re-verified and picked up again on the next resume once the blocker is resolved.

If every unit in the batch reached DONE (or a human-confirmed DONE_WITH_CONCERNS), continue to 4b.

### 4b — Batch review (fresh subagents)

A model must not review its own work, so each reviewer runs as a fresh subagent that did not take
part in the implementation: give it `references/<file>.md` as its instructions. If your tool has no
subagent feature, follow the reviewer prompts yourself — and tell the user once per run that review
fell back to inline self-review, which is weaker.

Diff scope for every reviewer: the explicit commit range `<pre-batch-sha>..HEAD`, plus the union
of the batch's units' `Files:` lists. This is deterministic and safe to hand to a reviewer with no
memory of the implementation session.

**Batch kind.** A batch is `prose` when every changed file is documentation or prompt text. Anything
else in the diff (source, tests, scripts, config) makes it `code`.

**Review mode.** Use **combined** by default. Use **thorough** when the user asks for it in words, in
any language ("thorough review", "use all four reviewers"); it then holds for the rest of the run. Do
not switch to it on your own.

**Combined mode** — one reviewer reads the diff once. Run `references/combined-reviewer.md` once per
batch, for both batch kinds. Give it the diff scope, each unit's todo text verbatim and the batch kind
(`code` or `prose`).

**Security test.** On a `code` batch, read the diff's added and removed lines outside test files and
ask whether any of them:
- **changes the filesystem** — creates, writes, moves, links, deletes or changes permissions of a
  file or directory, or decides which path such a call gets or whether it runs;
- **handles auth** — checks identity, role, permission or ownership, or handles a password, session,
  token or key;
- **parses input** — turns data from outside the program (arguments, environment, request, file
  content, network response) into values the code acts on.

Any yes, or you cannot tell → also run `references/security-scanner.md`. All no → the short security
checklist in the combined reviewer is enough.

**Thorough mode** — separate reviewers, each with its own read of the diff. Always run:
- `references/spec-reviewer.md` — verifies the diff matches each unit's `Done when:` requirement (one call per
  unit, or one call covering the batch with each unit's requirement text attached).
- `references/code-reviewer.md` — craft quality and test quality over the batch diff. Tag every finding that maps
  to `core/craft-checklist.md` with its `CC-NN` id.

On a `code` batch, also run these two (they only produce noise on a `prose` batch):
- `references/bug-scanner.md`
- `references/security-scanner.md`

Preserve `CC-NN` tags when surfacing findings. A CC-tagged finding follows the tier rules below like
any other.

**Fix cycle (both modes, shared across the batch's reviewers, maximum 3 cycles):**
- Any spec FAIL or Critical/Important finding starts a cycle. The scanners name their tiers
  differently: `bug-scanner`'s Likely and `security-scanner`'s High and Medium count as Important,
  Suspicious counts as Minor.
- Record `pre-fix-sha` (the current `HEAD`) once per cycle, then send every blocking finding to its
  unit's implementer with fix instructions. Review after all fixes have landed.
- Review the fix, not the whole batch again. Give the reviewer its original inputs plus the fix range
  `<pre-fix-sha>..HEAD` and the findings to re-check: it looks for new problems in the fix range, and
  judges `Done when:` against the full batch range. In combined mode that is always the combined
  reviewer, plus the security scanner if it raised a finding or the security test says yes for the
  fix's own diff. In thorough mode it is the reviewer(s) that raised a finding.
- Minor / Nit findings → never a fix cycle. Apply the small, safe ones yourself, re-run the affected
  tests if code changed, and commit; defer the rest with a note in the batch progress report.
- If a FAIL, Critical or Important finding still remains after 3 cycles → stop, report to the human,
  and set the affected unit(s) `Status: blocked`.

**No authoring mode is imposed here.** A unit's `Done when:` is its completion gate whether the unit
is code or prose; the implementer's documentation-only carve-out (no test on a pure rename / config /
doc change, with a stated reason) already covers prose units — nothing extra is added for that. TDD
(principle E) stays mandatory for code units. The only content-aware rules at this level are the
batch kind and the security test above.

### 4c — Mark the batch complete

Once every unit in the batch clears review, set each unit's `Status: done` in `todo.md`.

Never delete a unit's section from `todo.md`, even once it is `done` — `todo.md` is the audit trail;
`Status: done` is the permanent record.

## Step 5 — Loop

Recompute the frontier (Step 2) — newly `done` units may unblock dependents. If the frontier is
non-empty, return to Step 3 for the next batch. Report brief progress to the human after every batch,
the last one included:

```
Completed batch N. Frontier: <unit ids or empty>. Next batch: <batch info or none>
Deferred nits: <list or none>
```

If the frontier is empty and no unit is `blocked`, proceed to Step 6.

## Step 6 — Outer gate: full suite once

Before finishing, run the project's full test suite and full lint once — the outer feedback-gate
tier. Read the test and lint commands generically from `AGENTS.md` (or the project's own rules) —
never hardcode a specific tool (e.g. do not assume `pytest`); use whatever the project declares. If
the project provides a narrower affected-test selector appropriate to its language, that selector is
what the implementer already used per unit as the **inner** tier (affected tests + lint, run inside
the implementer); this outer tier is the one full run across everything, in addition to — not a repeat
of — that inner tier. The project's own CI remains the final safety net behind both.

If anything fails: send the failure output back to the implementer responsible for the most likely
unit (or, if not clearly attributable, report to the human) with fix instructions. Maximum 2 fix
cycles. If still failing after 2 cycles → stop, show the errors to the human, and set the affected
unit(s) `Status: blocked` rather than `done`. Use `blocked`, not `in-progress`, here: Step 0's resume
re-verify only re-checks units left `in-progress`, and since the unit's completing commit already
exists and passed review, the next resume would flip the status back to `done` — masking the
outer-gate failure. `blocked` is not auto-cleared by that check, so the failure stays visible until a
human resolves it, per `core/rea-schema.md`.

## Step 7 — Pattern detection

After the outer gate passes, internally reflect: did any recurring pattern show up during this run
that would benefit from a dedicated skill? Do not output the reasoning — only tell the
human if a pattern was found.

Examples worth surfacing:
- The same boilerplate generated multiple times
- A review concern that came up repeatedly across batches
- A workflow step that was manually repeated

If a pattern is found:

```
Pattern detected: <description>
This could be a new skill. Consider authoring one.
```

If no pattern is found, skip silently.

## Step 8 — Finish

```
All units complete. Commit the work, then use your tool's own ship or review flow to open a PR or deploy.
```

## Rules

- **Never skip the review of a batch.** In combined mode (the default) the combined reviewer runs over
  every batch, and the security scanner joins it when Step 4b's security test says yes. In thorough
  mode the spec and code reviewers run over every batch, and the bug and security scanners over every
  `code` batch.
- **Never delete completed units from `todo.md`.** `Status: done` is the audit trail — deleting a
  unit's section is data loss.
- **Maximum 3 fix cycles** per batch review stage (Step 4b); **maximum 2 fix cycles** for the outer
  gate (Step 6). If still failing, stop and ask the human.
- **Do not modify `plan.md` or `spec.md`** during execution. If something in the plan needs to
  change, stop and tell the human (principle H — the runtime agent does not re-split the plan).
- **Use the dispatcher for grouping the frontier into batches**; if it returns BLOCKED, fall back to
  sequential execution in frontier order.
- **Only this skill writes `Status:`** into `todo.md`. The implementer reports a status back; it
  never edits `todo.md` itself.
- **Halt for the human at any decision or blocker** — a real architectural choice, a `BLOCKED` /
  `NEEDS_CONTEXT` return, or a review finding that survives its fix-cycle cap (principle G). Apply
  the `capture` reflex (per `AGENTS.md`) whenever a lasting decision or a root-cause surfaces during
  the run.
- **Keep the human informed.** Report progress after each batch and at the outer gate.
