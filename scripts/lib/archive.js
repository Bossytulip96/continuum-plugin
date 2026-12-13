'use strict';
// The folder Continuum Archive inside the notes folder: the whole original of a note that became a short page
// (copyNote, for scripts/archive-note.js) and, every week, what is older than two weeks (cleanup, for lib/jobs.js).
// Same folder names as in the notes folder. Nothing is ever deleted or overwritten: a copy is compared with its
// original, a moved file is checked on arrival, and on any doubt a thing stays where it is.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');
const V = require('./vault');
const ST = require('./split-state');

const KEEP_DAYS = 14;
const OPEN_DAYS = 30; // a digest no host ever closed (Antigravity never does) counts as closed after this
const DAY = 86400000;
const slash = p => p.split(path.sep).join('/');
const days = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY);
const ago = (c, n) => new Date(Date.parse(C.date(c) + 'T00:00:00Z') - n * DAY).toISOString().slice(0, 10);
// Never overwrite: "name (2).md" when the name is taken.
function free(file) {
  const x = path.parse(file);
  let to = file;
  for (let i = 2; fs.existsSync(to); i++) to = path.join(x.dir, x.name + ' (' + i + ')' + x.ext);
  return to;
}
// Claude keeps a memory folder of its own per project, outside the notes: <claude folder>/projects/<project>/memory.
function claudeMemory(file) {
  if (C.host.name() !== 'claude') return null;
  const projects = path.join(path.dirname(require('./claude-setup').settingsFile()), 'projects');
  const rel = C.covers(projects, file) ? slash(C.relative(projects, file)) : '';
  const m = rel.match(/^([^/]+)\/memory\/(.+\.md)$/i);
  return m && !m[2].includes('..') ? 'Claude memory/' + m[1] + '/' + m[2] : null;
}
// Where the whole copy of a note goes, as a path inside the notes folder; throws in plain words when it is no note.
function place(c, name) {
  const file = C.resolveTarget(c, name, c.vault);
  const inVault = C.covers(c.vault, file) ? slash(C.relative(c.vault, file)) : null;
  const rel = inVault || claudeMemory(file);
  if (!rel || !/\.md$/i.test(rel)) throw new Error(name + ' is not a note in your notes folder; nothing was copied');
  if (inVault && (inVault.split('/').some(s => s.startsWith('.')) || inVault.toLowerCase().startsWith(V.ARCHIVE.toLowerCase() + '/'))) {
    throw new Error(name + ' is already a kept copy; nothing was copied');
  }
  if (!fs.existsSync(file)) throw new Error(name + ' was not found; nothing was copied');
  return { file, rel, to: V.ARCHIVE + '/' + rel.replace(/\.md$/i, '') + ' up to ' + C.date(c) + '.md' };
}
// Which note an archived copy was made of: its name holds the path the note had. '' for any other file.
const source = to => { const m = String(to).match(/^Continuum Archive\/(.+) up to \d{4}-\d{2}-\d{2}(?: \(\d+\))?\.md$/i); return m ? m[1] + '.md' : ''; };
// Renames that were written down (archive-note.js --renamed), old path to new path, in a small file in the archive.
const renamesFile = c => C.vaultPath(c, V.ARCHIVE, 'renamed.json');
function renames(c) {
  try { const r = JSON.parse(fs.readFileSync(renamesFile(c), 'utf8')); return r && typeof r === 'object' && !Array.isArray(r) ? r : {}; } catch (_) { return {}; }
}
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
// Every path this note has had: the present one, and those a written rename leads here from.
function paths(c, p) {
  const r = renames(c);
  const all = [p.rel];
  const has = rel => all.some(x => same(x, rel));
  for (let more = true; more;) {
    more = false;
    for (const [from, to] of Object.entries(r)) if (has(to) && !has(from)) { all.push(from); more = true; }
  }
  return all;
}
// An archived copy is one of this note only by its exact path, or by a rename that was written down. A note elsewhere
// with the same name or the same pattern field is another note.
const copyOf = (c, to, p) => paths(c, p).some(rel => same(rel, source(to)));
function copies(c, p) {
  return [...new Set(paths(c, p).map(rel => path.posix.dirname(rel)))].flatMap(folder => {
    let names = [];
    try { names = fs.readdirSync(C.vaultPath(c, V.ARCHIVE, folder)); } catch (_) { return []; }
    return names.map(n => path.posix.join(V.ARCHIVE, folder, n));
  }).filter(rel => copyOf(c, rel, p));
}
// Writes a rename down: the old path is gone, the new one is there, and the archive holds a copy of the old one.
function renamed(c, from, to) {
  const now = place(c, to);
  const was = slash(path.relative(c.vault, C.resolveTarget(c, from, c.vault)));
  if (fs.existsSync(C.vaultPath(c, was))) throw new Error(from + ' is still there, so it was not renamed; nothing was written down');
  if (!copies(c, { rel: was }).length) throw new Error(V.ARCHIVE + ' holds no copy of ' + from + '; nothing was written down');
  C.writeJson(renamesFile(c), { ...renames(c), [was]: now.rel });
  return 'Written down: ' + was + ' is now ' + now.rel + '; its archived copies belong to it.';
}
// Copies one note whole and compares the copy with the original, byte for byte.
function copyNote(c, name, dry) {
  const p = place(c, name);
  const bytes = fs.readFileSync(p.file);
  let to = C.vaultPath(c, p.to);
  const there = fs.existsSync(to) && fs.readFileSync(to).equals(bytes);
  if (!there) to = free(to);
  const out = { rel: p.rel, to: slash(path.relative(c.vault, to)), bytes: bytes.length, chars: bytes.toString('utf8').length, there };
  if (dry || there) return out;
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, bytes, { flag: 'wx' });
  if (!fs.readFileSync(to).equals(bytes)) { fs.unlinkSync(to); throw new Error('the copy of ' + p.rel + ' did not come out the same, so it was taken away again; the note is as it was'); }
  if (!fs.readFileSync(p.file).equals(bytes)) throw new Error(p.rel + ' changed while it was copied; run this again');
  return out;
}
// Every file under a folder of the notes, as paths inside the notes folder; a link is not followed and not moved.
function files(c, rel) {
  return fs.readdirSync(C.vaultPath(c, rel), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? files(c, rel + '/' + e.name) : e.isFile() ? [rel + '/' + e.name] : []);
}
// Something is being saved at this moment: no failure, it is left for the next run.
const busy = text => Object.assign(new Error(text), { code: 'EBUSY' });
// Copies a file to a name nobody else has: the copy fails when the name exists, also when it appeared this very
// moment (a rename would replace it on a Mac), and then the next name is tried.
function copyTo(from, wanted) {
  for (let i = 0; ; i++) {
    const to = free(wanted);
    try { fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); return to; } catch (e) { if (e.code !== 'EEXIST' || i >= 50) throw e; }
  }
}
// Moves one file: copy, compare, and only then take the original away. Taking away is done in two steps as well: the
// original gets a name of its own beside the copy and is compared once more, so a save that came in between is seen
// and goes back to its place. At every moment the text is whole in at least one of the two places.
function move(c, rel) {
  const from = C.vaultPath(c, rel);
  const wanted = C.vaultPath(c, V.ARCHIVE, rel);
  fs.mkdirSync(path.dirname(wanted), { recursive: true });
  const st = fs.statSync(from);
  const to = copyTo(from, wanted);
  const bytes = fs.readFileSync(to);
  if (!fs.readFileSync(from).equals(bytes)) {
    fs.unlinkSync(to);
    const now = fs.statSync(from);
    throw now.mtimeMs !== st.mtimeMs || now.size !== st.size ? busy(rel + ' changed meanwhile') : new Error(rel + ' did not arrive whole, so it stays where it is');
  }
  try { fs.utimesSync(to, st.atime, st.mtime); } catch (_) { /* the date is a nicety */ }
  const aside = to + '.' + crypto.randomBytes(6).toString('hex') + '.old';
  try { fs.renameSync(from, aside); } catch (e) { fs.unlinkSync(to); throw e; } // in use: it stays, and the copy goes
  if (fs.readFileSync(aside).equals(bytes)) { fs.unlinkSync(aside); return 1; }
  // Saved in between: back to its place; when something new stands there by now, it stays in the archive under its own name.
  try { fs.copyFileSync(aside, from, fs.constants.COPYFILE_EXCL); } catch (e) { if (e.code !== 'EEXIST') throw e; copyTo(aside, wanted); }
  fs.unlinkSync(aside);
  throw busy(rel + ' changed while it was moved, so it stays where it is');
}
// A dated folder whose files have all moved goes too; rmdir takes only an empty one.
function tidy(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) tidy(path.join(dir, e.name));
  try { fs.rmdirSync(dir); } catch (_) { /* something is still in it */ }
}
function oldDigests(c) {
  return V.list(c, 'Log/sessions').filter(e => {
    const date = String(e.fm.updated || '').slice(0, 10);
    if (e.fm.type !== 'session' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    return date < ago(c, e.fm.status === 'closed' ? KEEP_DAYS : OPEN_DAYS);
  }).map(e => e.rel);
}
// Dated folders under .backups. While a split holds its lock none moves; a folder with the journal of a split that
// is unfinished or needs attention stays, because its copies are still needed.
function oldBackups(c) {
  const dir = C.vaultPath(c, '.backups');
  if (!fs.existsSync(dir) || ST.readLock(c)) return [];
  const attention = ST.attention(c);
  if (attention.some(r => !/^\.backups\/\d{4}-\d{2}-\d{2}\//.test(r))) return [];
  const settled = ['finished', 'rolled back', 'recovered', 'resolved by the person'];
  const inside = name => { try { return fs.readdirSync(path.join(dir, name)); } catch (_) { return null; } }; // null: cannot be read, so it stays
  const needed = name => attention.some(r => r.startsWith('.backups/' + name + '/')) || !inside(name) || inside(name).some(batch => {
    const journal = path.join(dir, name, batch, 'split-journal.json');
    if (!fs.existsSync(journal)) return false;
    try { return !settled.includes(JSON.parse(fs.readFileSync(journal, 'utf8')).state); } catch (_) { return true; }
  });
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(e.name) && e.name < ago(c, KEEP_DAYS) && !needed(e.name))
    .map(e => '.backups/' + e.name);
}
// Home.md: an entry is a "- YYYY-MM-DD" line with the indented lines under it.
function entries(text, before = '9999') {
  const kept = [];
  const old = [];
  let heading = '';
  let current = null;
  let gone = false; // an old entry was just taken out, so the blank line after it goes too
  const lines = text.split('\n');
  // A blank line belongs to an entry when the next line that is not blank is an indented one.
  const goesOn = i => { while (i < lines.length && !lines[i].trim()) i++; return i < lines.length && /^[ \t]+\S/.test(lines[i]); };
  for (const [i, line] of lines.entries()) {
    const m = line.match(/^- (\d{4}-\d{2}-\d{2})\b/);
    if (/^#{2,} /.test(line)) heading = line.trim();
    if (m) {
      current = m[1] < before ? { month: m[1].slice(0, 7), heading, lines: [] } : null;
      if (current) { old.push(current); gone = true; }
    } else if (!/^[ \t]+\S/.test(line) && !(current && !line.trim() && goesOn(i))) current = null;
    if (current) { current.lines.push(line.replace(/\r$/, '')); continue; }
    if (line.trim()) gone = false;
    else if (gone && kept.length && !kept[kept.length - 1].trim()) continue;
    kept.push(line);
  }
  return { kept: kept.join('\n'), old: old.map(o => ({ month: o.month, heading: o.heading, text: o.lines.join('\n') })) };
}
// Which of the wanted entries a monthly file does not hold yet, counted, so two equal lines stay two lines.
function missing(wanted, text) {
  const have = entries(text.replace(/\r\n/g, '\n')).old.map(o => o.text);
  return wanted.filter(w => { const i = have.indexOf(w.text); if (i < 0) return true; have.splice(i, 1); return false; });
}
function oldHome(c) {
  const home = C.vaultPath(c, 'Home.md');
  if (!fs.existsSync(home)) return 0;
  const bytes = fs.readFileSync(home);
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) return 0;
  const { kept, old } = entries(text, ago(c, KEEP_DAYS));
  if (!old.length) return 0;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  require('../action-gate').backup(c, home);
  for (const month of new Set(old.map(o => o.month))) {
    const file = C.vaultPath(c, V.ARCHIVE, 'Home', 'Home ' + month + '.md');
    const wanted = old.filter(o => o.month === month);
    // Another computer may add to the same month at this moment: then nothing is replaced here, and the next run goes on.
    const now = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
    const then = now();
    const had = then || '# Home ' + month + eol + eol + 'Moved here from Home.md, word for word.' + eol;
    let add = '';
    let heading = null;
    for (const o of missing(wanted, had)) { // a run that stopped halfway does not add a line twice
      if (o.heading !== heading) { heading = o.heading; add += '\n' + (heading ? heading + '\n\n' : ''); }
      add += o.text + '\n';
    }
    if (add && !C.writeWhole(file, had + add.replace(/\n/g, eol), () => now() === then)) throw busy(path.basename(file) + ' changed meanwhile; Home.md is as it was');
    if (missing(wanted, fs.readFileSync(file, 'utf8')).length) throw new Error('a line of Home.md did not arrive in the archive; Home.md is as it was');
  }
  if (!C.writeWhole(home, kept, () => fs.readFileSync(home).equals(bytes))) throw busy('Home.md changed while its old lines were copied; it was left as it is');
  return old.length;
}
// The weekly cleanup. until: stop starting new moves after this moment (hosts that run it inside a hook); the next
// run goes on. A file another program holds open, or that another computer moved first, is simply left for next week.
function cleanup(c, until = Infinity) {
  const n = { digests: 0, backups: 0, home: 0, left: 0 };
  const problems = [];
  let done = true;
  const attempt = (key, fn) => {
    if (Date.now() > until) { done = false; return; }
    try { n[key] += fn(); } catch (e) {
      if (['EPERM', 'EBUSY', 'EACCES', 'ENOENT', 'ENOTEMPTY'].includes(e.code)) n.left++; else problems.push(e.message);
    }
  };
  for (const rel of oldDigests(c)) attempt('digests', () => move(c, rel));
  for (const folder of oldBackups(c)) {
    try {
      for (const rel of files(c, folder)) attempt('backups', () => move(c, rel));
      if (done) tidy(C.vaultPath(c, folder));
    } catch (e) { C.logError(e); n.left++; } // a folder that cannot be read is left for the next run, and the rest goes on
  }
  attempt('home', () => oldHome(c));
  if (problems.length) throw new Error(problems[0] + (problems.length > 1 ? ' (and ' + (problems.length - 1) + ' more)' : ''));
  return { done, note: n.digests + ' session digests, ' + n.backups + ' backup files and ' + n.home + ' lines of Home.md moved to ' + V.ARCHIVE +
    (n.left ? '; ' + n.left + ' in use and left for the next run' : '') };
}
module.exports = { KEEP_DAYS, days, copyNote, copyOf, copies, source, renamed, place, claudeMemory, entries, move, cleanup };
