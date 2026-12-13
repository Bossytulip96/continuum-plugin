# Install Continuum in Hermes Agent

The same package runs under Hermes. Hermes loads a small Python adapter (`hermes/` in this package) that hands every Hermes event to the package's Node scripts with `--host hermes` and maps the answer back; all rules live in the Node scripts. You need Node 20 or later; the adapter uses only Python's standard library (Python 3.11 or later, which Hermes already has).

## One step

```powershell
node "<package folder>\scripts\setup.js" --host hermes --hermes-home "<Hermes home folder>" --person "<your name>" --vault "<absolute vault folder>" --machine "<machine label>" --timezone "America/New_York" --autonomy ask --allow-folder no --digests summary --jobs yes
```

On a Mac the same command is typed in Terminal, with the Mac's folder names:

```sh
node "<package folder>/scripts/setup.js" --host hermes --hermes-home "$HOME/.hermes" --person "<your name>" --vault "<absolute vault folder>" --machine "<machine label>" --timezone "America/New_York" --autonomy ask --allow-folder no --digests summary --jobs yes
```

Options: `--node "<path to node>"` (default: the node that runs setup), `--digests full` to load the full text of the five newest session digests at the start instead of one line each.

It writes:

- `%USERPROFILE%\.continuum\hermes\config.json` (on a Mac `~/.continuum/hermes/config.json`), the Hermes config (apart from the Claude Code and Codex ones).
- The vault templates, only if the vault folder is empty.
- `<Hermes home>\plugins\continuum\` (plugin.yaml, `__init__.py`) and `continuum.json` next to them, which tells the adapter where the package, node and the config are. An adapter already there is first moved to `<Hermes home>\backups\plugins\continuum-<time>\`.

`--jobs yes` turns on the two weekly jobs that look after the notes by themselves: a memory update, and a move of old files to `Continuum Archive`. `--jobs no` leaves them off. Two light checks (a daily look at the notes, and a look whether the jobs ran) always run and change nothing in the notes. Without the option the two weekly jobs wait for your yes: Hermes asks you one question in a chat, again after a week when you do not answer, and three times at most. Nothing is registered with a scheduler: the plain jobs that are due run after a reply, and once a week the start text asks Hermes to bring the notes up to date. README.md (Jobs) says what each one does; `node "<package folder>/scripts/jobs.js" --host hermes --status` shows when each last ran, and in place of `--status`, `--off weekly` turns both weekly jobs off, `--off cleanup` only the move of old files, and `--on` turns them on again.

Coming from an older version: put the new package folder in place of the old one and run setup again, so Hermes gets the adapter of the same version. The notes folder is never changed by an update, and the weekly jobs stay off until you say yes to them. When your rules page still has the starter rules of an older version exactly as they came, setup says so; run it again with `--new-rules yes` and the nine new ones take their place, with the old page kept whole in `Continuum Archive`. README.md (Coming from an older version) says how to take over the new rules and the two new skill notes by hand.

It does not edit Hermes's `config.yaml`. It prints the steps left:

1. Turn the plugin on: `hermes plugins enable continuum`. On Hermes Agent 0.23.1 the running gateway picks the plugin up at once and says so. On 0.23.3, with no gateway running, the answer was "Plugin continuum enabled." If that command is missing or fails on your install, add `continuum` under `plugins:` `enabled:` in Hermes's config.yaml by hand. Skipped when it is already there.
2. With `--digests full`: raise `hooks.output_spill.max_chars` to at least 100000, or Hermes cuts the start context.
3. Restart the Hermes gateway and the dashboard.
4. Ask "What are my standing rules?" If the answer says nine rules from your vault, Continuum is working. (Notes from an older version keep their own number of rules.)

## Check

```powershell
node "<package folder>\scripts\status.js" --host hermes --hermes-home "<Hermes home folder>"
```

On a Mac: `node "<package folder>/scripts/status.js" --host hermes --hermes-home "$HOME/.hermes"`.

Read-only. PASS or FAIL for node, the config, the vault and START HERE.md, the adapter, its sidecar and scripts, the adapter version against the package version, and whether continuum is enabled in config.yaml ("cannot tell" when the file cannot be read); an INFO line gives the spill limit.

## Remove

```powershell
node "<package folder>\scripts\setup.js" --host hermes --hermes-home "<Hermes home folder>" --remove
```

Moves the adapter to `<Hermes home>\backups\plugins\continuum-<time>\`. The vault and the config are left untouched. Restart the gateway.

## Where Hermes finds the notes

Hermes does not work from inside your notes folder, so Continuum names the folder for it: once in the start text and once after each message's loaded-note or search text. On a computer with more than one Continuum notes folder (one for Claude, one for Codex, one for Hermes), this is what keeps Hermes in its own.

## How the gate looks in Hermes

| Hermes tool | Gate sees | Result |
| --- | --- | --- |
| `terminal` | `Bash` with the command, read from the full path in `workdir`; without a full `workdir` path, from the notes folder | shell rules (PowerShell and sh) |
| `write_file` | `Write` with path and content | dated copy of a vault note; emptying a note or a duplicate new note asks |
| `patch` | `Edit` (old/new text under common field names), otherwise `Write` with unknown content | dated copy; allowed |
| anything else | its own name | only `mcp__<server>__<action>` names are classified |

Gate answers: ask becomes Hermes's own Yes/No approval card (`rule_key` `continuum:<level>`), deny becomes a block, allow passes. The dated copy is made before the card is shown. A yes given ahead of time in chat is recorded with `node "<package folder>\scripts\approve.js" --host hermes <level> "<words>"`. Money is always refused.

## Limits

- Version 0.9.0 (each note once per conversation, the jobs, the nine starter rules) was tested with the adapter and the Node scripts, not yet in a real Hermes. The tests below are of earlier versions, which started with twelve rules.
- Hermes tells a plugin nothing when it compresses a long chat. Continuum then still counts a note as loaded; the line it gives says to open the file when the text is no longer there.
- Tools other than `terminal`, `write_file` and `patch` are not classified unless they are named `mcp__<server>__<action>`; the mail, outside-system and money gates depend on tool names Hermes may not use.
- The exact `patch` argument shape is not known; an unknown shape is copied and allowed, never asked.
- The install, the check and step 1 were run on a real Hermes Agent (0.23.1 and 0.23.2, Windows, 2026-11-18), and so were the loading hooks: in `hermes chat` the start page and the rules note were loaded, the twelve rules came back, and a session record was written to Log/sessions when the chat ended. The gate ran there too: a delete and a real split of a large note each brought Hermes's approval card with the reason that starts with [continuum]; Deny stopped the command, and Allow once let it run with a copy kept first. A linked note, a search with no lookup word and the split itself gave the right answers.
- On a Mac the install, the check and step 1 were run on one computer (Hermes Agent 0.23.3 from the command line, macOS 14, Intel, 2026-11-23), and so were the loading hooks: asked "What are my standing rules?" twice in one-shot mode (`hermes -z`), Hermes answered both times with the twelve rules from the vault, and a session record was written to Log/sessions each time. Not run on a Mac: the gate (no delete, note edit or approval card was tried there), a chat that is not one-shot, the gateway and the dashboard, the Hermes desktop app, a Mac with an Apple chip, macOS 15 or later.
- Up to 0.8.0 the check could answer "continuum under plugins: enabled: in config.yaml: no", and setup could list "Turn the plugin on" as a step left, while the plugin was on: Hermes 0.23.3 writes `enabled:` inside `plugins:` after a comment block that starts at the left edge, and Continuum stopped reading at that comment. Fixed in 0.8.1. Only the check and the list of steps were wrong; Hermes itself had the plugin on. 0.8.1 also reads a list written on one line (`enabled: [a, b]`) by its entries only, so a comment after the list is no longer read as an entry.
- Up to 0.8.1 the gate read every `terminal` command as if it ran in the notes folder. A command with a word the gate looks for (`git stash`, `git checkout`, `rm`, `mv`, a `>` redirect) was asked about as a change to the notes, even when it ran in another folder. In a scheduled Hermes job, where nobody can answer the card, it was refused. Fixed in 0.8.2: a `terminal` call that names its folder in `workdir`, with a full path, is read from that folder. A full path here is a path on the same computer that starts at the drive, such as `C:\work\project`, or on a Mac at `/`. A relative path, a path with spaces around it, `~`, a network path and, on Windows, a `/c/...` path are not used. A call without a full `workdir` path is still read from the notes folder. Continuum cannot see which folder Hermes is in. For work in another folder, have Hermes put a full path in `workdir`. A command that changes a note, or a folder inside the notes, is asked about as before. Found and tested on Windows 11 with Hermes Agent 0.23.3 (2026-12-04): after the fix, a scheduled job made three commits in its work folder and nothing was refused. Not tested on a Mac.
- Installing Hermes itself is outside Continuum. On that Intel Mac it needed Apple's command line tools. Hermes's Python part `cryptography` 50.0.2 was built from source there, and the install failed until OpenSSL 3.5.9 was built into a folder in the home folder and Hermes's installer was run with `OPENSSL_DIR="<that folder>" OPENSSL_STATIC=1` in front of it.
- If the Hermes desktop app answers "Session unavailable" to every message, run `hermes status`. When Model reads "(not set)", pick a model first with `hermes model`. In the test of 2026-11-18 the app kept showing the notice with the plugin switched off and with a model set, while `hermes chat` in a terminal worked on the same computer. The cause of the notice is not known.
