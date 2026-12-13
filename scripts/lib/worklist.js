'use strict';
// The worklist of the weekly memory update, made by code so that the update finds its work: long notes, pairs of
// notes that open on the same words, and notes that hold a dated line under older text. At most 20 lines. What the
// assistant has looked at and recorded as done is not listed again until the note changes; a long note stays listed.
const C = require('./config');
const V = require('./vault');
const F = require('./filing');
const S = require('./session');

const MOST = 20;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const DATES = [
  [/\b(\d{4})-(\d{2})-(\d{2})\b/, m => [m[1], m[2], m[3]]],
  [new RegExp('\\b' + MONTH + '\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b', 'i'), m => [m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2]]],
  [new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+' + MONTH + ',?\\s+(\\d{4})\\b', 'i'), m => [m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[1]]],
  [/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/, m => [m[3], m[1], m[2]]],
  [/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/, m => [m[3], m[2], m[1]]]
];
const CHANGE = /\b(?:correct(?:ed|ion)|chang(?:ed|e)|moved|updated?|now|no longer|since|instead|replaced)\b/i;
// Year, month and day as one sortable text; a number above 12 is no month, so then it is the day. '' when it is no date.
function stamp([y, m, d]) {
  let [month, day] = [Number(m), Number(d)];
  if (month > 12 && day <= 12) [month, day] = [day, month];
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  return String(y) + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}
// The date of a line that reads as a later word on what stands above it: a date opens the line, or the line speaks of
// a change and holds a date. With more than one, the latest counts. '' for any other line.
function dated(line) {
  let opens = false;
  const found = [];
  for (const [rx, parts] of DATES) {
    for (const m of line.matchAll(new RegExp(rx.source, rx.flags + 'g'))) {
      const date = stamp(parts(m));
      if (!date) continue;
      found.push(date);
      if (/^[\s>*_~([\]-]*(?:(?:update|updated|corrected|correction|changed|since|as of|on)[\s:]*)?$/i.test(line.slice(0, m.index))) opens = true;
    }
  }
  return found.length && (opens || CHANGE.test(line)) ? found.sort().pop() : '';
}
const body = text => String(text).replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
// The newest dated line of a note that stands under text without a date, with how many there are; null when none does.
function newest(text) {
  const before = text.length - body(text).length;
  const first = text.slice(0, before).split('\n').length - 1;
  let older = false;
  let best = null;
  let count = 0;
  body(text).split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || /^\s*(?:#{1,6}\s|---|\|[\s|:-]+\|?$)/.test(line)) return;
    const date = dated(line);
    if (!date) { older = true; return; }
    if (!older) return;
    count++;
    if (!best || date >= best.date) best = { date, line: first + i + 1, text: line.trim() };
  });
  return best && { ...best, count };
}
const SMALL = new Set('the and for with from that this what when where which who how are was were has have had not our your his her its their note notes about into one two new all any can did does get got use used'.split(' '));
const bag = text => new Set(V.words(text).filter(w => w.length > 2 && !SMALL.has(w)).map(w => (w.length > 4 ? w.replace(/s$/, '') : w)));
// Strong: most of the words of the shorter list are in the other one, and it is more than one word by chance.
function strong(a, b) {
  const both = [...a].filter(w => b.has(w));
  const least = Math.min(a.size, b.size);
  return least && both.length / least >= 0.6 && (both.length >= 2 || least === 1) ? both : null;
}
function pairs(notes) {
  const bags = notes.map(e => [bag(e.fm.when_to_use), bag(e.fm.about)]);
  // Only notes that share a word are compared, so a thousand notes stay quick; a word in very many notes says little.
  const found = new Map();
  for (const k of [0, 1]) {
    const at = new Map();
    bags.forEach((b, i) => b[k].forEach(w => { if (!at.has(w)) at.set(w, []); at.get(w).push(i); }));
    for (const list of at.values()) {
      if (list.length > 40) continue;
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        const id = list[i] + '|' + list[j];
        if (found.has(id)) continue;
        const words = strong(bags[list[i]][k], bags[list[j]][k]);
        if (words) found.set(id, { a: notes[list[i]], b: notes[list[j]], words });
      }
    }
  }
  return [...found.values()].sort((x, y) => y.words.length - x.words.length || x.a.rel.localeCompare(y.a.rel));
}
const clip = (text, n) => (text.length > n ? text.slice(0, n).trimEnd() + ' ...' : text);
// seen: { id: mark } of what was recorded as done. Gives { lines, ids }: ids are the notes and pairs to mark later.
function build(c, entries, seen = {}) {
  const all = entries || V.list(c);
  const notes = all.filter(e => /^(?:Knowledge|Reference|notes-and-ideas)\//.test(e.rel) && e.name !== 'README' && !F.theirs(c, e.rel) &&
    V.readFm(e.text) && !/^(?:parked|superseded)$/i.test(e.fm.status || ''));
  const mark = new Map(notes.map(e => [e.rel, S.mark(e.text)]));
  const fresh = (id, rels) => seen[id] !== rels.map(r => mark.get(r)).join('+');
  const long = F.sizes(c, all).filter(r => r.state === 'over' && !F.theirs(c, r.rel))
    .map(r => ({ line: 'long: ' + r.rel + ', ' + r.chars + ' characters' }));
  const overlap = pairs(notes).map(x => ({ id: x.a.rel + ' + ' + x.b.rel, rels: [x.a.rel, x.b.rel],
    line: 'overlap: ' + x.a.rel + ' and ' + x.b.rel + ' (both: ' + x.words.slice(0, 6).join(', ') + ')' })).filter(x => fresh(x.id, x.rels));
  const later = notes.map(e => ({ e, n: newest(e.text) })).filter(x => x.n).sort((x, y) => y.n.date.localeCompare(x.n.date) || x.e.rel.localeCompare(y.e.rel))
    .map(x => ({ id: x.e.rel, rels: [x.e.rel], line: 'dated: ' + x.e.rel + ', line ' + x.n.line + (x.n.count > 1 ? ' (the newest of ' + x.n.count + ')' : '') + ': ' + clip(C.oneLine(x.n.text), 90) }))
    .filter(x => fresh(x.id, x.rels));
  // Each kind gets its room; what one kind does not need goes to the next.
  const picked = long.slice(0, 4);
  picked.push(...overlap.slice(0, Math.max(6, MOST - picked.length - later.length)));
  picked.push(...later.slice(0, MOST - picked.length));
  return { lines: picked.map(x => '- ' + x.line), keys: picked.map(x => x.id || ''), ids: Object.fromEntries(picked.filter(x => x.id).map(x => [x.id, x.rels])), more: long.length + overlap.length + later.length - picked.length };
}
// The marks of listed notes as they are now: what the assistant leaves after its work counts as looked at.
function marks(c, ids) {
  const out = {};
  for (const [id, rels] of Object.entries(ids || {})) {
    try { out[id] = rels.map(r => S.mark(require('fs').readFileSync(C.vaultPath(c, r), 'utf8'))).join('+'); } catch (_) { /* gone */ }
  }
  return out;
}
module.exports = { MOST, dated, newest, pairs, build, marks };
