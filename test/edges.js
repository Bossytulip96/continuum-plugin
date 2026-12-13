'use strict';
// Small edges, each seen by a reader of the code: a start page that is missing, a check that cannot finish, a crash in
// the middle of clearing a lock, dates and links in odd forms, a folder that cannot be read. Real scripts against a
// throwaway home where the edge shows there, the function itself where it does not.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-edges-')));
let checks = 0;
const step = (name, fn) => { fn(); checks++; console.log('PASS edges ' + checks + ': ' + name); };
const iso = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
let made = 0;
function make(host = 'claude') {
  const base = path.join(temp, 'e' + (++made)); const vault = path.join(base, 'My Notes'); const dir = path.join(base, 'config');
  const env = { ...process.env, USERPROFILE: base, HOME: base, CONTINUUM_CONFIG: path.join(dir, 'config.json'), CLAUDE_CONFIG_DIR: path.join(base, 'claude'), CODEX_HOME: path.join(base, 'codex'), CONTINUUM_DESKTOP: path.join(base, 'desktop') };
  delete env.CONTINUUM_HOST; delete env.CONTINUUM_DEBUG; delete env.NODE_OPTIONS;
  const flag = host === 'claude' ? [] : ['--host', host];
  const run = (script, args = [], input, expected = 0, more = {}) => {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { env: { ...env, ...more }, input: input ? JSON.stringify(input) : '', encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    assert.equal(r.status, expected, r.stdout + r.stderr); return r.stdout + r.stderr;
  };
  const p = rel => path.join(vault, ...rel.split('/'));
  const h = { base, dir, vault, env, run, p, has: rel => fs.existsSync(p(rel)), read: rel => fs.readFileSync(p(rel), 'utf8'), write: (rel, text) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); },
    config: change => { const f = path.join(dir, 'config.json'); const c = JSON.parse(fs.readFileSync(f, 'utf8')); change(c); fs.writeFileSync(f, JSON.stringify(c)); },
    state: change => { const f = path.join(dir, 'jobs.json'); const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; if (change) { change(s); fs.writeFileSync(f, JSON.stringify(s)); } return s; },
    ctx: (script, input, args = flag) => (JSON.parse(run(script, args, { session_id: 's', transcript_path: path.join(base, 't.jsonl'), cwd: vault, ...input }).split('\n')[0]).hookSpecificOutput || {}).additionalContext || '',
    start: (args, session_id = 's') => h.ctx('session-start.js', { hook_event_name: 'SessionStart', source: 'startup', session_id }, args) };
  run('setup.js', [...flag, '--person', 'Sam', '--vault', vault, '--machine', 'pc', '--timezone', 'UTC', '--autonomy', 'ask', '--allow-folder', 'no', '--jobs', 'yes']);
  return h;
}
try {
  step('a start page that is gone costs one line; the rules, the sessions and the rest are loaded as usual, on every host', () => {
    const h = make(); fs.renameSync(h.p('START HERE.md'), h.p('Old start.md'));
    for (const host of ['claude', 'codex', 'hermes', 'antigravity']) {
      for (const args of host === 'claude' ? [[], ['--part=1']] : [['--host', host]]) {
        const text = h.start(args);
        assert(text.includes('[continuum] Start page\n\nThe start page START HERE.md was not found in the notes folder, so none was loaded. Tell the person in one line.'), host);
        assert(text.includes('1. How I answer you') && text.includes('9. Nothing gets lost') && text.includes('[continuum] Chat approval'), host);
      }
    }
  });
  step('the guided setup does not say that all is set up when the check after it cannot finish', () => {
    const copy = path.join(temp, 'package'); const home = path.join(temp, 'guided home'); fs.mkdirSync(home, { recursive: true });
    for (const n of ['scripts', 'hooks', 'skills', 'vault-skeleton', '.claude-plugin', 'plugin.json', 'README.md', 'INSTALL-CLAUDE.md']) fs.cpSync(path.join(root, n), path.join(copy, n), { recursive: true });
    fs.writeFileSync(path.join(copy, 'scripts', 'status.js'), 'console.error("boom"); process.exit(3);');
    const env = { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CONTINUUM_DESKTOP: path.join(home, 'Desktop') }; delete env.CONTINUUM_CONFIG; delete env.CONTINUUM_HOST;
    const r = spawnSync(process.execPath, [path.join(copy, 'scripts', 'guided-setup.js'), '--host', 'claude'], { env, input: ['Sam', '', '', '', '', ''].join('\n') + '\n', encoding: 'utf8' });
    assert.equal(r.status, 1); assert(!/Continuum is set up/.test(r.stdout)); assert.match(r.stdout, /Something did not work: The check after setup could not finish\./);
    // A notes folder whose address gets no rule: the end screen says that the app will ask.
    fs.cpSync(path.join(root, 'scripts', 'status.js'), path.join(copy, 'scripts', 'status.js'));
    const ok = spawnSync(process.execPath, [path.join(copy, 'scripts', 'guided-setup.js'), '--host', 'claude'], { env, input: ['', path.join(home, 'Company (US)', 'Notes'), '', '', '', ''].join('\n') + '\n', encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout); assert.match(ok.stdout, /Done\. Continuum is set up:[\s\S]*\n {2}Claude will ask each time before it changes a note: /);
  });
  step('full session records in the start text: the newest files whatever their type, none that just moved, and on Codex they give way to the weekly update', () => {
    const h = make('codex'); h.config(c => { c.inject.digests = 'full'; });
    const rec = (n, type = 'session') => '---\ntype: "' + type + '"\nsession: "' + n + '"\nabout: "' + n + '"\nupdated: "' + iso(1) + ' 10:00"\nstatus: "closed"\n---\nBODY ' + n + '\n' + 'plain words '.repeat(60);
    for (let i = 1; i <= 4; i++) h.write('Log/sessions/r' + i + '.md', rec('r' + i)); h.write('Log/sessions/brought over.md', 'BODY other, without a block of fields\n');
    let text = h.start(); assert(text.includes('BODY r1') && text.includes('BODY r4') && text.includes('BODY other'));
    const gone = path.join(h.base, 'gone.js'); fs.writeFileSync(gone, 'const fs=require("fs");const s=fs.statSync;fs.statSync=(f,...a)=>{if(/r2\\.md$/.test(String(f))&&new Error().stack.includes("session-start"))throw Object.assign(new Error("gone"),{code:"ENOENT"});return s(f,...a)};');
    text = JSON.parse(h.run('session-start.js', ['--host', 'codex'], { session_id: 'g', source: 'startup', transcript_path: path.join(h.base, 't.jsonl') }, 0, { NODE_OPTIONS: '--require "' + gone.split(path.sep).join('/') + '"' })).hookSpecificOutput.additionalContext;
    assert(!text.includes('BODY r2') && text.includes('BODY r3'));
    h.state(s => { s.first = iso(30); delete s.handed; s.jobs = {}; }); text = h.start();
    assert(text.includes('[continuum] Weekly memory update') && !text.includes('BODY r1') && !text.includes('Recent sessions'));
  });
  step('a rules page without numbers counts as loaded only when all of it went out', () => {
    const page = n => '---\ntype: reference\npattern: w\nabout: x\nwhen_to_use: "our agreement"\ntrust: ask\nstatus: active\nsuperseded_by: ""\nlast_used: ""\ntimes_used: 0\n---\n# Rules\n\n## 1. One\n\n' + 'rule words here '.repeat(n) + 'THE END\n';
    const asked = (h, args) => h.ctx('prompt-route.js', { prompt: 'our agreement', session_id: 's' }, args);
    const codex = make('codex'); codex.write('Knowledge/Working Agreements.md', page(20)); codex.start(); assert(asked(codex).startsWith('[continuum] Already loaded'));
    codex.write('Knowledge/Working Agreements.md', page(900)); codex.start(); assert(asked(codex).includes('THE END'), 'cut by the limit of Codex, so it was not loaded');
    const claude = make(); claude.write('Knowledge/Working Agreements.md', page(7000)); claude.start(['--part=1']); assert(/did not fit/.test(claude.ctx('session-start.js', { hook_event_name: 'SessionStart', source: 'clear', session_id: 's' }, ['--part=1'])));
    assert(!asked(claude, ['--part=1']).startsWith('[continuum] Already loaded'));
  });
  step('many long names of notes to open are all named; a cut with almost no room ends', () => {
    const P = require('../scripts/lib/parts');
    const blocks = Array.from({ length: 12 }, (_, i) => ({ name: 'Knowledge/' + 'a long name '.repeat(14) + i + '.md', open: s => '--- ' + i + s + ' ---\n', body: 'x '.repeat(44000) }));
    const packed = P.pack(blocks, (sent, left) => 'Open each: ' + left.join('; '), 300);
    assert(packed.left.length >= 11); for (const name of packed.left) assert(packed.slices[0].includes(name)); assert(packed.slices.every(s => s.length < 9000) && packed.slices.length <= 10);
    for (const [room, money] of [[1, 1], [0, 0], [-5, 3], [3, 1]]) assert.equal(P.cut('a"b\\c\n\u{1F600}', room, money).join(''), 'a"b\\c\n\u{1F600}');
  });
  step('a job left half done is forgotten when it is turned off; a crash while a lock was cleared does not block the next one', () => {
    const h = make(); h.run('jobs.js', ['--run', 'all']); h.state(s => { s.partial = true; s.jobs.cleanup = {}; }); h.run('jobs.js', ['--off', 'cleanup']);
    h.run('jobs.js', ['--hook'], { hook_event_name: 'UserPromptSubmit' }); assert.equal(h.state().partial, false);
    const { take } = require('../scripts/lib/lock'); const lock = path.join(h.base, 'x.lock');
    const dead = Number(spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout);
    fs.writeFileSync(lock, JSON.stringify({ pid: dead })); fs.writeFileSync(lock + '.clearing', '');
    assert.equal(take(lock, 60000), null, 'another program is clearing it at this moment');
    fs.utimesSync(lock + '.clearing', new Date(Date.now() - 60000), new Date(Date.now() - 60000));
    const release = take(lock, 60000); assert(release, 'taken in the same call'); release(); assert(!fs.existsSync(lock) && !fs.existsSync(lock + '.clearing'));
  });
  step('a worklist that cannot be written as a note: whole lines, and how many are left out', () => {
    const h = make();
    for (let i = 10; i < 30; i++) h.write('Knowledge/Note ' + i + '.md', '---\ntype: reference\npattern: p' + i + '\nabout: thing' + i + '\nwhen_to_use: "topic' + i + '"\nstatus: active\n---\n# N\n\nOld.\n- 2026-11-01: it changed for number ' + i + ' and some more words\n');
    h.state(s => { s.first = iso(30); delete s.handed; }); fs.mkdirSync(h.p('Log/weekly-worklist.md'), { recursive: true });
    const block = h.start().match(/The worklist, 20 lines[\s\S]*?\nAt the end/)[0]; const lines = block.split('\n').filter(l => l.startsWith('- dated'));
    assert(lines.length > 3 && lines.length < 20 && lines.every(l => / more words$/.test(l)), block); assert(block.includes('\n(' + (20 - lines.length) + ' more lines did not fit here and come next time.)'));
    h.state(s => { assert.equal(Object.keys(s.listed.ids).length, lines.length, 'only what was handed over counts as looked at later'); });
  });
  step('dates: the latest on the line counts, a number above 12 is no month, and what is no date is none', () => {
    const W = require('../scripts/lib/worklist');
    for (const [line, date] of [['- 2026-03-01: moved; since 2026-11-20 it is Pine Street', '2026-11-20'], ['changed on 25/12/2026', '2026-12-25'], ['changed on 12/25/2026', '2026-12-25'], ['changed on 25.12.2026', '2026-12-25'], ['changed on 12.25.2026', '2026-12-25'],
      ['2026-13-45: changed', ''], ['99/99/2026 changed', ''], ['changed 3 Dec 2026, was 2 Nov 2026', '2026-12-03']]) assert.equal(W.dated(line), date, line);
  });
  step('Home.md: a blank line inside an entry does not cut it in two; a backup folder that cannot be read stays and the rest moves', () => {
    const h = make(); const old = iso(40);
    h.write('Home.md', '# Home\n\n- ' + old + ': First part\n\n  second part after a blank line\n\n- ' + old + ': Another\n\nOwn text.\n\n- ' + iso(1) + ': New\n\n  new second part\n');
    h.write('.backups/' + iso(30) + '/1-aaaaaaaa/a.md', 'A'); h.write('.backups/' + iso(31) + '/2-bbbbbbbb/b.md', 'B');
    const block = path.join(h.base, 'block.js'); fs.writeFileSync(block, 'const fs=require("fs");const r=fs.readdirSync;fs.readdirSync=(d,...a)=>{if(String(d).includes(' + JSON.stringify(iso(31)) + '))throw Object.assign(new Error("no"),{code:"EACCES"});return r(d,...a)};');
    h.run('jobs.js', ['--run', 'cleanup'], undefined, 0, { NODE_OPTIONS: '--require "' + block.split(path.sep).join('/') + '"' });
    assert(h.has('.backups/' + iso(31) + '/2-bbbbbbbb/b.md') && !h.has('.backups/' + iso(30)) && h.has('Continuum Archive/.backups/' + iso(30) + '/1-aaaaaaaa/a.md'));
    assert.equal(h.read('Home.md'), '# Home\n\nOwn text.\n\n- ' + iso(1) + ': New\n\n  new second part\n');
    assert(h.read('Continuum Archive/Home/Home ' + old.slice(0, 7) + '.md').includes('- ' + old + ': First part\n\n  second part after a blank line\n- ' + old + ': Another\n'));
    h.run('jobs.js', ['--run', 'cleanup']); assert(!h.has('.backups/' + iso(31)), 'the next run takes it');
  });
  step('--check finds its copy in every usual form of a link, with more text behind it', () => {
    const h = make(); const day = iso(0); const at = 'Continuum Archive/Knowledge/Roof (old) up to ' + day;
    const page = link => '---\ntype: reference\npattern: r\nabout: x\nwhen_to_use: "roof"\nstatus: active\n---\n# R\n\n## Where the rest is\n\n' + link + '\n';
    h.write('Knowledge/Roof (old).md', 'WHOLE'); h.run('archive-note.js', ['Knowledge/Roof (old).md']);
    for (const link of ['- [[' + at + ']] (tiles), see also b.md', '- [[' + at + '|the old page]], tiles', '- [old](' + (at + '.md').replace(/ /g, '%20') + '), tiles.md', '- "' + at + '.md", tiles', '- `' + at + '.md`: tiles', '- ' + at + '.md: tiles, c.md']) {
      h.write('Knowledge/Roof (old).md', page(link)); assert.match(h.run('archive-note.js', ['--check', 'Knowledge/Roof (old).md']), /its whole original is Continuum Archive\/Knowledge\/Roof \(old\) up to /, link);
    }
  });
  step('the two commands in other spellings: --host=name everywhere; a Windows path without quotes only where a backslash is a backslash', () => {
    const O = require('../scripts/lib/own-commands'); const script = path.join(root, 'scripts', 'archive-note.js'); const approve = path.join(root, 'scripts', 'approve.js');
    assert.equal(O.isKeepCommand('node "' + script + '" --host=codex "a.md"', 'Bash'), true); assert.equal(O.isKeepCommand('node "' + path.join(root, 'scripts', 'jobs.js') + '" --host=codex --on weekly', 'Bash'), true);
    if (process.platform === 'win32' && !/\s/.test(root)) {
      assert.equal(O.isKeepCommand('node ' + script + ' Knowledge\\a.md', 'PowerShell'), true); assert.equal(O.isApproveCommand('node ' + approve + ' vault-delete "yes"', 'PowerShell'), true);
      assert.equal(O.isKeepCommand('node ' + script + ' "a.md"', 'Bash'), false, 'Bash takes the backslashes out and would run another file'); assert.equal(O.isKeepCommand('node ' + script + ' a.md; rm b', 'PowerShell'), false);
    }
  });
  console.log('PASS edges: ' + checks + ' groups');
} catch (error) {
  console.error('FAIL edges after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
} finally { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ } }
