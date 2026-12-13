'use strict';
// The two permission lines setup may add to Claude's user settings.json, each only on the person's yes: the notes
// folder in permissions.additionalDirectories (Claude reads it without asking), and one Edit rule in permissions.allow
// for files inside the notes folder (the app does not ask for every changed note). Nothing wider is ever added. The
// gate is not touched: Continuum still asks before a note is deleted, moved or emptied.
const fs = require('fs');
const path = require('path');
const C = require('./config');

const settingsFile = () => require('./claude-setup').settingsFile();
const plain = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
// Null when the file is not settings as Claude Code writes them; then it is left alone.
function read(file) {
  let data = null;
  try { data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim() || '{}') : {}; } catch (_) { /* left alone */ }
  if (!plain(data) || !(data.permissions === undefined || plain(data.permissions))) return null;
  const p = data.permissions || {};
  return Array.isArray(p.additionalDirectories ?? []) && Array.isArray(p.allow ?? []) ? data : null;
}
let copied = false; // one setup run keeps one copy: the file before its first change
const before = () => path.join(path.dirname(C.configPath()), 'claude-settings-before.json');
function write(file, data) {
  fs.mkdirSync(path.dirname(before()), { recursive: true });
  if (!copied && fs.existsSync(file)) fs.copyFileSync(file, before());
  copied = true;
  C.writeJson(file, data);
}
const kept = () => ' The file as it was is kept at ' + before() + '.';
const unread = file => 'Not added: ' + file + ' could not be read as Claude Code settings, so it was left alone.';
function allowFolder(c) {
  const file = settingsFile();
  const key = v => { const p = path.resolve(C.normalize(v)); return process.platform === 'win32' ? p.toLowerCase() : p; };
  const data = read(file);
  if (!data) return unread(file);
  const list = (data.permissions || {}).additionalDirectories ?? [];
  if (list.some(v => typeof v === 'string' && key(v) === key(c.vault))) return 'Claude Code already allows the vault folder (' + file + ').';
  const there = fs.existsSync(file);
  data.permissions = { ...(data.permissions || {}), additionalDirectories: [...list, c.vault] };
  write(file, data);
  return 'Added the vault to Claude Code\'s allowed folders (' + file + ').' + (there ? kept() : '');
}
// The rule for one folder and everything in it, the way Claude Code writes an absolute path: C:\Notes is //c/Notes.
// A network path, or a name with a sign that means something in such a rule, gets none: the app then simply asks.
function rule(folder) {
  let p = path.resolve(folder);
  if (process.platform === 'win32') {
    if (!/^[a-z]:\\/i.test(p)) return null;
    p = '/' + p[0].toLowerCase() + p.slice(2).split('\\').join('/');
  }
  return /[*?[\](){}!\\\r\n]/.test(p) || p.length < 4 ? null : 'Edit(/' + p.replace(/\/+$/, '') + '/**)';
}
// The rules this setup added, so Remove takes out exactly those and never one the person wrote. A change is written
// down here first, with open: true: rules are the ones that are or will be ours, out the ones that have to go. Only
// then the settings file is changed, and then the record is closed.
const noteFile = () => path.join(path.dirname(C.configPath()), 'claude-allow.json');
function record() {
  const list = v => (Array.isArray(v) ? v.filter(r => typeof r === 'string') : []);
  try { const r = JSON.parse(fs.readFileSync(noteFile(), 'utf8')); return { rules: list(r.rules), out: list(r.out), open: r.open === true }; }
  catch (_) { return { rules: [], out: [], open: false }; }
}
const added = () => { const r = record(); return [...new Set([...r.rules, ...r.out])]; };
const open = (rules, out) => C.writeJson(noteFile(), { rules, out, open: true });
const close = rules => { if (rules.length) C.writeJson(noteFile(), { rules }); else forget(); };
// Puts a change right that was broken off between those steps (by setup, Remove and status): what had to go goes, what
// did not get in is not counted as ours, and what did is.
function settle(file = settingsFile()) {
  const r = record();
  if (!r.open) return;
  const data = read(file);
  if (!data) return; // a settings file that cannot be read: the record stays open
  if (takeOut(data, r.out)) write(file, data);
  const there = (data.permissions || {}).allow ?? [];
  close(r.rules.filter(x => there.includes(x)));
}
// Takes the rules out of settings data (changed in place); true when something went.
function takeOut(data, rules = added()) {
  const list = plain(data) && plain(data.permissions) ? data.permissions.allow : null;
  if (!Array.isArray(list) || !list.some(r => rules.includes(r))) return false;
  data.permissions.allow = list.filter(r => !rules.includes(r));
  if (!data.permissions.allow.length) delete data.permissions.allow;
  if (!Object.keys(data.permissions).length) delete data.permissions;
  return true;
}
const forget = () => { try { fs.unlinkSync(noteFile()); } catch (_) { /* none */ } };
// yes: exactly the rule for this notes folder is there; no: the one an earlier setup added is taken out.
function allowEditing(c, yes) {
  const file = settingsFile();
  settle(file);
  const data = read(file);
  if (!data) return unread(file);
  const was = JSON.stringify(data);
  let real = c.vault;
  try { real = fs.realpathSync.native(c.vault); } catch (_) { /* as spelled */ }
  // A folder reached through a link is checked under both names.
  const pair = [rule(c.vault), rule(real)];
  const wanted = yes && pair.every(Boolean) ? [...new Set(pair)] : [];
  const mine = added();
  const out = mine.filter(r => !wanted.includes(r));
  takeOut(data, out);
  const there = (data.permissions || {}).allow ?? [];
  const fresh = wanted.filter(r => !there.includes(r));
  if (fresh.length) data.permissions = { ...(data.permissions || {}), allow: [...there, ...fresh] };
  const ours = wanted.filter(r => fresh.includes(r) || mine.includes(r));
  if (JSON.stringify(data) !== was) { open(ours, out); write(file, data); }
  close(ours);
  if (!yes) return 'Claude asks before it changes a note, as before.';
  return wanted.length ? 'Claude may change files inside the vault without asking each time: ' + wanted.join(', ') + ' in ' + file + '.'
    : 'Claude will ask each time before it changes a note: the address of your notes folder has a sign, such as ( or [, or a place that cannot be written safely as a rule.';
}
module.exports = { allowFolder, allowEditing, rule, added, takeOut, open, settle, forget };
