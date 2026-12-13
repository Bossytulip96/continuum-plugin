'use strict';
const fs = require('fs');
const C = require('./lib/config');
const V = require('./lib/vault');
const { LEVELS } = require('./approve');
const F = require('./lib/filing');
const J = require('./lib/jobs');
const P = require('./lib/parts');
const S = require('./lib/session');
const { SIGNS } = require('./lib/own-commands');

// How a note is found. In the start text, not only in the starter notes, because an existing notes folder never
// gets new starter notes; and ahead of the start page and the rules, so that when a host keeps only the start of
// this text a long start page or long rules do not push it out. Only the short warning lines come before it.
// It is left out only when both hold: the loaded rules say it themselves (SAID: two sentences of starter rule 7),
// and the whole start text fits in what the host keeps (KEEPS; on Codex the installed limit; on Claude ten parts),
// so that rule does reach the assistant. Said twice it would only use up start text. Reword or remove either
// sentence, or let the start text outgrow the host, and the block is back.
const SAID = ['One note read is not the notes checked', 'I could not find a definite answer'];
// The Claude app hands over a hook's output as a short preview once it passes 10,000 characters (seen November 2026),
// which is why its start text comes in parts (lib/parts.js); Hermes spills above its own setting, 16,000 by default.
// The smallest is used for every output that is not in parts.
const KEEPS = 10000;
const KEPT = 'Continuum itself keeps a dated copy of a note before every change with the file tools; make none yourself.';
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const block = (name, body) => ({ name, open: piece => '[continuum] ' + name + piece + '\n\n', body });
const line = text => ({ name: 'a line', open: () => '', body: text });
const FINDING = block('Finding notes', 'A note reaches you by its lookup words (when_to_use words in the message: ' +
  'it is loaded for you), by a link from another note (open it yourself) or by search (no lookup word, nothing loaded: ' +
  'search every note yourself, the folder ' + V.ARCHIVE + ' included). When the person asks about or refers to something the notes may hold, read each note in ' +
  'full and follow its links to the end (a note already read is an end) before you answer or state a fact. Then give ' +
  'the correct answer, or "I could not find a definite answer" with where you looked.');

// The start text as blocks, built without writing anything (status.js measures it too). say: what the jobs add
// ({ first, block }). whole: the notes that went in uncut, so prompt-route need not load them again.
function build(c, entries, say = { first: [], block: null }) {
  const onCodex = C.host.isCodex();
  // Loaded text is never cut silently: F.fit keeps whole lines and says what is missing and where it is. In parts
  // (Claude) nothing is cut: what does not fit in ten of them is named.
  const limit = P.number ? Infinity : c.inject.maxNoteChars;
  // A start page that was renamed, deleted or archived costs its own text only, never the rest.
  let page;
  try { page = F.fit(fs.readFileSync(C.vaultPath(c, c.inject.startPage), 'utf8'), limit, c.inject.startPage); } catch (e) {
    if (e.code !== 'ENOENT') C.logError(e);
    page = 'The start page ' + c.inject.startPage + (e.code === 'ENOENT' ? ' was not found in the notes folder' : ' could not be read (' + (e.code || e.message) + ')') + ', so none was loaded. Tell the person in one line.';
  }
  let agreements = null;
  try { agreements = fs.readFileSync(C.vaultPath(c, 'Knowledge', 'Working Agreements.md'), 'utf8'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const wa = F.agreements(agreements);
  let rules = wa.rules;
  const whole = [];
  // Vaults built by other systems keep their rules in another layout (for example "## 1. ..." headings).
  // Without numbered lines under "## Standing rules", the whole note goes in, and prompt-route is told
  // so (only when it went in uncut), so the first message does not load it a second time.
  if (!rules.length) {
    const all = agreements === null ? null : F.fit(wa.whole, limit, 'Knowledge/Working Agreements.md');
    rules = agreements === null ? ['Knowledge/Working Agreements.md was not found, so no standing rules were loaded.']
      : ['(The full Knowledge/Working Agreements.md note follows: it has no numbered "## Standing rules" section.)', all];
    if (agreements !== null && all === wa.whole) whole.push({ rel: 'Knowledge/Working Agreements.md', text: agreements, body: all });
  }
  const digests = V.list(c, 'Log/sessions').filter(e => e.fm.type === 'session')
    .sort((a, b) => String(b.fm.updated || '').localeCompare(String(a.fm.updated || '')) || a.rel.localeCompare(b.rel))
    .slice(0, 5).map(e => ['about', 'machine', 'updated', 'status']
      .map(name => name + ': ' + String(e.fm[name] || '').replace(/[\r\n]/g, ' ')).join(' | '));
  // "What are my standing rules?" is how a person sees that setup worked, so the answer has to show it, however short
  // answers are by rule. Only with numbered rules: they can be counted.
  const how = wa.rules.length ? ['(Asked for the standing rules: say that there are ' + (NUMBERS[wa.rules.length] || wa.rules.length) +
    ' and that they are in Knowledge/Working Agreements.md, and name each in a few words, in as many lines as that takes.)'] : [];
  const context = [block('Start page', page), block('Standing rules', [...rules, ...how].join('\n\n'))];
  // Hermes does not work from inside the notes folder, so the text has to name it. Seen on a real Hermes on
  // 2026-11-18, on a computer with three folders whose names start with Continuum: Hermes guessed which one
  // was its own, and in another chat searched the home folder for a note by name. After the start page, so
  // the text still opens the way every host's start text does. Antigravity is the same when Continuum is a
  // plugin for every folder: a conversation with no folder open has nothing that names the notes folder (seen
  // on 2026-11-23: asked to change a note, Antigravity ran a check and read the settings file to find it).
  if (C.host.isHermes() || C.host.isAntigravity()) context.splice(1, 0, block('Notes folder', 'Your Continuum notes are in this folder:\n' +
    C.oneLine(c.vault) + '\nEvery note named in this text (Home.md, Knowledge/..., Log/...) is inside it. Use this folder for ' +
    'your Continuum notes; do not take another folder with a similar name for it. ' + KEPT));
  // On Claude in one line: in the first real runs it searched the whole user profile for a note, and made a copy of its
  // own, by a shell command, before it changed one.
  if (C.host.name() === 'claude') context.splice(1, 0, block('Notes folder', 'Your notes are in ' + C.oneLine(c.vault) + ' and nowhere else, so look for a note only there. ' + KEPT));
  // First, so a host limit on start text (Codex: additionalContextLimit) cannot drop them: an unfinished
  // split, notes over the load limit, then a line about the jobs. Each only when it applies.
  const first = [];
  for (const make of [() => F.unfinishedLines(c).map(l => l.text), () => [F.startLine(c, F.sizes(c, entries || V.list(c)))], () => say.first]) {
    try { first.push(...make()); } catch (e) { C.logError(e); }
  }
  const lead = first.filter(Boolean).map(line);
  context.unshift(...lead);
  if (say.block) context.push(block('Weekly memory update', say.block));
  // inject.digests "full": the text of the five newest files in Log/sessions (by modified time), each cut at
  // maxNoteChars, whatever their type: records brought over from another system carry no type and belong here too.
  // The default "summary" keeps the one metadata line per session above. A record that was moved to the archive a
  // moment ago is passed over.
  const recent = b => ({ ...b, recent: true });
  if (c.inject.digests === 'full') {
    const full = V.list(c, 'Log/sessions')
      .flatMap(e => { try { return [{ e, t: fs.statSync(e.file).mtimeMs }]; } catch (_) { return []; } })
      .sort((a, b) => b.t - a.t || a.e.rel.localeCompare(b.e.rel)).slice(0, 5)
      .map(({ e }) => ({ name: e.rel, open: piece => '--- ' + e.rel + piece + ' ---\n', body: F.fit(e.text, limit, e.rel) }));
    if (full.length) context.push(...[line('[continuum] Recent sessions (full text)'), ...full].map(recent));
  } else if (digests.length) context.push(recent(block('Recent sessions (metadata only)', digests.join('\n\n'))));
  context.push(block('Chat approval', chat(c, onCodex)));
  const loaded = rules.join('\n');
  let keeps = P.number ? P.PARTS * (P.SLICE - 600) : KEEPS;
  if (onCodex) { try { keeps = F.codexLimit(c); } catch (e) { C.logError(e); } }
  // Once a week the memory update takes room; on Codex the list of recent sessions gives way to it for that one start.
  if (onCodex && say.block && flat(context).length > keeps) context.splice(0, context.length, ...context.filter(b => !b.recent));
  if (!(SAID.every(s => loaded.includes(s)) && flat(context).length <= keeps)) context.splice(lead.length, 0, FINDING);
  return { blocks: context, whole };
}
const flat = blocks => blocks.map(P.whole).join('\n\n');
const textOf = c => flat(build(c).blocks);
// The host's own lines on approving in chat, always last.
function chat(c, onCodex) {
  // The gate's prompt text is read by the person, so this is the only place the model
  // learns the command behind "saying ok in chat for a whole kind of action".
  if (onCodex) {
    return ['Some actions are stopped by the Continuum gate with a reason that ' +
      'starts with [continuum]. Then ask the person one yes or no question in chat naming the exact action. ' +
      'Only after their yes, run the approve command the reason gives, alone: node "' +
      C.pluginPath('scripts', 'approve.js') + '" --host codex <level> "<their words>" (level is one of ' + LEVELS.join(', ') +
      '; their words go inside one pair of double quotes), then retry the call. That level ' +
      'is then allowed for ' + (C.ttl(c) / 3600000) + ' hour(s). The same command records a yes given ahead ' +
      'of time for a whole kind of action. Never run it without such words, never after a no, and never for money.',
      // A note delete took three questions on 2026-11-11: Codex made its own copy first, then bundled delete, check and
      // log into one command, which the gate classed system-change. The gate copies and logs by itself (shell-backup.js).
      // AGENTS.md in the notes folder has the long form; this text has to leave room for the person's own rules.
      'To delete, move or empty a note in the notes folder, run one plain command that does only that and names the note ' +
      'by its path, with no copy, check or log step added: Continuum makes the copy in .backups, before every change, and writes the log. Never ' +
      'ask the person to approve system-change for a note delete: that answer means the command was bundled with something ' +
      'else, so run the plain delete alone. The steps in AGENTS.md under "When the hooks did not run" apply only when no ' +
      '[continuum] text was loaded in this chat.'].join('\n\n');
  }
  if (C.host.isHermes()) {
    return 'For a gated action (deleting or emptying vault notes, sending mail, changing ' +
      'an outside system or settings, a note that duplicates another) Hermes shows the person its own Yes/No approval card ' +
      'with a reason that starts with [continuum]; the answer is theirs. Money is always refused. When the person says in chat ' +
      'that a whole kind of gated action may go ahead for a while, record their exact words by running this command alone: node "' +
      C.pluginPath('scripts', 'approve.js') + '" --host hermes <level> "<their words>" (level is one of ' + LEVELS.join(', ') +
      '). That level then skips the card for ' + (C.ttl(c) / 3600000) + ' hour(s). Never run it without such words, ' +
      'never after a No, and never for money.';
  }
  // Antigravity: the gate answers force_ask, so the person decides in Antigravity's own permission prompt, as in
  // Claude Code; the approve line carries --host antigravity because the model's shell does not select the host.
  const onAg = C.host.isAntigravity();
  return (onAg ? 'For a gated action Antigravity shows the person its own permission ' +
    'prompt with a reason that starts with [continuum]; the answer is theirs, and money is always refused. ' : '') +
    'When the person says in chat that a whole kind of gated action may go ahead ' +
    'for a while (for example "you may delete notes for the next hour"), record their exact words by running this command ' +
    'alone, with nothing chained to it: node "' + C.pluginPath('scripts', 'approve.js') + '" ' + (onAg ? '--host antigravity ' : '') + '<level> "<their words>" ' +
    '(level is one of ' + LEVELS.join(', ') + '; their words go inside one pair of double quotes: ' + SIGNS + '). ' +
    'That level then skips the permission prompt for ' + (C.ttl(c) / 3600000) + ' hour(s); it cannot be made ' +
    'shorter. If the person named a shorter time than that, tell them how long it will really last and run the command ' +
    'only on their yes. Never run it without such words from the person, never after they answered No at a prompt, ' +
    'and never for money.';
}
// Everything a session start does, once; the caller turns the blocks into one text or into parts.
function prepare(input, c) {
  // Another session, or the daily job, can write the index at the same moment: a failed rebuild must not cost the text.
  let entries;
  try { entries = V.buildIndex(c); } catch (e) { C.logError(e); }
  let say;
  try { say = J.startText(c, input, entries); } catch (e) { C.logError(e); }
  return build(c, entries, say);
}
// A new, cleared or compacted conversation holds no loaded notes; a resumed one still does. A note that went in with
// the start text counts as loaded only when all of it really went out.
function begin(input, c, whole) { try { S.begin(c, input.session_id, input.source, whole); } catch (e) { C.logError(e); } }
function start(input, c) {
  const { blocks, whole } = prepare(input, c);
  // Codex keeps only the first additionalContextLimit characters of this text; past that, it is said first.
  let text = flat(blocks);
  let keeps = Infinity;
  if (C.host.isCodex()) { try { keeps = F.codexLimit(c); const line = F.codexLine(c, text.length); if (line) text = line + '\n\n' + text; } catch (e) { C.logError(e); } }
  begin(input, c, whole.filter(e => text.slice(0, keeps).includes(e.body)));
  return P.output('SessionStart', text);
}
// The Claude app: the same blocks, spread over its hook parts.
function parts(input, c) {
  const { blocks, whole } = prepare(input, c);
  const packed = P.pack(blocks, (sent, left) => (left.length
    ? '[continuum] This did not fit in the start text. Open it with the Read tool and read all of it before you answer: ' + left.join('; ') : ''), 300);
  begin(input, c, packed.left.includes('Standing rules') ? [] : whole);
  return packed.slices;
}
if (require.main === module) P.main('SessionStart', start, parts);
module.exports = { start, build, textOf };
