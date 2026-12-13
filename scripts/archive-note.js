#!/usr/bin/env node
'use strict';
// Keeps the whole original of a note before it is rewritten as a short page or merged into another note: copies it,
// word for word, into Continuum Archive and compares the copy with the note. It only copies, so the gate lets it run.
//   node archive-note.js --dry-run "Knowledge/Roof.md"     say what would be copied, change nothing
//   node archive-note.js "Knowledge/Roof.md" ["..."]       copy one or more notes
//   node archive-note.js --renamed "<old>" "<new>"         a note that has a copy got another name or place
//   node archive-note.js --check "Knowledge/Roof.md"       after the rewrite: is it short, and is its original named?
const fs = require('fs');
const C = require('./lib/config');
const V = require('./lib/vault');
const A = require('./lib/archive');
const F = require('./lib/filing');
const D = require('./decision-log');

const USAGE = 'usage: archive-note.js [--dry-run|--check|--renamed] "<note, as a path inside the notes folder>" ["<another note>"]';
function copy(c, names, dry) {
  return names.map(name => {
    const r = A.copyNote(c, name, dry);
    if (!dry && !r.there) D.append(c, 'action: archive note', 'copy', 'copied whole and checked', r.rel + ' to ' + r.to);
    return (dry ? 'Dry run, nothing was copied: ' : r.there ? 'Already there, the same: ' : 'Copied whole and checked: ') +
      r.rel + ' (' + r.chars + ' characters, ' + r.bytes + ' bytes) to ' + r.to;
  });
}
// Read-only. The rewritten note must be short enough, still open by its lookup words, and name its original.
function check(c, name) {
  const p = A.place(c, name);
  const text = fs.readFileSync(p.file, 'utf8');
  const fm = V.readFm(text);
  // Written out with .md, as a [[link]] without it, or as a (link%20with.md). A copy's name ends with "up to" and a date.
  const named = [...text.replace(/%20/g, ' ').matchAll(/Continuum Archive\/[^\r\n\]|`"\u201c\u201d]*? up to \d{4}-\d{2}-\d{2}(?: \(\d+\))?/g)].map(m => m[0] + '.md').filter(rel => {
    try { return fs.statSync(C.vaultPath(c, rel)).isFile(); } catch (_) { return false; }
  });
  const own = named.filter(rel => A.copyOf(c, rel, p));
  const lost = A.copies(c, p).filter(rel => !own.some(o => o.toLowerCase() === rel.toLowerCase()));
  const problems = [
    text.length > F.PAGE ? 'it is ' + text.length + ' characters; a short page has ' + F.PAGE + ' or fewer' : '',
    p.rel.startsWith('Knowledge/') && !(fm && V.words(fm.when_to_use).length) ? 'its when_to_use words are gone, so it would not open by itself any more' : '',
    !/where the rest is/i.test(text) ? 'it has no list named "Where the rest is"' : '',
    !named.length ? 'it names no copy in ' + V.ARCHIVE + ' that exists'
      : !own.length ? 'the copy it names is of another note (' + named[0] + '); it has to name the whole copy of this one' +
        (fs.existsSync(C.vaultPath(c, A.source(named[0]) || '.')) ? '' : '. If this note had that name before, write it down first: ' + F.script('archive-note.js', '--renamed "' + A.source(named[0]) + '" "' + p.rel + '"')) : '',
    own.length && lost.length ? '"Where the rest is" has lost an earlier copy of this note: ' + lost.join(', ') : ''
  ].filter(Boolean);
  return { ok: !problems.length, lines: problems.length ? [p.rel + ' is not finished:', ...problems.map(x => '- ' + x)]
    : [p.rel + ' is a short page: ' + text.length + ' characters; its whole original is ' + own[own.length - 1]] };
}
function main(argv) {
  const flags = argv.filter(a => a.startsWith('--'));
  const names = argv.filter(a => !a.startsWith('--'));
  if (!names.length || flags.length > 1 || flags.some(f => !['--dry-run', '--check', '--renamed'].includes(f)) || (flags[0] === '--renamed' && names.length !== 2)) throw new Error(USAGE);
  const c = C.load();
  if (flags[0] === '--renamed') { console.log(A.renamed(c, names[0], names[1])); return; }
  if (flags[0] !== '--check') { copy(c, names, flags[0] === '--dry-run').forEach(l => console.log(l)); return; }
  const found = names.map(n => check(c, n));
  found.forEach(r => r.lines.forEach(l => console.log(l)));
  if (!found.every(r => r.ok)) process.exitCode = 1;
}
if (require.main === module) C.runCli(() => main(process.argv.slice(2)));
module.exports = { copy, check };
