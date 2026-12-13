'use strict';
// Filing: no note is ever cut silently. A note that has grown too large becomes one short page that holds only what
// is true now, and its whole original is kept in Continuum Archive (scripts/archive-note.js makes and checks the copy).
const fs = require('fs');
const C = require('./config');
const V = require('./vault');

const PAGE = 9000; // a short page fits in one hook part on Claude, and in one message on every host
// A command of this package as the assistant should run it on this host (the host flag picks the config file).
const script = (name, args) => 'node "' + C.pluginPath('scripts', name) + '"' +
  (C.host.name() === 'claude' ? '' : ' --host ' + C.host.name()) + ' ' + args;
const command = (mode = '--dry-run <plan.json>') => script('split-note.js', mode);
// The steps of a starter skill note: the person's own copy when there is one, else the one in this package, because
// an existing notes folder never gets new starter notes.
function steps(c, name) {
  const own = c && C.vaultPath(c, 'Knowledge', 'Skills', name + '.md');
  return own && fs.existsSync(own) ? own : C.pluginPath('vault-skeleton', 'Knowledge', 'Skills', name + '.md');
}
function notice(total, kept, rel) {
  return '[continuum] This note is ' + total + ' characters and only the first ' + kept + ' were loaded. ' +
    'The rest is in the file ' + rel + '. Read the whole file yourself before relying on it. ' +
    'It needs a short page: the steps are in ' + steps(null, 'Make a short page') + '. ' +
    'Never shorten a note before its whole original is in ' + V.ARCHIVE + '.';
}
// Code fences, CommonMark style: an opener is 3 or more backticks or tildes (a backtick opener's info string has no
// backtick); only the same character, at least as many, with nothing after, closes it. inside[i]: fence line or within.
function fences(lines) {
  const inside = [];
  let open = null;
  for (const line of lines) {
    const b = String(line).replace(/\r?\n$/, '').replace(/\r$/, '');
    if (open) {
      inside.push(true);
      const m = b.match(/^ {0,3}(`+|~+)[ \t]*$/);
      if (m && m[1][0] === open.ch && m[1].length >= open.n) open = null;
      continue;
    }
    const m = b.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) { open = { ch: m[1][0], n: m[1].length }; inside.push(true); continue; }
    inside.push(false);
  }
  return { inside, open };
}
// The one place loaded text is held to the load limit: unchanged when it fits; otherwise cut at the last line
// break before the limit (or, with none, never inside a surrogate pair or before a character's combining marks),
// a code fence left open is closed, and a plain notice on its own lines says what is missing and where it is.
function fit(text, limit, rel) {
  text = String(text);
  if (text.length <= limit) return text;
  let at = text.lastIndexOf('\n', limit);
  if (at <= 0) {
    at = limit;
    const low = i => /[\uDC00-\uDFFF]/.test(text[i] || '');
    if (low(at)) at--;
    while (at > 0 && /^\p{M}/u.test(text.slice(at, at + 2))) { at--; if (low(at)) at--; }
  }
  const kept = text.slice(0, at).replace(/\r$/, '');
  const open = fences(kept.split('\n')).open;
  return kept + (open ? '\n' + open.ch.repeat(open.n) : '') + '\n\n' + notice(text.length, kept.length, rel);
}
// The Working Agreements as session start loads them: the numbered standing rules, or else the whole note
// without its frontmatter.
function agreements(text) {
  if (text === null || text === undefined) return { rules: [], whole: null };
  const section = text.match(/^## Standing rules\s*\r?\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/m);
  const rules = section ? section[1].split(/\r?\n/).filter(line => /^\d+\.\s/.test(line)) : [];
  return { rules, whole: text.replace(/^﻿?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').trim() };
}
// Notes a session can load whole: the start page, the Working Agreements, and every Knowledge note routing can pick.
function routable(e) {
  return Boolean(V.readFm(e.text)) && V.words(e.fm.when_to_use).length > 0 && !/^(parked|superseded)$/i.test(e.fm.status || '');
}
function sizes(c, entries = V.list(c)) {
  const limit = c.inject.maxNoteChars;
  const start = C.vaultPath(c, c.inject.startPage);
  const rows = [];
  for (const e of entries) {
    const wa = e.rel === 'Knowledge/Working Agreements.md';
    if (!(e.file === start || wa || (e.rel.startsWith('Knowledge/') && routable(e)))) continue;
    // The same text the loader emits: for the rules note, its numbered standing rules as session start joins them,
    // or the whole note without frontmatter when it has none.
    const a = wa ? agreements(e.text) : null;
    const chars = a ? (a.rules.length ? a.rules.join('\n\n').length : a.whole.length) : e.text.length;
    if (chars < limit * 0.8) continue;
    rows.push({ rel: e.rel, name: e.name, chars, pct: Math.round(chars * 100 / limit), state: chars > limit ? 'over' : 'close' });
  }
  return rows.sort((a, b) => b.chars - a.chars || a.rel.localeCompare(b.rel));
}
// The status section, one line each; "none" when clean.
function report(c, rows = sizes(c)) {
  const head = 'note sizes (limit ' + c.inject.maxNoteChars + ' characters): ';
  const lines = !rows.length ? [head + 'none over the limit or close to it']
    : [head + rows.filter(r => r.state === 'over').length + ' over, ' + rows.filter(r => r.state === 'close').length + ' close'].concat(
      rows.map(r => (r.state === 'over' ? 'over the limit: ' : 'close to the limit: ') + r.rel + ', ' + r.chars + ' characters (' + r.pct + '%)'));
  const codex = codexStart(c);
  if (codex) lines.push('codex start text: ' + codex.chars + ' characters, Codex loads only the first ' + codex.limit + ' (largest part: ' + codex.rel + ')');
  return lines;
}
// The start page and the rules are the person's own words: they are shortened only with the person.
const theirs = (c, rel) => rel === c.inject.startPage || rel === 'Knowledge/Working Agreements.md';
// The session-start line, only when a loadable note is over the limit.
function startLine(c, rows) {
  const over = rows.filter(r => r.state === 'over');
  if (!over.length) return null;
  const own = over.filter(r => theirs(c, r.rel));
  const rest = over.filter(r => !theirs(c, r.rel));
  const how = [];
  if (rest.length) {
    how.push(C.jobs(c).memory ? 'The weekly memory update makes a short page of each' + (own.length ? ' other note' : '') + (C.host.name() === 'claude' ? '.' : '; until then read such a note from its file.')
      : 'Tell the person in one line that these notes need a short page, and make it when they say so; the steps are in ' + steps(c, 'Make a short page') + '.');
  }
  if (own.length) {
    how.push('Tell the person in one line that ' + own.map(r => r.name).join(' and ') + (own.length > 1 ? ' have' : ' has') +
      ' grown too large; only they decide what goes. Copy it whole first with ' + script('archive-note.js', '"' + own[0].rel + '"') + '.');
  }
  // On Claude a note arrives whole up to about 88,000 characters (lib/parts.js); long is still long.
  return '[continuum] ' + (C.host.name() === 'claude' ? 'Notes that have grown long: ' : 'Notes too large to load whole: ') + over.slice(0, 3).map(r => r.rel + ' (' + r.chars + ' characters)').join(', ') +
    (over.length > 3 ? ' and ' + (over.length - 3) + ' more' : '') + (C.host.name() === 'claude' ? '; a note counts as long from ' + c.inject.maxNoteChars + ' characters on. ' : '; the load limit is ' + c.inject.maxNoteChars + '. ') + how.join(' ');
}
// Shell text -> commands -> words, with quotes taken off, comments dropped, and ; && || | & and line breaks between commands.
function commands(text) {
  const out = [];
  let words = []; let word = null; let quote = null;
  const push = () => { if (word !== null) { words.push(word); word = null; } };
  const end = () => { push(); if (words.length) out.push(words); words = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = null; else word += ch; continue; }
    if (ch === '"' || ch === "'") { quote = ch; word = word === null ? '' : word; continue; }
    // A line continuation (bash \, PowerShell `, cmd ^ right before a line break) joins the next line to this command.
    if (/[\\`^]/.test(ch) && /^\r?\n/.test(text.slice(i + 1, i + 3))) { push(); i += text[i + 1] === '\r' ? 2 : 1; continue; }
    if (ch === '#' && word === null) { while (i + 1 < text.length && text[i + 1] !== '\n') i++; continue; }
    if (/[;&|\r\n]/.test(ch)) { end(); continue; }
    if (/\s/.test(ch)) { push(); continue; }
    word = (word === null ? '' : word) + ch;
  }
  end();
  return out;
}
// The gate: a run of split-note.js is a dry run only when --dry-run is an argument of that same command. A bare run
// (usage) and --help change nothing. Everything else rewrites notes.
// A command handed to another shell as one quoted string (bash -c "...", powershell -Command "...") is read the same way.
function realSplit(text) {
  return commands(String(text)).some(words => words.some(w => /\s/.test(w) && /split-note\.js/i.test(w) && realSplit(w)) || direct(words));
}
function direct(words) {
  {
    const k = words.findIndex(w => /(?:^|[\\/])split-note\.js$/i.test(w));
    if (k < 0) return false;
    const args = [];
    for (let i = k + 1; i < words.length; i++) {
      if (/^--host$/i.test(words[i])) { i++; continue; }
      if (!/^--host=/i.test(words[i])) args.push(words[i]);
    }
    if (args.includes('--dry-run')) return false;
    return !(args.length === 0 || (args.length === 1 && /^(?:--help|-h)$/.test(args[0])));
  }
}
// The lock, the journal and the attention list live in split-state.js; these are the lines status and session start show.
const unfinishedLines = c => require('./split-state').lines(c);
// Codex keeps only the first additionalContextLimit characters of the start text: the one Continuum installed for
// this vault (project hooks file, then the user one), else the template's value.
function codexLimit(c) {
  const S = require('./codex-setup');
  for (const file of [S.projectFile(c.vault), S.userFile()]) {
    try {
      const groups = (S.readHooks(file).hooks || {}).SessionStart || [];
      for (const h of groups.flatMap(g => g.hooks || [])) if (S.ours(h) && Number.isSafeInteger(h.additionalContextLimit)) return h.additionalContextLimit;
    } catch (_) { /* missing or unreadable: try the next */ }
  }
  try {
    const t = JSON.parse(fs.readFileSync(C.pluginPath('hooks', 'codex-hooks.json'), 'utf8'));
    return t.hooks.SessionStart[0].hooks[0].additionalContextLimit || 10000;
  } catch (_) { return 10000; }
}
function codexLine(c, length) {
  const limit = codexLimit(c);
  const make = n => '[continuum] This start text is ' + n + ' characters and Codex loads only the first ' + limit + ', so the end is missing. ' +
    'Read START HERE.md and Knowledge/Working Agreements.md from the notes folder yourself before answering. Tell the person in one line ' +
    'that the start page or the rules have grown too large for Codex; only they decide what goes, and the whole copy comes first: ' +
    script('archive-note.js', '"' + c.inject.startPage + '"') + '.';
  if (length <= limit) return null;
  let line = make(length);
  for (let i = 0; i < 2; i++) line = make(length + line.length + 2);
  return line;
}
// On Codex only: the start text Continuum would emit, measured, with the larger of the start page and the rules.
function codexStart(c) {
  if (!C.host.isCodex()) return null;
  const text = require('../session-start').textOf(c);
  const limit = codexLimit(c);
  const line = codexLine(c, text.length);
  if (!line) return null;
  const size = rel => { try { return fs.readFileSync(C.vaultPath(c, rel), 'utf8').length; } catch (_) { return 0; } };
  const rel = size(c.inject.startPage) >= size('Knowledge/Working Agreements.md') ? c.inject.startPage : 'Knowledge/Working Agreements.md';
  return { chars: text.length + line.length + 2, limit, rel };
}
module.exports = { PAGE, script, command, steps, theirs, notice, fences, fit, agreements, sizes, report, startLine, commands, realSplit, routable,
  unfinishedLines, codexLimit, codexLine, codexStart };
