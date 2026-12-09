---
name: rea-grill
description: "Interrogates the user about a feature, one decision at a time, and writes a brief for rea-plan. Use only when the user asks to grill, think through, or scope a feature before planning. Do not use for tasks whose scope is already settled, for bug fixes, or for writing the plan itself."
---

Principles: A (`core/principles.md`).

The user wants to think a feature through before planning it. Explore the codebase, split every
open point into a fact or a decision, work through design alternatives, then write the shared
understanding to a brief that `rea-plan` reads.

## Step 0 — Start rule, then explore

If the user asked for this in words (any language) or named or slash-invoked it, start immediately
with no confirmation. If it is only your own idea, do not start: suggest it in one sentence and
wait.

Skim `AGENTS.md` at the project root for house rules, then explore the codebase with your tool's
own search and exploration (a subagent if available) for the structure, patterns, and code
relevant to the idea. If you cannot find enough to ground a question, do not block: carry the gap
forward as an open question (Step 5), never as a resolved fact.

## Step 1 — Fact/decision split

Sort every open point into one of two buckets:

- **Fact** — answerable by reading the codebase. Look it up yourself; never ask the user.
- **Decision** — only the user can make it (intent, trade-off, priority, scope cut). It goes to
  Step 2.

## Step 2 — Ask decisions, one at a time

Ask ONE decision at a time and wait for the answer before the next. For each, state the decision
plainly, grounded in what you found, with a **recommended answer** and a one-line reason.

The user may opt into batching: then ask every currently independent question as one numbered
list and recompute the next round from the answers. You may suggest it when many independent
questions pile up, but never impose it.

## Step 3 — Design alternatives

Once the problem's shape is clear, present 2-3 concrete alternatives. For each: **Approach**
(one sentence), **How it works**, **Pros**, **Cons**, **Best when**. Recommend one; the user
decides. Each must be implementable with the current stack.

## Step 4 — Capture as you go

Apply the capture reflex (see `AGENTS.md`) continuously: lasting decisions go to
`.rea/decisions/`, stable entities and concepts to `.rea/knowledge/`.

## Step 5 — Write the brief

Once every decision is resolved (or explicitly deferred to planning), mint the plan number by
listing `.rea/plans/` (see the Numbering section of `core/rea-schema.md`): pick the next unused
`NNNN`, add a short slug, create `.rea/plans/<NNNN>-<slug>/`, and write `brief.md` with exactly
these five sections, in this order:

```markdown
# Brief: <feature-name>

## Goal
<what we're building and why>

## Context
<codebase facts gathered, plus any external constraints>

## Decisions resolved
<each resolved decision -> the chosen answer -> the rationale>

## Open questions
<anything explicitly deferred to planning, so it isn't lost>

## Scope

### In
- <what's included>

### Out
- <what's explicitly excluded>
```

These headings are a fixed contract with `rea-plan` — never rename, reorder, merge, or drop one,
even if a section ends up short.

## Step 6 — Show, confirm, hand off

Show the complete brief and ask: "Does this capture our shared understanding? Any changes?"
Update and re-show until the user explicitly approves, then say:

```
Brief approved and saved to .rea/plans/<NNNN>-<slug>/brief.md. Run rea-plan to create the layered
plan.
```

## Rules

- Never proceed to planning, or treat the brief as final, without explicit user approval.
- Do not write spec/plan/todo files, and do not run rea-plan automatically.
- Do not skip the decision questions, even if the request seems clear. If the user says "just do
  it", explain that grilling ensures the right thing gets built and ask at least 2 questions.
- Never ask the user what the codebase can answer.
