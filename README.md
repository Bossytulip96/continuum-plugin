# Continuum

**Continuum is for Windows 11 and for a Mac, with Node.js.** On a Mac it has been tested on one computer only: macOS 14, with an Intel chip. It has not been tested on Windows 10, on a Mac with an Apple chip, or on macOS 15 or later.

Continuum gives your AI coding app a memory made of plain Markdown notes. If you say yes to it, your assistant also looks after those notes once a week: it corrects old facts, merges repeats, and moves old files to an archive folder. The version before a change is always kept. Continuum asks you before risky steps, such as deleting a note.

## What is ready today

**To get it:** download the zip from [Releases](../../releases/latest).

**On Windows 11:** before you unzip it, right-click the zip file, choose **Properties**, tick **Unblock** if you see it, and click **OK**. Then right-click the zip file again and choose **Extract All...** Without the Unblock step, some Windows 11 computers refuse to open the setup file. For Codex, the Claude desktop app and Google Antigravity, setup is one file to double-click, with no commands to type.

**On a Mac:** double-click the zip file in your Downloads folder to unzip it. On a Mac the setup file is started from the Terminal app, and the Mac guide shows every step: open Terminal, type sh and a space, drag the setup file into the window, press Return, and answer a few questions. On the test Mac, a double-click on the setup file was refused.

- **The Claude desktop app: ready on Windows and on a Mac.** After unzipping, open **Continuum Guide for Claude**, or on a Mac **Continuum Guide for Claude on a Mac**.
- **Codex in the ChatGPT app: ready on Windows and on a Mac.** After unzipping, open **Continuum Guide for Codex**, or on a Mac **Continuum Guide for Codex on a Mac**.
- **Google Antigravity (Google's app for its Gemini models): ready on Windows and on a Mac.** After unzipping, open **Continuum Guide for Antigravity**, or on a Mac **Continuum Guide for Antigravity on a Mac**. It was tested in the Antigravity app, not in the Antigravity IDE or its command line.
- **Hermes Agent: still in testing.** It installs from the terminal (INSTALL-HERMES.md) and works in the Hermes command-line chat. It has no first-time guide yet and has not passed a test in the Hermes desktop app.
- **The Gemini app and gemini.google.com: not supported.** In a test in November 2026 Continuum could not ask before a risky step there.

**What was tested, and with which version.** The Claude desktop app: 0.9.1, in the real app, on one Windows 11 laptop (as an update from 0.9.0), and 0.9.0 on one Mac with macOS 14 (Intel, as an update from 0.8.0). Codex in the ChatGPT app and Google Antigravity: in the real apps on Windows 11 and on the same Mac, with earlier versions (0.6.3 to 0.8.0); with 0.9.1 they passed the automatic checks only. Hermes Agent: in the command-line chat with 0.8.2; 0.9.1 passed the automatic checks. Not tested yet: Windows 10, a Mac with an Apple chip, macOS 15 or later. Continuum needs Node.js; each guide shows how to get it.

## Technical details

Continuum 0.9.1 is an MIT-licensed plugin for Claude Code, with a Codex install (INSTALL-CODEX.md), a Hermes Agent install (INSTALL-HERMES.md) and a Google Antigravity install (INSTALL-ANTIGRAVITY.md), that gives each person a plain Markdown memory vault. For the Claude desktop app, Codex in the ChatGPT app and Google Antigravity there is also a guided setup that asks a few questions in plain words: on Windows a double-click install (Continuum Setup for Claude, Continuum Setup for Codex, Continuum Setup for Antigravity; guides in Continuum Guide for Claude.html, Continuum Guide for Codex.html and Continuum Guide for Antigravity.html) and, on a Mac, the same setup started from Terminal with the files that end in .command (guides in Continuum Guide for Claude on a Mac.html, Continuum Guide for Codex on a Mac.html and Continuum Guide for Antigravity on a Mac.html; tested on macOS 14, Intel). Node 20 or later is required; there are no npm dependencies.

## How it works in 10 lines

1. Install the plugin folder and run /continuum:continuum-setup.
2. Answer seven questions to create your own config and clean vault; the sixth lets setup add the vault to the folders Claude Code reads without asking, the seventh turns on the two weekly jobs.
3. SessionStart loads START HERE, the nine standing rules and recent digest summaries.
4. Prompt routing matches whole words in note frontmatter phrases.
5. Relevant notes are loaded whole, each once per conversation, and their usage fields are updated.
6. The action gate turns covered actions into Claude Code's own permission prompt, so the click is yours.
7. A chat pre-approval of a gate level skips that prompt for one hour, or 24 hours in trusted mode.
8. Decisions and corrections remain readable Markdown records.
9. A digest of your messages, without tool outputs, is written as you go.
10. Four jobs keep the notes in order by themselves, with no scheduler: a daily check, a weekly memory update, a weekly move of old files to Continuum Archive, and a check that these ran.

## The five hook functions

There are five registered events and five hook functions, and one hook that runs the jobs that are due beside the session (see Jobs). SessionStart injects starting context and builds the index; UserPromptSubmit routes notes; correction capture inside that same router records candidate learning; PreToolUse gates actions and backs up vault writes; the session digest is updated when a message is submitted, when a turn ends (Stop) and when the session ends (SessionEnd, which closes it). Claude Code does not run Stop for a turn the person interrupts, which is why a submitted message updates the digest too. Every hook returns JSON and exits zero on errors. Missing config points to /continuum:continuum-setup on stderr.

Routing reads when_to_use phrases from frontmatter and ranks notes by matched phrase count, then shorter length. On Claude each selected note is handed over whole, the smallest first, as long as it fits in ten parts (about 88,000 characters together); on the other hosts up to maxNoteChars, never cut silently (see Long notes). SessionStart loads the five most recent digest metadata summaries. Each note is loaded once per conversation; when it matches again, one line says it is already there. A cleared or compacted conversation starts with an empty list. A message the person did not write (a helper's hand-back, a background task notice, a message from another agent) loads no note, records no correction and is not the person's message in the digest.

The Claude app shows only a short preview of a hook's text once one hook command gives more than 10,000 characters, but every command has its own 10,000. So on Claude the start text and the routed notes come in parts: hooks/hooks.json starts session-start.js and prompt-route.js ten times each (--part=1 to --part=10). Part 1 does the work and leaves the text in slices in the config folder (parts/, taken away after an hour); the other nine print their slice and end. A slice is under 9,000 characters, and what a command prints is under 9,900, because quotes, backslashes and line breaks take more room in print. A note stays inside one part when it fits; a longer one is cut into named pieces ("Knowledge/Roof.md, piece 2 of 3"). A note that does not fit in what is left of the ten parts is not cut but named, with the request to open it with the Read tool and read all of it. If part 1 fails, the others end and print nothing. Codex, Hermes and Antigravity get one output each.

The gate covers vault deletion, sending mail, outside-system MCP writes, system changes and duplicate notes. Vault Write/Edit operations preserve a dated previous version under .backups before proceeding; if the backup fails, the write is refused. Shell commands that delete, move, overwrite, truncate or run an interpreter against a vault path need the same vault-delete approval, because nothing backs those up. Money actions are always denied. Every other covered action is answered with Claude Code’s "ask" decision: Claude Code shows its own permission prompt and the person answers Yes or No there; nothing the model writes can stand in for that click. The approve command is the optional shortcut: when the person pre-approves a gate level in chat, the model records their words and that level skips the prompt until the token expires (one hour, or 24 in trusted mode). Three commands of Continuum's own run without a question, only in their exact form: archive-note.js, which only copies a note into the archive; jobs.js --done memory, which only records that the weekly memory update is finished; and jobs.js --on weekly or --off weekly, which only records the person's answer to the question about the weekly jobs. If the gate itself cannot evaluate a call (bad input, unreadable config), it denies the call and says why; the other hooks fail open.

The gate classifies tool names and visible arguments. It cannot prove the effects of arbitrary shell programs, indirect script execution or opaque connector implementations. A script path held in a shell variable is not seen, for split-note.js as for every other command. A split checks each note's bytes just before every rename, but a save from another program in that very moment cannot be detected, so close the note in other programs for the few seconds a split runs. The pre-approval shortcut trusts the model to record only words the person really said; the default prompt does not need that trust, which is why it is the default. Keep Claude Code’s own permissions on; a session that skips all permissions also skips the gate’s prompt. Backups capture prior Write/Edit content; they do not execute or reverse changes. A digest extracts the first user message and the last five from the supplied transcript; it performs no model calls.

## Long notes

A note that has grown too long becomes one short page (9,000 characters or fewer) with only what is true now, and its whole original is kept. maxNoteChars (25,000) is the size from which a note counts as long. On Claude a long note still arrives whole. On the other hosts it is loaded up to the last line break before that size, with a [continuum] notice: how much was loaded, the file holding the rest, and where the steps for a short page are. Status lists notes over the limit or at 80 percent of it, and session start names notes that are over. The steps are the starter skill note Knowledge/Skills/Make a short page.md: copy the note whole first, then rewrite it, with every fact that is still true, every decision in force, every trap, what is still open, and a list "Where the rest is" that names the copy and the words to search for in it. The start page and Working Agreements are shortened only together with the person.

- Status: node scripts/status.js (or consolidate.js --status)
- What would be copied: node scripts/archive-note.js --dry-run "Knowledge/Roof.md"
- Copy whole into Continuum Archive and compare the copy with the note: node scripts/archive-note.js "Knowledge/Roof.md"
- After a rename of a note that has a copy: node scripts/archive-note.js --renamed "<old path>" "<new path>"
- After the rewrite, is the page short, does it still open by its words, does it name every archived copy of this note: node scripts/archive-note.js --check "Knowledge/Roof.md"

## Continuum Archive

A folder inside the notes folder, with the same folder names. It holds the whole originals of short pages and merged notes, and what the weekly cleanup moved there. It is never routed, indexed, counted or taken for a duplicate, but the assistant is told to search it too before it says something cannot be found. What moves when it is older than 14 days: closed session digests (a digest no app ever closed, after 30 days), the dated folders under .backups, and the dated lines of Home.md (into Home/Home YYYY-MM.md). Decision logs stay. The cleanup only moves, and only after the person's yes: every file is copied to a name that is free, compared, and only then taken away from its old place, so nothing is deleted or overwritten. A file in use, the lock, the journal and the copies of an unfinished split stay where they are.

## Jobs

Computers are off at night, so nothing is registered with a scheduler and no program is left running. Each job runs when it is due and a session is there; jobs.json in the config folder holds its last good run, and a lock keeps two sessions from running a job twice. The daily check and the check that the jobs ran are light and change nothing in the notes, so they always run, also after a no in setup (only jobs.js turns them off). The two weekly jobs change the notes, so they run only after the person said yes, in setup or in a session.

| Job | When | What |
| --- | --- | --- |
| nightly, the daily check | first session of a day | rebuilds the index, checks the note sizes |
| cleanup, the weekly move | every 7 days | moves old files to Continuum Archive |
| memory, the weekly memory update | every 7 days | code makes a worklist of at most 20 lines (notes with a dated line under older text, newest first; pairs of notes that open on the same words; long notes), and the start text asks the assistant to go through it line by line: correct, merge (at most five), make short pages (at most three); the steps are Knowledge/Skills/Weekly memory update.md |
| check | every session start | one line for the person when a job failed, or had no good run for too long (3 days of use for the daily one, 10 days for the weekly ones); otherwise nothing |

On Claude the plain jobs run in a hook of their own beside the session ("async"), at a session start and at most once an hour on a later message. On the other hosts they run after a reply, where the digest is written. The memory update is handed to one session a day until the assistant records it with node scripts/jobs.js --done memory <list id> "what changed" (the id stands in the text it was handed, so only that worklist counts as looked at); it never changes a rule and never deletes a note, and the gate keeps a copy of every note it rewrites. A worklist longer than a few lines stands in Log/weekly-worklist.md. What was looked at comes back on it only when the note changes. When something really needs the person, the assistant writes one line under "Still open" on the start page or in the note.

- Each job with its last good run: node scripts/jobs.js --status, the status skill, or the file Continuum Check
- Turn one off or on: node scripts/jobs.js --off memory (nightly, memory, cleanup, check, weekly for the two weekly ones, or all; --on turns it on)
- Only the move of old files off: node scripts/jobs.js --off cleanup. In a chat, "stop moving old files", "turn off the weekly jobs" or "are the jobs running" opens the skill note with these lines.
- Run a plain job now: node scripts/jobs.js --run nightly (the weekly move, --run cleanup, only when it is turned on)

On Claude the weekly memory update also looks after the app's own memory folder of the project (~/.claude/projects/<project>/memory), with the same steps and with a whole copy in Continuum Archive first. With a yes to the weekly jobs, setup on Claude also adds one permission rule to the user settings, Edit for files inside the notes folder, so the app does not ask for every changed note. Nothing wider is added, the gate still asks before a delete, and Remove takes the rule out again. A folder on a network path, or with a sign such as ( or [ in its address, gets no rule; setup says so, and the app then asks each time.

## Splitting a note by hand

split-note.js moves the entries of a long note word for word into subject notes. Nothing in Continuum asks for it any more; it stays for whoever wants it.

- Split, dry run first (changes nothing): node scripts/split-note.js --dry-run plan.json
- Split, after the person's yes (the gate asks): node scripts/split-note.js plan.json

- After an interrupted split (status and session start say so): node scripts/split-note.js --recover

A real split holds a lock in .backups, keeps a journal and the copies in its dated .backups folder, writes every file through a temporary file and a rename, stops if another program changes one of its notes meanwhile, and proves the result exactly (each moved entry byte for byte and in order, the main note equal to the old one minus those entries plus the list) before it marks the journal finished. Run split-note.js with no plan for the plan format.

## Finding notes

A note reaches a session in three ways: its when_to_use phrases in the message (the router loads it), a link from another note, and a search across every note. The second and third are the assistant's own work, and a message with none of the phrases loads nothing. Continuum says so in three places. At session start the standing rules carry it (starter rule 7); where the loaded rules do not say it, or where the whole start text is longer than the host keeps (ten parts on Claude; on Codex the installed limit; 10,000 characters elsewhere), the start text opens with a short [continuum] Finding notes block, ahead of the start page so that a host limit on start text does not cut it when the start page or the rules are long. The line above routed notes tells the assistant to read each note in full and follow its links and the other places it names (reading only) to the end of the path before answering. A message of three words or more that routes no note gets one line saying that nothing was loaded and that the search is the assistant's. The answer is then the correct one, or "I could not find a definite answer" with where the assistant looked. These are instructions to the assistant, not checks: Continuum cannot prove that a link was followed.

The nine starter rules in Knowledge/Working Agreements.md are a start; the person can change every one. Rule 5 has the assistant ask once what matters most right now and when the person works, and write the answer on the start page.

Which Claude model: Opus. The nine rules were tested on 2026-12-13 in a small test with made-up tasks: 31 checks, graded by a Claude that did not see which model it was. Only the rules were handed over, not the whole plugin. Claude Opus 5.5 passed 94 percent of the checks, on medium effort and on extra effort alike (two rounds each); Claude Sonnet 5.5 on high effort passed 87 percent (one round). Claude Fable 5.2 was checked only with nearly the same rules in another setup, not with this plugin. Claude Haiku was not tested, and neither were the models of other apps.

## Coming from an older version

An update never changes an existing notes folder: no note, rule or starter note in it is written, changed or removed unless you say yes (to the new rules below, or to the two weekly jobs). What to know, and what to take over by hand if you want it:

- Proposals are gone. Log/proposals.md stays where it is; Continuum does not read it any more.
- Guided setup: run the setup file again; it replaces Continuum's old hook lines in Claude's settings file. The check says so when they are still old. Plugin route: update the plugin; its hook lines come with it.
- The weekly jobs ask first. Setup run again asks its question about the jobs. Without that, the assistant asks one question in a session: "Once a week I can look after your notes by myself: correct old facts, merge repeats, and move old files to the Continuum Archive folder. The old version is always kept. Shall I?" (On Claude it also names the app's own memory of the project.) Yes turns both on, no leaves both off. Without an answer it asks again after a week, three times at most, and then leaves them off.
- With the plugin route the Claude app may ask each time a note is changed. Run /continuum:continuum-setup again and say yes to its seventh question, and it does not.
- The new rules: when your rules page still has the starter rules of an older version exactly as they came, setup asks whether the nine new ones may take their place (setup.js --new-rules yes). The same is then done with START HERE.md. The old pages are kept whole in Continuum Archive, the two new skill notes are added when you have none of that name, and the old skill note Split a large note moves to the archive. A page is compared whole: one word changed, added or taken out anywhere (the name, computer and date that setup filled in aside) makes it yours, and then setup does not touch it, and for the rules page does not ask.
- To take the new rules over by hand: open vault-skeleton/Knowledge/Working Agreements.md in the plugin folder, and copy the nine lines under "## Standing rules" over the old numbered lines in your own Knowledge/Working Agreements.md. Write your name where it says {{person}}. Do the same with "How corrections work", and take out the section "Proposals" there and the list of rules in START HERE.md. Keep every rule you added yourself.
- If you keep the old rule 9 ("Nothing is trimmed to fit"), the weekly memory update leaves your long notes alone, because your rules win.
- The new skill notes: copy Make a short page.md and Weekly memory update.md from vault-skeleton/Knowledge/Skills to your own Knowledge/Skills, and move Split a large note.md out of it. Without them Continuum uses the copies in the plugin folder.

## Skills

| Command | Purpose |
| --- | --- |
| /continuum:continuum-setup | Seven questions, then create config and vault |
| /continuum:continuum-status | Show paths, counts, the jobs with their last good run, digest and current approvals |
| /continuum:mirror-the-day | Explain completed work with dated receipts |
| /continuum:scout-a-tool | Evaluate a tool and write an evidence ledger row |
| /continuum:route-a-task | Assign concrete steps with acceptance checks |

## Config

All scripts load config through scripts/lib/config.js. The default is %USERPROFILE%\.continuum\config.json on Windows or ~/.continuum/config.json elsewhere; CONTINUUM_CONFIG selects another file. Setup collects person, absolute vault path, machine label, timezone and autonomy (ask or trusted). Version is 1. All gates must stay on; money is never approvable. Inject defaults: startPage = START HERE.md, maxNoteChars = 25000, maxNotesPerPrompt = 3. Digests default to true; quietHours defaults to null and is reserved, with no scheduler behavior. jobs holds true or false for nightly, memory, cleanup and check; a config without memory and cleanup was never asked: those two stay off until the person says yes.

Do not put secrets in notes or config. The config directory also holds approvals.json, jobs.json, claude-allow.json (the rule setup added to Claude's settings), claude-programs.json (the program folders whose hook lines it wrote), hooks.log, the list of notes loaded per conversation (sessions/) and the text slices of the last hour (parts/). Machine labels identify per-machine decision and digest records. Setup fills template placeholders and never overwrites a nonempty vault. Markdown uses type, pattern, about, when_to_use, trust, status, superseded_by, last_used and times_used; skills also use requires.

## Local checks and distribution

Run node test/leakscan.js, node test/smoke.js, node test/codex.js, node test/shell-backup.js, node test/codex-setup.js, node test/guided-setup.js, node test/guided-mac.js, node test/claude-setup.js, node test/parts.js, node test/jobs.js, node test/archive-note.js, node test/edges.js, node test/safe-writes.js, node test/worklist.js, node test/upgrade.js, node test/filing.js, node test/split-safety.js, node test/finding.js, node test/antigravity.js, node test/antigravity-guided.js, node test/hermes.js (runs the Python adapter test when Python is found), then claude plugin validate . from the repository root. The same folder also installs as a local OpenAI Codex plugin; see INSTALL-CODEX.md. Tests use disposable temporary vaults. The smoke harness alone starts Node child processes to exercise real CLI stdin and exit behavior; runtime scripts start none. The digest reads the explicit transcript path supplied by Claude Code as a read-only exception to the configured-folder boundary; it never discovers transcript locations.

The scanner checks every path and file, including itself, for prohibited content, credential fields, disallowed extensions, 200 KB size and the file line limit. Only .git and the exact root build inputs PLAN.md, HOOK-CONTRACT.md, CODEX-PROMPT.txt, codex-stderr.txt and codex-stream.jsonl are excluded. These reviewed inputs and execution logs are not distribution files. Arbitrary new files are always scanned. Build an archive from .claude-plugin, hooks, scripts, skills, vault-skeleton, test, README.md, INSTALL-CLAUDE.md and LICENSE (for Codex also plugin.json, .codex-plugin and INSTALL-CODEX.md; for Hermes also hermes and INSTALL-HERMES.md; for Antigravity also .antigravity-plugin, hooks.json, rules and INSTALL-ANTIGRAVITY.md); do not package the build inputs or logs. For the guided setup the archive also carries, per app, the three files Continuum Setup, Continuum Check and Continuum Remove in two forms (ending in .cmd for Windows, with CRLF line endings, and in .command for a Mac, with LF line endings) and the two HTML guides (Continuum Guide for Claude.html and Continuum Guide for Claude on a Mac.html, and the same pair for Codex and for Antigravity). The guides are built by scripts/build-guide.js from GUIDE-CLAUDE.md, GUIDE-CODEX.md, GUIDE-ANTIGRAVITY.md, GUIDE-CLAUDE-MAC.md, GUIDE-CODEX-MAC.md and GUIDE-ANTIGRAVITY-MAC.md, which stay out of the archive. The Mac side of the guided setup is in scripts/lib/guided-mac.js (a typed or dragged folder name, the Desktop link) and scripts/lib/guided-mac-steps.js (the steps left after setup, in the words of each Mac app, which the Mac guides quote word for word); test/guided-mac.js checks the Mac guides, the nine .command files and the folder names on any computer.

See INSTALL-CLAUDE.md for local loading, marketplace installation and removal.
