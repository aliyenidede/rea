---
name: rea-wrap
description: "Closes out a work session: writes one note to `.rea/sessions/` from which a new session can continue the right work, with the user's decisions, the state of every open item and the next step. Use only when the user asks to wrap up, close, or end the session. Do not use for committing, shipping, or mid-session notes."
---

Principles: A, G (`core/principles.md`)

Write a note that lets a new session, which has not seen this conversation, continue the right work
without asking the user to repeat anything. The most expensive mistake is writing down your own idea as
the user's decision: the next session will act on it.

Start only if the user asked for this in words (any language) or named or slash-invoked `rea-wrap`. If
it is only your own idea, suggest it in one sentence and wait.

## Step 1 — Read the user's messages again

Go through the user's messages from first to last, not from memory. If earlier parts were summarised
or cut and your tool keeps a transcript, read the user's messages there. If you cannot, say in the note
which part you did not see. Collect:

- **Decisions.** Only what the user stated or explicitly confirmed. A "yes" covers exactly what was
  asked, nothing next to it. Silence, or not objecting, is not a decision.
- **Short yeses.** When "ok" or "makes sense" answered a longer message of yours, the points in it that
  the user never named are not decisions. The user may have missed them. Collect them separately.
- **Corrections.** What the user rejected, and what they wanted instead.
- **Open questions** the user asked and nobody answered.

Everything else you planned or recommended is your proposal, however sensible it is.

## Step 2 — Check the real state

Look; do not write state from memory:

- `git status` and the commits of this session. If you did not see who made an uncommitted change, say
  so. Do not call it the user's, even if an earlier note does.
- Units in `.rea/plans/*/todo.md` whose `Status:` is not `done`.
- Work outside any plan: running or paused processes, experiments, files outside the repo.

## Step 3 — Save what exists only in this conversation

Findings, root causes and lasting decisions that are still missing from `.rea/knowledge/` or
`.rea/decisions/` go there now, by the capture rules in `AGENTS.md`. The session note links to them
instead of repeating them.

If an older note names a next step that is no longer right, mark that step as outdated there and link
to the new note. Otherwise the next session may follow it. A decision record is superseded by a new one,
never rewritten.

## Step 4 — Write the note

File: `.rea/sessions/YYYY-MM-DD-HHMM-<slug>.md`, current date and time, 2-3 word slug. Leave out a
section that has nothing in it, except `Next`. Keep it under about 80 lines: findings and long detail
belong in the knowledge notes from Step 3. Never write secrets; say where they are kept.

```markdown
---
date: YYYY-MM-DD HH:MM:SS
summary: <one line: what this session was about and where it stands>
links:
  - "[[<note this session created, changed or relied on>]]"
---

# Session: <slug>

## Next
<The one thing to do first, with the exact command or file. Say whether the user already approved it or
must be asked, what it costs if it takes long or spends money, and what not to do.>
<Then the later steps, in order.>

## Work
- <item> — done | in progress | paused | only discussed. <State, where it is, how to continue.>

## Decided by the user
- <decision> — "<the user's own words, short, in their language>"

## Ask before acting on these
- <point the user answered only with a short yes> — asked in: "<your words>"; answer: "<theirs>"
- <proposal the user has not answered>

## Did not work
- <what was tried or assumed, and why it failed>

## Not verified
- <what nobody has checked, or the part of the conversation you could not see>
```

List every open item under `Work`, also the ones outside the session's main topic.

## Step 5 — Check the note against the conversation

- Every line under `Decided by the user` has words from the user that say exactly that. If not, move it
  to `Ask before acting on these`.
- `Next` is what the user last said they want. If they did not say, it is a question to the user, with
  your recommendation.
- No step in `Next` is called approved if it depends on a point from `Ask before acting on these`.
- Someone who reads only this note and its links could start.

## Step 6 — Tell the user

In the user's language, in plain words, at most about 15 lines:

1. The decisions you recorded, the next step, and by name each point that was only answered with a short
   yes, so that the user can correct them. If they do, fix the note.
2. What is unfinished or still running.
3. One sentence to paste into the new session, with the path of the note.
4. Uncommitted changes, in one line, only if there are any.

## Limits

This skill writes only under `.rea/`. It does not commit, push, or edit `AGENTS.md`; if the session
calls for a new project rule, suggest it to the user. Merging duplicate notes is `rea-tidy`'s job.
