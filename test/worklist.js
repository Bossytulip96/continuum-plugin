'use strict';
// The worklist of the weekly memory update: dated corrections under older text, notes that open on the same words, and
// long notes, made by code and handed over with the job. Real scripts against a throwaway notes folder.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-worklist-')));
let checks = 0;
const step = (name, fn) => { fn(); checks++; console.log('PASS worklist ' + checks + ': ' + name); };
const iso = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const note = (terms, about, text, status = 'active') => '---\ntype: reference\npattern: p' + Math.random().toString(36).slice(2) + '\nabout: ' + about + '\nwhen_to_use: "' + terms + '"\ntrust: ask\nstatus: ' + status + '\nsuperseded_by: ""\nlast_used: ""\ntimes_used: 0\n---\n' + text;
let made = 0;
function make(host = 'claude') {
  const base = path.join(temp, 'w' + (++made)); const vault = path.join(base, 'My Notes'); const config = path.join(base, 'config', 'config.json');
  const env = { ...process.env, USERPROFILE: base, HOME: base, CONTINUUM_CONFIG: config, CLAUDE_CONFIG_DIR: path.join(base, 'claude'), CODEX_HOME: path.join(base, 'codex') };
  delete env.CONTINUUM_HOST; delete env.CONTINUUM_DEBUG; delete env.NODE_OPTIONS;
  const flag = host === 'claude' ? [] : ['--host', host];
  const run = (script, args, input) => {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { env, input: input ? JSON.stringify(input) : '', encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout;
  };
  const p = rel => path.join(vault, ...rel.split('/'));
  const h = { run, p, read: rel => fs.readFileSync(p(rel), 'utf8'), write: (rel, text) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); },
    // The weekly memory update as a session gets it, made due by hand.
    due: () => {
      const f = path.join(base, 'config', 'jobs.json');
      const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
      s.first = iso(30); delete s.handed; s.jobs = { ...(s.jobs || {}), memory: {} }; fs.writeFileSync(f, JSON.stringify(s));
      const text = JSON.parse(run('session-start.js', flag, { session_id: 'x', source: 'startup', transcript_path: path.join(base, 't', 'x.jsonl'), hook_event_name: 'SessionStart' })).hookSpecificOutput.additionalContext;
      h.id = (text.match(/--done memory (list-[0-9a-f]{8}) /) || [])[1];
      const block = text.match(/\[continuum\] Weekly memory update\n\n([\s\S]*?)\n\n\[continuum\]/)[1];
      return { block, lines: (/is in the note Log\/weekly-worklist\.md/.test(block) ? h.read('Log/weekly-worklist.md') : block).split('\n').filter(l => /^- (?:dated|overlap|long): /.test(l)) };
    },
    done: (words, id = h.id) => run('jobs.js', [...flag, '--done', 'memory', ...(id ? [id] : []), words || 'done']) };
  run('setup.js', [...flag, '--person', 'Sam', '--vault', vault, '--machine', 'pc', '--timezone', 'UTC', '--autonomy', 'ask', '--allow-folder', 'no', '--jobs', 'yes']);
  return h;
}
try {
  step('the two misses of the first real run are on the list: a dated correction under old text, and two notes with the same coffee order', () => {
    const h = make();
    assert.deepEqual(h.due().lines, [], 'a fresh notes folder gives an empty list'); assert.match(h.due().block, /The worklist is empty this week, so go by the newest entries in Log \(step 2\)\./);
    h.write('Knowledge/Dentist.md', note('dentist', 'Dentist address', '# Dentist\n\nThe dentist is on Oak Street.\n- 2026-12-01: moved, Pine Street 12 now\n'));
    h.write('Knowledge/Coffee.md', note('coffee order, coffee', 'The coffee order', '# Coffee\n\nFlat white, oat milk.\n'));
    h.write('Knowledge/Cafe.md', note('cafe, coffee order', 'What to order at the cafe', '# Cafe\n\nFlat white with oat milk.\n'));
    const { block, lines } = h.due();
    assert.deepEqual(lines, ['- overlap: Knowledge/Cafe.md and Knowledge/Coffee.md (both: coffee, order)', '- dated: Knowledge/Dentist.md, line 15: - 2026-12-01: moved, Pine Street 12 now']);
    assert.match(block, /The worklist, 2 lines\. Go through it line by line; open each note, decide, and do it:\n- overlap: /);
    assert(h.read('Knowledge/Dentist.md').split('\n')[14].includes('Pine Street'), 'the line number is the one in the file');
  });
  step('newest date first, in the usual ways to write a date; no line for a plain date, a log, a parked note, the rules or the archive', () => {
    const h = make();
    const body = line => '# T\n\nOld text.\n\n' + line + '\n';
    h.write('Knowledge/A.md', note('aaa', 'one', body('**2026-10-02** corrected: the number is 7')));
    h.write('Knowledge/B.md', note('bbb', 'two', body('Moved to Pine Street on December 3rd, 2026.')));
    h.write('Knowledge/C.md', note('ccc', 'three', '# T\n\nOld text.\n- 2026-01-05: first\n- 2026-11-09: second, it is blue now\n')); // the newest of two
    h.write('Knowledge/D.md', note('ddd', 'four', body('The parcel left on 2026-12-09.')));
    h.write('Knowledge/E.md', note('eee', 'five', '# Calls\n\n- 2026-12-08: called\n- 2026-12-10: called again\n'));
    h.write('Knowledge/F.md', note('fff', 'six', body('2026-12-11: changed'), 'superseded'));
    h.write('Log/x.md', note('xxx', 'x', body('2026-12-11: changed'))); h.write('Continuum Archive/Knowledge/Y.md', note('yyy', 'y', body('2026-12-11: changed')));
    h.write('START HERE.md', h.read('START HERE.md') + '\n2026-12-11: changed\n');
    // The record is never on the list, whatever it holds: the same words, a date, or a great length.
    for (const at of ['Continuum Archive/Knowledge/A2.md', '.backups/2026-12-01/1-aaaaaaaa/Knowledge/A3.md', 'Log/A4.md', 'Log/sessions/A5.md']) h.write(at, note('aaa', 'one', body('2026-12-11: changed') + 'word '.repeat(6000)));
    assert.deepEqual(h.due().lines.map(l => l.replace(/, line.*?: /, ' | ')), ['- dated: Knowledge/B.md | Moved to Pine Street on December 3rd, 2026.', '- dated: Knowledge/C.md | - 2026-11-09: second, it is blue now',
      '- dated: Knowledge/A.md | **2026-10-02** corrected: the number is 7']);
    assert(h.due().lines[1].includes('(the newest of 2)'));
  });
  step('what was recorded as done comes back only when the note changes; a long note stays until it is short', () => {
    const h = make();
    h.write('Knowledge/Dentist.md', note('dentist', 'Dentist address', '# Dentist\n\nOak Street.\n- 2026-12-01: moved, Pine Street 12 now\n'));
    h.write('Knowledge/Dentist two.md', note('dentist, teeth', 'Teeth', '# Two\n\nSmile.\n'));
    h.write('Knowledge/Big.md', note('big', 'Big one', 'word '.repeat(6000)));
    assert.deepEqual(h.due().lines.map(l => l.split(':')[0]), ['- long', '- overlap', '- dated']);
    assert.equal(h.due().lines.length, 3, 'not finished: the whole list again');
    // The assistant works the correction in; its own "since" date does not bring the note back.
    h.write('Knowledge/Dentist.md', h.read('Knowledge/Dentist.md').replace(/Oak Street[\s\S]*$/, 'The dentist is at Pine Street 12 (since 2026-12-01).\nOpen on Mondays.\n')); h.done('dentist corrected');
    assert.deepEqual(h.due().lines.map(l => l.split(':')[0]), ['- long']);
    // Opening a note counts its use; that is no change.
    h.run('prompt-route.js', [], { session_id: 'u', prompt: 'the dentist' }); h.done(); assert.equal(h.due().lines.length, 1);
    h.write('Knowledge/Dentist.md', h.read('Knowledge/Dentist.md') + '2026-12-12: the number changed to 5\n'); assert.deepEqual(h.due().lines.map(l => l.split(':')[0]), ['- long', '- overlap', '- dated']);
  });
  step('--done marks only the list it names: an old id, or none, records the run and marks nothing', () => {
    const h = make();
    h.write('Knowledge/Dentist.md', note('dentist', 'Dentist', '# D\n\nOak Street.\n- 2026-12-01: moved\n'));
    h.due(); const first = h.id;
    h.write('Knowledge/Phone.md', note('phone', 'Phone', '# P\n\nOld number.\n- 2026-12-02: changed, 555 now\n'));
    assert.equal(h.due().lines.length, 2); assert.notEqual(h.id, first); const second = h.id;
    assert.match(h.done('the older session', first), /Recorded/); assert.equal(h.due().lines.length, 2, 'an old id marks nothing');
    h.done('no id', ''); assert.equal(h.due().lines.length, 2, 'no id marks nothing'); h.done('a later id', second); assert.equal(h.due().lines.length, 2);
    h.done('this one'); assert.equal(h.due().lines.length, 0);
    assert(h.read('Log/decisions-pc-' + iso(0).slice(0, 7) + '.md').includes('| the older session\n'), 'the id is not part of the words in the log');
  });
  step('a person who speaks of the jobs reaches the note that names jobs.js', () => {
    const h = make();
    for (const words of ['stop moving old files', 'please turn off the weekly jobs', 'are the jobs running?', 'did the jobs run last night', 'Turn off the weekly memory update.', 'Turn on the weekly jobs.']) {
      const text = JSON.parse(h.run('prompt-route.js', [], { session_id: words, prompt: words })).hookSpecificOutput.additionalContext;
      assert(text.includes('--- Knowledge/Skills/Weekly memory update.md ---') && /`--off weekly` or `--on weekly`/.test(text) && /`--off cleanup` or `--on cleanup`/.test(text) && /`--status`/.test(text), words);
    }
  });
  step('twenty lines at most, each kind with its room; a longer list stands in a note that the text names, so the start text stays short', () => {
    const h = make('codex');
    for (let i = 10; i < 50; i++) h.write('Knowledge/N' + i + '.md', note('topic' + i, 'thing' + i, '# N\n\nOld.\n- 2026-11-' + String(i % 28 + 1).padStart(2, '0') + ': it changed for number ' + i + '\n'));
    for (let i = 10; i < 20; i++) for (const k of ['x', 'y']) h.write('Knowledge/P' + i + k + '.md', note('pair' + i + ', twin' + i, 'side' + i + k, '# P\n\nText.\n'));
    for (let i = 1; i < 7; i++) h.write('Knowledge/L' + i + '.md', note('long' + i, 'len' + i, 'word '.repeat(6000)));
    const { block, lines } = h.due();
    const kinds = lines.map(l => l.split(':')[0]);
    assert.equal(lines.length, 20); assert.deepEqual(['- long', '- overlap', '- dated'].map(k => kinds.filter(x => x === k).length), [4, 6, 10]);
    assert.match(block, /The worklist, 20 lines, is in the note Log\/weekly-worklist\.md\. Go through it line by line; open each note, decide, and do it\./); assert(block.length < 2000, String(block.length)); assert.match(block, /^CHANGE NOTES ONLY WITH apply_patch, one note at a time,/);
    assert.match(h.read('Log/weekly-worklist.md'), /36 more come next time\./);
  });
  step('a thousand notes are read through quickly', () => {
    const W = require('../scripts/lib/worklist');
    const entries = Array.from({ length: 1000 }, (_, i) => { const text = note('word' + (i % 300) + ', shared, other' + i, 'about ' + i, 'x\n2026-12-01: changed\n'); return { rel: 'Knowledge/' + i + '.md', name: String(i), text, fm: { when_to_use: 'word' + (i % 300) + ', shared, other' + i, about: 'about ' + i, status: 'active' } }; });
    const at = Date.now(); W.pairs(entries); const ms = Date.now() - at;
    assert(ms < 2000, ms + ' ms'); console.log('     1,000 notes compared in ' + ms + ' ms');
  });
  console.log('PASS worklist: ' + checks + ' groups');
} catch (error) {
  console.error('FAIL worklist after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
} finally { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ } }
