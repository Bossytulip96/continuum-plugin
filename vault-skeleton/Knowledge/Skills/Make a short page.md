---
type: skill
pattern: make-short-page
about: Turn a note that has grown too long into one short page with what is true now; the whole original is kept in Continuum Archive
when_to_use: "note too large, note too long, short page, shorten a note, large note, note size, memory too large"
trust: auto
status: active
superseded_by: ""
last_used: ""
times_used: 0
requires: "The whole note read first, and its whole copy in Continuum Archive before a word is changed"
---

# Make a short page

A note that is too long reaches the assistant in pieces, or only its first part. So it becomes one short page (9,000 characters or fewer) that holds only what is true now. The original is kept whole. `<plugin folder>` is named in the `[continuum]` text at the start of a session; outside Claude every command also takes the `--host` part that stands there.

1. When it applies: a `[continuum]` line says a note is too large, or the status check lists it over or close to the limit. The start page and Working Agreements are the person's own words: shorten those only together with the person. Files in `Continuum Archive/`, `.backups/` and `Log/` are the record: never change, merge or shorten them.
2. Read the WHOLE note, from the file.
3. Copy it. Say what would be copied: `node "<plugin folder>/scripts/archive-note.js" --dry-run "<note>"`. Then the same line without `--dry-run`. It copies the note word for word into `Continuum Archive`, compares the two, and prints the name of the copy. It only copies, so nothing asks. Stop here if it reports a problem.
4. Rewrite the note as the short page, with the app's own file tools (Edit, Write) and never with a shell command:
   - Keep the block of fields at the top, the `when_to_use` words included.
   - Keep every fact that is still true, every decision that is in force (with its date), every trap, and what is still open under "Still open".
   - Take out what is no longer true, and history that nobody needs to act on.
   - Never drop a fact that is still true. Shorten its wording first. Detail that is needed only now and then goes into the list in the next step.
   - End with the list "Where the rest is": the name of the archived copy, and for each subject left out the words to search for in it. When the note was shortened before, its earlier entries in that list stay, and the new copy is added to them.
5. Check it: `node "<plugin folder>/scripts/archive-note.js" --check "<note>"`. It says whether the page is short enough, still opens by its words, and names every archived copy of this note. When the note got another name or place since a copy was made, write that down first: `node "<plugin folder>/scripts/archive-note.js" --renamed "<old path>" "<new path>"`.
6. Read the page once more next to the original. Every fact of the original that is still true is on the page or in the list.
7. From then on a changed fact replaces the old line on the page. The copy of the note as it was is kept by itself under `.backups`.
