---
type: reference
pattern: start
about: The starting point for {{person}}'s vault; read every session
when_to_use: ""
trust: ask
status: active
superseded_by: ""
last_used: ""
times_used: 0
---

# START HERE

This vault is {{person}}'s working memory for the assistant. It is plain Markdown, for anyone to read and correct. This page is loaded at the start of every session. The current machine is {{machine}}.

## What matters most right now

Not filled in yet. The assistant asks {{person}} once, the first time it needs to know, and writes the answer here: what matters most right now, work days and work hours.

## How the vault works

- **Notes open by themselves.** Every note starts with a block of fields. The one that matters most is `when_to_use`: a comma-separated list of words and phrases. When a message contains one of those phrases, the note is loaded into that session, once. A message with none of the phrases loads nothing; the assistant then searches the notes itself.
- **Knowledge/** holds what is true, one note per topic. **Knowledge/Skills/** holds how to do things, one note per repeatable task. **Log/** holds what happened: one dated line for every gated action and correction (`decisions-{{machine}}-YYYY-MM.md`) and a short digest of each session (`sessions/`). **Reference/** holds source material. **notes-and-ideas/** holds things not yet filed.
- **Continuum Archive/** holds what was moved out of the way, under the same folder names: whole originals of notes that became short pages, and what is older than two weeks (digests, backups, lines of Home.md). Nothing there opens by itself, so look there too before saying something cannot be found.
- **Gates.** Some actions stop at a prompt {{person}} answers: sending mail, writing to an outside system, deleting a note, changing the computer's setup. Money is never automated.
- **The notes stay true and short.** A changed fact replaces the old line, and the note as it was is kept. A note that grows too long becomes one short page; its whole original goes to the archive first.

## Routing table

For people. The assistant finds notes by their fields.

| topic | note | then, if needed |
| --- | --- | --- |
| the standing rules | [[Working Agreements]] | |
| what got done today | [[Mirror the day]] | Log/sessions/ |
| a tool worth a look | [[Scout a tool]] | |
| who should do a step | [[Route a task]] | |
| a passing thought | [[Pin an idea]] | notes-and-ideas/ |
| a note grown too long | [[Make a short page]] | Continuum Archive/ |
| keeping the notes up to date | [[Weekly memory update]] | |

## Phrasebook

Words that mean "do it" and words that mean "we are talking". {{person}} fills this in.

| action words | talk words |
| --- | --- |
| go, do it, ok go | what if, I wonder, maybe we should |
