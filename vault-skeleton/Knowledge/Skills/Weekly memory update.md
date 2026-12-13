---
type: skill
pattern: weekly-memory-update
about: Once a week the assistant brings the notes up to date by itself; corrects, merges, makes short pages, never deletes
when_to_use: "weekly memory update, update the notes, clean up the notes, merge notes, weekly jobs, jobs running, jobs run, jobs status, moving old files, move old files, old files moved"
trust: auto
status: active
superseded_by: ""
last_used: ""
times_used: 0
requires: "The notes folder, and the commands in the [continuum] Weekly memory update text"
---

# Weekly memory update

Looking after the notes is the assistant's own job. Do it after the person's message is answered, with a helper in the background when there is one (give it step 0 too). Do not ask the person about it. Check a helper's findings in the files before you change anything. `<plugin folder>` is named in the `[continuum]` text; outside Claude every command also takes the `--host` part that stands there.

0. **Two things first.**
   - Change notes ONLY with the app's own file tools (Edit, Write), one note at a time, and read them with the Read tool. Never use a shell command, a loop or a script on a note, also not for many notes at once. The only commands are Continuum's own two, each alone on its line, with nothing before it, after it or joined to it: `archive-note.js` (several notes in one call is fine) and `jobs.js --done memory`. If a permission box still comes up, stop that step and do it with Edit.
   - Not one word about this in any reply: not that you do it, not that it runs in the background, not that it is quiet.
1. **The worklist.** The `[continuum]` text holds a list made by code, or names the note that holds it. Go through it line by line: open each note, read all of it, decide, and do it. A line is finished when the note is changed, or when you read the real text and nothing in it has to change.
   - `dated`: a dated line stands under older text. Work it into the text, so that the note says what is true now, and take the old statement and the dated line out. "The dentist is on Oak Street" with a later line "1 December: moved, Pine Street 12 now" under it becomes "The dentist is at Pine Street 12 (since 1 December)". A list of things that happened, one after the other, stays a list.
   - `overlap`: two notes open on the same words. When they hold the same thing, make one of them (step 3). When they are about different things, give each its own `when_to_use` words.
   - `long`: the note becomes a short page (step 4).
2. **What the list cannot see.** Read the newest entries in `Log/` and the newest session digests. Where they, or the real thing, show that a line in a note is no longer true, replace that line with what is true now. Two notes that say different things about the same fact: look at the newer dated entry and at the real thing, and correct the one that is wrong.
3. **Merging**, at most five a week, the clearest first:
   - Copy both whole first: `node "<plugin folder>/scripts/archive-note.js" "<note one>" "<note two>"`. Go on only when both copies are there.
   - Put everything that is still true into the note that stays, and add the other note's `when_to_use` words to it.
   - Turn the other note into a pointer: keep its fields, set `status: superseded`, set `superseded_by` to the note that stays, and leave one line that names that note and the archived copy. It no longer opens by itself, and links to it still lead somewhere.
   - Merging deletes nothing. So "no, keep it" from the person about deleting a note is no reason to leave its text in two places.
4. **Long notes**, at most three a week, the longest first. The steps are in [[Make a short page]] (the same folder as this note). When a standing rule of the person says that a note is never shortened, that rule wins: leave the note as it is.
5. **Claude only: its own memory folder of this project**, when the `[continuum]` text names one. The same there: correct, settle, merge. `.backups` does not cover that folder, so copy each file with the same script first and go on only when the script says the copy is there. Keep `MEMORY.md` at one line per memory. A memory that was merged into another loses its line in `MEMORY.md`, and its file becomes one line that names the memory that stays and the archived copy.
6. **Nothing waits silently for the person.** When something really needs them (neither the notes nor the real thing settles it), write it as one line under "Still open" on the start page, or in the note it is about. Everything else you decide.
7. **Never** change a rule (Working Agreements, and on the start page nothing but that one line), never delete a note or a memory file, never change, merge or shorten anything in `Continuum Archive/`, `.backups/` or `Log/` (they are the record), never write a password or key, and never change anything outside the notes folder and the one memory folder of step 5.
8. When you are finished, run the line the `[continuum]` text gives, alone: `node "<plugin folder>/scripts/jobs.js" --done memory <list id> "<what changed, in one line>"`. The list id is the one in that line: it marks this worklist, and no other, as looked at. Say how many lines of the worklist you went through and what changed, for example "6 of 6 lines: dentist corrected, coffee notes merged". Use "nothing needed changing" only when the worklist was empty or you read every note on it. If you could not finish, do not run it: the update is simply due again next day.
9. When the person asks about the jobs, run `node "<plugin folder>/scripts/jobs.js"` with:
   - `--status`: are they running? Every job with its last good run.
   - `--off weekly` or `--on weekly`: both weekly jobs, this update and the move of old files.
   - `--off cleanup` or `--on cleanup`: only the move of old files ("stop moving old files").
   - `--off memory` or `--on memory`: only this update.
