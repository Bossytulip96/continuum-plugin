'use strict';
// The starter pages of an older version, still exactly as they came: setup may put the new ones in their place, on the
// person's yes (--new-rules yes). starter-before.json holds a digest of each whole page of every release before this one,
// without what setup filled in (name, computer, date) and without the two fields that count its use. Any other
// difference, one word anywhere, makes a page the person's own: it is not touched, and for the rules page the person is
// not asked either. The old pages are first kept whole in Continuum Archive.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');
const V = require('./vault');
const F = require('./filing');

const RULES = 'Knowledge/Working Agreements.md';
const START = 'START HERE.md';
const SPLIT = 'Knowledge/Skills/Split a large note.md'; // it says "never shorten", so it goes when the new rules come
const BEFORE = require('./starter-before.json');
const plain = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').map(l => l.trimEnd()).filter(l => !/^(?:last_used|times_used):/.test(l)).join('\n').trim();
const digest = text => crypto.createHash('sha256').update(plain(text)).digest('hex').slice(0, 24);
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch (_) { return ''; } };
// The name, computer and date that setup filled in are taken out again, as the two pages themselves name them.
function bare(text) {
  const set = text.match(/^Set (\d{4}-\d{2}-\d{2}) by (.+) on ([\w.-]+)\. /m);
  const page = text.match(/^This vault is (.+)'s working memory .* The current machine is ([\w.-]+)\.\s*$/m);
  const word = v => new RegExp('(?<![\\p{L}\\p{N}])' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'gu');
  const pairs = set ? [[set[1], '{{date}}'], [set[2], '{{person}}'], [set[3], '{{machine}}']] : page ? [[page[1], '{{person}}'], [page[2], '{{machine}}']] : [];
  return pairs.reduce((t, [value, name]) => t.replace(word(value), () => name), text);
}
const untouched = (text, name) => Boolean(text) && BEFORE[name].includes(digest(bare(text)));
// True when the rules page of this notes folder is still the one of an older version, as it came.
const old = vault => untouched(read(path.join(vault, ...RULES.split('/'))), RULES);

// Puts the new pages in place of untouched old ones. Returns the lines to print; changes nothing when they are not.
function renew(c) {
  if (!old(c.vault)) return ['The rules page was left as it is: it is not the untouched starter page of an older version.'];
  const A = require('./archive');
  const lines = [];
  const filled = name => fs.readFileSync(C.pluginPath('vault-skeleton', name), 'utf8')
    .replace(/\{\{(person|machine|date)\}\}/g, (_, n) => ({ person: c.person, machine: c.machine, date: C.date(c) })[n]);
  for (const name of [RULES, START]) {
    const file = C.vaultPath(c, name);
    const was = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0);
    const text = was.toString('utf8');
    if (!was.length) { lines.push(name + ' is not in the notes folder, so there was nothing to renew there.'); continue; }
    if (digest(bare(text)) === digest(fs.readFileSync(C.pluginPath('vault-skeleton', name), 'utf8'))) continue; // the same page as in this version
    if (!untouched(text, name)) { lines.push(name + ' has something of your own in it, so it was left as it is' + (/^\d+\. /m.test(text) ? ', with its old list of rules' : '') + '. The rules that count are in ' + RULES + '.'); continue; }
    const copy = A.copyNote(c, name);
    const fm = V.readFm(text) || {};
    let page = V.setFm(filled(name), { last_used: fm.last_used || '', times_used: Number(fm.times_used) || 0 });
    if (text.includes('\r\n')) page = page.replace(/\r?\n/g, '\r\n');
    if (!C.writeWhole(file, page, () => fs.readFileSync(file).equals(was))) throw new Error(name + ' changed meanwhile; it was left as it is');
    lines.push((name === RULES ? 'The ' + F.agreements(page).rules.length + ' new rules are in ' : 'Renewed: ') + name + '. The old page is kept whole: ' + copy.to);
  }
  // The two skill notes the new pages name, when the notes folder has none of that name; the old one they replace goes.
  for (const name of ['Make a short page', 'Weekly memory update'].map(n => 'Knowledge/Skills/' + n + '.md')) {
    const file = C.vaultPath(c, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try { fs.writeFileSync(file, filled(name), { encoding: 'utf8', flag: 'wx' }); lines.push('Added: ' + name); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  if (untouched(read(C.vaultPath(c, SPLIT)), SPLIT)) { A.move(c, SPLIT); lines.push('Moved to ' + V.ARCHIVE + ': ' + SPLIT); }
  require('../decision-log').append(c, 'action: starter rules', 'setup', 'renewed on the person\'s yes', lines.join(' '));
  return lines;
}
module.exports = { RULES, START, SPLIT, old, renew, digest };
