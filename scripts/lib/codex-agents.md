---
type: reference
pattern: agents-instructions
about: How Codex works with this Continuum vault, and what to do when the hooks did not run
when_to_use: "agents, codex, continuum hooks, fallback rules"
trust: ask
status: active
superseded_by: ""
last_used: ""
times_used: 0
---
# Continuum in Codex

This folder is {{person}}'s Continuum vault: plain Markdown memory. Written by setup on {{date}}.

## When the hooks ran (local chat in this project)

- Text that starts with `[continuum]` was loaded by Continuum's hooks: the start page, standing rules, recent session digests and the notes that match the message. Use it: read each loaded note in full, then follow its links and the other places it names (reading only) to the end of the path before answering. A message that loaded no note means the search is yours: when it asks about or refers to something the notes may hold, search every note, the folder `Continuum Archive` included. Each note is loaded once in a conversation. Do not reload a note that was loaded whole, and do not repeat the bookkeeping (usage counts, index, digests); the hooks do it.
- A tool call refused with a `[continuum]` reason is the gate. Ask the person one yes or no question that names the exact action. Only after their yes, run the approve line the reason gives, alone: {{approve}}. Then retry the same call. Never run it without their words, never after a no, never for money (money is always refused).
- Session digests and the dated copies under `.backups` are written by the hooks.
- To delete, move or empty a note, run one plain command that does only that and names the note by its path: no copy of your own first, no check or log steps added. The gate copies the note into `.backups` and writes the log line itself. If it stops the command, ask one yes or no question naming the note, run the approve line alone after the yes, then the same plain command again, alone. Never ask for `system-change` to delete a note; that answer means the command was bundled, so split it.

Still your job, hooks or not:

- Decision log lines for corrections and skill use: `node "<plugin folder>/scripts/decision-log.js" --host codex "<area>" "<level>" "<outcome>" "<text>"`.
- When the person corrects you: fix it and tell them in one line what went wrong. Then write it into the rule or the note it belongs to, as something to do, with the example that prompted it; tighten what is there before adding something new, and log one line.
- Finding: check every place that holds the answer before stating a fact. The reply is the correct answer, or "I could not find a definite answer" with where you looked.
- A note that is too large becomes one short page with what is true now. Copy it whole first with `node "<plugin folder>/scripts/archive-note.js" --host codex "<note>"`, which checks the copy and needs no yes; the steps are in `Knowledge/Skills/Make a short page.md`, or in `<plugin folder>/vault-skeleton/Knowledge/Skills/` when that note is not there. The start page and Working Agreements are shortened only with the person.
- The weekly memory update: when a `[continuum] Weekly memory update` text is loaded, do it in that conversation as it says: notes only with the app's own file tools, never with a shell command, and not a word about it in a reply.
- The index, the note sizes and the weekly move of old files to `Continuum Archive` run by themselves after a reply. `node "<plugin folder>/scripts/jobs.js" --host codex --status` shows when each last ran.

When the hooks ran, do not do the fallback steps below by hand.

## When the hooks did not run

If there is no `[continuum]` text anywhere in this conversation, the hooks did not run (a cloud chat, or a chat outside this project). Then follow these rules yourself:

A. Recall: at the start, read `START HERE.md` and the standing rules in `Knowledge/Working Agreements.md`, and the newest files in `Log/sessions/`.
B. Route: before answering, look in `Knowledge/` for notes whose `when_to_use` phrases match the message, and read the best matches (up to three) in full. Follow their links and the other places they name (reading only) to the end. When nothing matches and the message asks about or refers to something the notes may hold, search every note, the folder `Continuum Archive` included. Then give the correct answer, or "I could not find a definite answer" with where you looked.
C. Gate: before you delete, move, empty or overwrite a vault note, send an email, change an outside system or change settings, ask one yes or no question naming the exact action and wait for the yes. Copy a note into `.backups/<date>/` before you change it. Never do anything with money.
D. Log: add a line to `Log/decisions-<machine>-<YYYY-MM>.md` for every gated action and correction.
E. Digest: at the end, write a short note in `Log/sessions/` with the first message, the last messages and what was done.
F. Long notes: read a note whole. Never shorten one before its whole copy is in `Continuum Archive`.
