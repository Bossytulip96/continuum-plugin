'use strict';
// The jobs that run by themselves: the weekly cleanup only moves; the daily and weekly jobs run when due and never twice at once; the start text hands over the weekly memory
// update and says one line when a job did not run. Days are played by writing dates into jobs.json and into notes.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-jobs-')));
const DAY = 86400000;
let checks = 0;
const step = async (name, fn) => { await fn(); checks++; console.log('PASS jobs ' + checks + ': ' + name); };
const iso = n => new Date(Date.now() - n * DAY).toISOString().slice(0, 10);
const fm = (terms, pattern, more = '') => '---\ntype: reference\npattern: ' + pattern + '\nabout: Fixture\nwhen_to_use: "' + terms + '"\ntrust: ask\nstatus: active\nsuperseded_by: ""\nlast_used: ""\ntimes_used: 0\n' + more + '---\n';
function make(name, host = 'claude', jobs = 'yes') {
  const base = path.join(temp, name);
  const home = path.join(base, 'home');
  const vault = path.join(base, 'My Notes');
  const config = path.join(base, 'config', 'config.json');
  const env = { ...process.env, USERPROFILE: home, HOME: home, CONTINUUM_CONFIG: config, CLAUDE_CONFIG_DIR: path.join(base, 'claude'), CODEX_HOME: path.join(base, 'codex'),
    CONTINUUM_DESKTOP: path.join(base, 'desktop'), CONTINUUM_GEMINI_HOME: path.join(base, 'gemini') };
  delete env.CONTINUUM_DEBUG; delete env.CONTINUUM_HOST; delete env.NODE_OPTIONS;
  const flag = host === 'claude' ? [] : ['--host', host];
  const run = (script, args = [], input, expected = 0) => {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', script + '.js'), ...args], { cwd: root, env, encoding: 'utf8', timeout: 20000, input: input ? JSON.stringify(input) : '' });
    assert.equal(r.status, expected, script + ' ' + args.join(' ') + ': ' + r.stderr + r.stdout);
    return r.stdout + r.stderr;
  };
  const p = rel => path.join(vault, ...rel.split('/'));
  const h = { vault, env, run, p, flag, config, base, has: rel => fs.existsSync(p(rel)), read: rel => fs.readFileSync(p(rel), 'utf8'),
    write: (rel, text) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); },
    state: change => { const f = path.join(path.dirname(config), 'jobs.json'); const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; if (change) { change(s); fs.writeFileSync(f, JSON.stringify(s)); } return s; },
    hook: (script, input, args = flag) => { const out = JSON.parse(run(script, args, { session_id: 's', cwd: vault, transcript_path: path.join(base, 'claude', 'projects', 'C--notes', 's.jsonl'), ...input })); return out.hookSpecificOutput || {}; },
    start: (session_id = 's') => h.hook('session-start', { hook_event_name: 'SessionStart', source: 'startup', session_id }).additionalContext,
    jobs: event => h.hook('jobs', { hook_event_name: event }, ['--hook']),
    gate: command => h.hook('action-gate', { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } }).permissionDecision };
  run('setup', [...flag, '--person', 'Sample Person', '--vault', vault, '--machine', 'sample', '--timezone', 'UTC', '--autonomy', 'ask', ...(host === 'antigravity' ? [] : ['--allow-folder', 'no']), ...(jobs ? ['--jobs', jobs] : [])]);
  return h;
}
const script = name => path.join(root, 'scripts', name);
const today = iso(0);
(async () => {
  await step('the gate lets exactly these commands run without a question, and nothing chained to them', () => {
    const h = make('gate');
    const copy = 'node "' + script('archive-note.js') + '" "Knowledge/Old copy, delete me.md"';
    assert.equal(h.gate(copy), 'allow'); assert.equal(h.gate(copy.replace('.js"', '.js" --dry-run')), 'allow');
    assert.equal(h.gate('node "' + script('jobs.js') + '" --done memory "moved 2, removed a repeat in Home.md"'), 'allow');
    for (const answer of ['--on weekly', '--off weekly']) assert.equal(h.gate('node "' + script('jobs.js') + '" ' + answer), 'allow', answer);
    const home = h.p('Home.md');
    for (const more of [' && rm "' + home + '"', '; rm "' + home + '"', '\nrm "' + home + '"', ' "$(rm \'' + home + '\')"', ' > "' + home + '"', ' | tee "' + home + '"']) assert.equal(h.gate(copy + more), 'ask', more);
    for (const other of ['node "' + script('jobs.js') + '" --off memory', 'node "' + script('jobs.js') + '" --on all', 'node "' + script('jobs.js') + '" --on weekly cleanup', 'node "' + script('jobs.js') + '" --on weekly && echo x', 'node "C:/elsewhere/archive-note.js" "Knowledge/a.md"']) assert.notEqual(h.gate(other), 'allow', other);
    assert.equal(h.gate('rm "' + h.p('Continuum Archive/x.md') + '"'), 'ask', 'the archive is guarded like the rest of the notes');
  });
  await step('Continuum Archive is never routed, indexed, counted or taken for a duplicate', () => {
    const h = make('hidden');
    const count = () => Number(h.run('consolidate', ['--status']).match(/^Notes: (\d+)/m)[1]);
    h.start(); // makes the index, which is a note like the others
    const before = count();
    h.write('Continuum Archive/Knowledge/Roof up to 2026-01-01.md', fm('roof tiles', 'roof-tiles') + 'ARCHIVED');
    h.start();
    assert.equal(count(), before); assert(!/ARCHIVED|Roof up to/.test(h.read('Log/index.md')));
    const asked = h.hook('prompt-route', { prompt: 'what about the roof tiles' }).additionalContext;
    assert(!asked.includes('ARCHIVED')); assert.match(asked, /search every note yourself, the folder Continuum Archive included/);
    assert.equal(h.hook('action-gate', { tool_name: 'Write', tool_input: { file_path: h.p('Knowledge/New Roof.md'), content: fm('x', 'roof-tiles') } }).permissionDecision, undefined);
  });
  await step('the weekly cleanup moves what is older than two weeks, checks it, deletes and overwrites nothing, and leaves what is needed', () => {
    const h = make('cleanup');
    const digest = (status, date, name) => h.write('Log/sessions/' + name + '.md', '---\ntype: "session"\nsession: "' + name + '"\nupdated: "' + date + ' 10:00"\nstatus: "' + status + '"\n---\n' + name + '\n');
    digest('closed', iso(20), 'old'); digest('closed', iso(13), 'young'); digest('open', iso(20), 'open'); digest('open', iso(40), 'forgotten');
    h.write('Continuum Archive/Log/sessions/old.md', 'was here first');
    h.write('.backups/' + iso(20) + '/1-aaaaaaaa/Home.md', 'copy one'); h.write('.backups/' + iso(20) + '/2-bbbbbbbb/Knowledge/x.md', 'copy two');
    h.write('.backups/' + iso(3) + '/3-cccccccc/Home.md', 'young copy');
    h.write('.backups/' + iso(25) + '/4-dddddddd/split-journal.json', JSON.stringify({ state: 'running' }));
    h.write('.backups/' + iso(26) + '/5-eeeeeeee/split-journal.json', JSON.stringify({ state: 'finished' }));
    h.write('.backups/' + iso(27) + '/6-ffffffff/split-journal.json', '{broken');
    h.write('Log/decisions-sample-2025-01.md', 'old decisions stay\n');
    const month = iso(30).slice(0, 7);
    const eol = '\r\n';
    const twice = '- ' + iso(30) + ': Called the roofer';
    h.write('Home.md', ['# Home', '', '## House', '', twice, '  and she came by', '', twice, '', '- ' + iso(2) + ': New line', '', '## Garden', '', '- ' + iso(30) + ': Called the roofer back', '- not dated, stays', ''].join(eol));
    const homeBefore = h.read('Home.md');
    h.state(s => { s.jobs = { nightly: { good: Date.now() } }; s.first = today; s.days = []; });
    h.jobs('SessionStart');
    assert(!h.has('Log/sessions/old.md') && h.read('Continuum Archive/Log/sessions/old.md') === 'was here first' && /^---/.test(h.read('Continuum Archive/Log/sessions/old (2).md')));
    assert(h.has('Log/sessions/young.md') && h.has('Log/sessions/open.md') && h.has('Continuum Archive/Log/sessions/forgotten.md'));
    assert.equal(h.read('Continuum Archive/.backups/' + iso(20) + '/1-aaaaaaaa/Home.md'), 'copy one'); assert.equal(h.read('Continuum Archive/.backups/' + iso(20) + '/2-bbbbbbbb/Knowledge/x.md'), 'copy two');
    assert(!h.has('.backups/' + iso(20)) && h.has('.backups/' + iso(3)) && !h.has('.backups/' + iso(26)));
    assert(h.has('.backups/' + iso(25)) && h.has('.backups/' + iso(27)), 'the journal of an unfinished split, or one that cannot be read, keeps its folder');
    assert(h.has('Log/decisions-sample-2025-01.md'));
    assert.equal(h.read('Home.md'), ['# Home', '', '## House', '', '- ' + iso(2) + ': New line', '', '## Garden', '', '- not dated, stays', ''].join(eol));
    const moved = h.read('Continuum Archive/Home/Home ' + month + '.md');
    assert(moved.includes(['## House', '', twice, '  and she came by', twice, '', '## Garden', '', '- ' + iso(30) + ': Called the roofer back', ''].join(eol)), moved);
    assert(fs.readdirSync(h.p('.backups/' + today)).some(b => h.has('.backups/' + today + '/' + b + '/Home.md') && h.read('.backups/' + today + '/' + b + '/Home.md') === homeBefore));
    assert.match(h.state().jobs.cleanup.note, /^2 session digests, 3 backup files and 3 lines of Home\.md moved to Continuum Archive$/);
    // Again: nothing left to do, and a line that was copied before a run stopped is not copied twice.
    h.run('jobs', ['--run', 'cleanup']); assert.match(h.state().jobs.cleanup.note, /^0 session digests, 0 backup files and 0 lines/);
    h.write('Home.md', homeBefore); h.run('jobs', ['--run', 'cleanup']);
    assert.equal(h.read('Continuum Archive/Home/Home ' + month + '.md'), moved);
    // While a split holds its lock no backup folder moves at all.
    h.write('.backups/split-note.lock', '{}'); h.write('.backups/' + iso(30) + '/7-aaaaaaaa/a.md', 'x');
    h.run('jobs', ['--run', 'cleanup']); assert(h.has('.backups/' + iso(30)) && h.has('.backups/split-note.lock'));
  });
  await step('due once a day and once a week; a message looks once an hour; two sessions at once run a job once; a crash\'s lock is taken over', async () => {
    const h = make('due');
    const good = name => (h.state().jobs[name] || {}).good;
    h.jobs('SessionStart');
    assert(good('nightly') && good('cleanup')); assert.match(h.state().jobs.nightly.note, /\d+ notes in the list; 0 over the size limit, 0 close to it/);
    const first = h.state();
    h.jobs('SessionStart'); assert.equal(good('nightly'), first.jobs.nightly.good, 'the same day: not again');
    h.state(s => { s.jobs.nightly.good = Date.now() - DAY; s.jobs.cleanup.good = Date.now() - 6 * DAY; });
    h.jobs('UserPromptSubmit'); assert(good('nightly') < Date.now() - DAY / 2, 'looked less than an hour ago');
    h.state(s => { s.checked = Date.now() - 3700000; });
    h.jobs('UserPromptSubmit'); assert(good('nightly') > Date.now() - DAY / 2); assert(good('cleanup') < Date.now() - 5 * DAY, 'six days: not due yet');
    // Four sessions start in the same second. A slow rebuild keeps the first one busy while the others look.
    const count = path.join(h.base, 'count.js');
    fs.writeFileSync(count, 'const V = require(' + JSON.stringify(path.join(root, 'scripts', 'lib', 'vault.js')) + '); const real = V.buildIndex; V.buildIndex = c => { require("fs").appendFileSync(' +
      JSON.stringify(path.join(h.base, 'runs.txt')) + ', "x"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600); return real(c); };');
    const together = n => Promise.all(Array.from({ length: n }, () => new Promise(resolve => {
      const child = spawn(process.execPath, ['--require', count, script('jobs.js'), '--hook'], { env: h.env });
      child.on('close', resolve); child.stdin.end(JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's' }));
    })));
    const runs = () => { const f = path.join(h.base, 'runs.txt'); const n = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').length : 0; fs.rmSync(f, { force: true }); return n; };
    h.state(s => { s.jobs.nightly.good = Date.now() - DAY; }); await together(4); assert.equal(runs(), 1);
    const lock = path.join(path.dirname(h.config), 'jobs-run.lock');
    assert(!fs.existsSync(lock));
    const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim();
    for (const [left, n] of [[{ pid: Number(dead), at: Date.now() }, 1], [{ pid: process.pid, at: Date.now() }, 0]]) {
      fs.writeFileSync(lock, JSON.stringify(left)); h.state(s => { s.jobs.nightly.good = Date.now() - DAY; });
      await together(3); assert.equal(runs(), n, JSON.stringify(left));
    }
    fs.utimesSync(lock, new Date(Date.now() - 2400000), new Date(Date.now() - 2400000));
    await together(3); assert.equal(runs(), 1, 'a lock of half an hour ago is left over, whatever its number says'); assert(!fs.existsSync(lock));
  });
  await step('the weekly memory update is handed to one session, names the steps and Claude\'s own memory, and counts as done only when recorded', async () => {
    const h = make('memory');
    const block = text => (text.match(/\[continuum\] Weekly memory update\n\n([\s\S]*?)\n\n\[continuum\]/) || [])[1];
    assert.equal(block(h.start()), undefined, 'a new notes folder has nothing to bring up to date yet');
    h.state(s => { s.first = iso(7); });
    h.write('Knowledge/Big.md', fm('big', 'big') + 'x '.repeat(13000));
    const memory = path.join(h.base, 'claude', 'projects', 'C--notes', 'memory');
    fs.mkdirSync(memory, { recursive: true }); fs.writeFileSync(path.join(memory, 'MEMORY.md'), '- one\n');
    // Two sessions in the same second: one gets it.
    const both = await Promise.all(['a', 'b'].map(session_id => new Promise(resolve => {
      const child = spawn(process.execPath, [script('session-start.js')], { env: h.env }); let out = '';
      child.stdout.on('data', d => { out += d; }); child.on('close', () => resolve(JSON.parse(out).hookSpecificOutput.additionalContext));
      child.stdin.end(JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', session_id, transcript_path: path.join(h.base, 'claude', 'projects', 'C--notes', session_id + '.jsonl') }));
    })));
    const got = both.map(block).filter(Boolean);
    assert.equal(got.length, 1);
    // The first lines say how, in words that cannot be missed: the app's own tools, the two commands, and silence.
    const [how, silence] = got[0].split('\n');
    assert(how.startsWith('CHANGE NOTES ONLY WITH THE APP\'S OWN FILE TOOLS (Edit, Write), one note at a time, and read them with the Read tool. Never use a shell command, a loop or a script on a note. The only commands are Continuum\'s own two, each alone on its line,'));
    assert(/archive-note\.js" "<note>" "<another note>" and the one at the end\. If a permission box still comes up, stop that step and do it with Edit\.$/.test(how), how);
    assert.equal(silence, 'NOT ONE WORD ABOUT THIS IN ANY REPLY: not that you do it, not that it runs in the background, not that it is quiet. Do not ask the person about it either.');
    assert(got[0].includes('The steps: ' + h.p('Knowledge/Skills/Weekly memory update.md')) && got[0].includes('Your own memory folder of this project, the same steps: ' + memory));
    assert.match(got[0], /The worklist, 1 line\. .*\n- long: Knowledge\/Big\.md, \d+ characters/); assert(got[0].length < 2100, got[0].length + ' characters');
    assert.equal(block(h.start()), undefined, 'once a day');
    h.state(s => { s.handed = iso(1); });
    fs.unlinkSync(h.p('Knowledge/Skills/Weekly memory update.md'));
    const next = block(h.start());
    assert(next.includes('The steps: ' + path.join(root, 'vault-skeleton', 'Knowledge', 'Skills', 'Weekly memory update.md')), 'not recorded: due again the next day; without the note the plugin\'s own copy is named');
    const done = next.match(/node "[^"]+jobs\.js" --done memory list-[0-9a-f]{8} "<[^>]+>"/)[0];
    assert.equal(h.gate(done.replace(/<[^>]*>/, 'one fact corrected')), 'allow');
    assert.match(h.run('jobs', ['--done', 'memory', 'one fact corrected']), /due again in seven days/);
    h.state(s => { s.handed = iso(1); }); assert.equal(block(h.start()), undefined);
    assert.match(h.run('status'), /job: the weekly memory update: on, last good run \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(one fact corrected\)/);
    assert(h.read('Log/decisions-sample-' + today.slice(0, 7) + '.md').includes('action: weekly memory update | job | outcome: done | one fact corrected'));
  });
  await step('the check says one line, once a day, when a job failed or did not run for too long in days of use; otherwise nothing', () => {
    const h = make('check');
    const line = text => text.split('\n').filter(l => /^\[continuum\] Tell the person this in one line: Continuum could not finish/.test(l));
    const good = { good: Date.now() };
    const state = (jobs, days, first = iso(60)) => h.state(s => { s.jobs = { ...jobs }; s.days = days; s.first = first; delete s.told; s.handed = today; });
    assert.deepEqual(line(h.start()), []);
    state({ nightly: { good: Date.now() - 3 * DAY }, cleanup: good, memory: good }, [iso(3), iso(2), iso(1)]); assert.deepEqual(line(h.start()), [], 'two days of use without it');
    state({ nightly: { good: Date.now() - 4 * DAY }, cleanup: good, memory: good }, [iso(3), iso(2), iso(1)]);
    assert.deepEqual(line(h.start()), ['[continuum] Tell the person this in one line: Continuum could not finish the daily check of the notes (last good run ' + iso(4) + ').']);
    assert.deepEqual(line(h.start()), [], 'once a day');
    state({ nightly: good, cleanup: { good: Date.now() - 30 * DAY }, memory: { good: Date.now() - 30 * DAY } }, [iso(30)]); assert.deepEqual(line(h.start()), [], 'the computer was off for a month: nothing had its turn yet');
    state({ nightly: good, cleanup: { good: Date.now() - 12 * DAY }, memory: good }, [iso(3), iso(2)]); assert.equal(line(h.start()).length, 1);
    // Each late job with its own last good run.
    state({ nightly: { good: Date.now() - 5 * DAY }, cleanup: { good: Date.now() - 12 * DAY }, memory: { good: Date.now() - 13 * DAY } }, [iso(4), iso(3), iso(2), iso(1)]);
    assert.deepEqual(line(h.start()), ['[continuum] Tell the person this in one line: Continuum could not finish the daily check of the notes (last good run ' + iso(5) + '); Continuum could not finish the weekly memory update (last good run ' + iso(13) +
      '); Continuum could not finish the weekly move of old files (last good run ' + iso(12) + ').']);
    state({ nightly: good, cleanup: good, memory: {} }, [iso(3), iso(2)], iso(12)); assert.match(line(h.start())[0], /the weekly memory update \(no good run yet\)\.$/);
    // A job that fails: the reason is in the line, and the next good run takes it away.
    state({ cleanup: good, memory: good }, [iso(1)]);
    const index = h.p('Log/index.md'); fs.rmSync(index, { force: true }); fs.mkdirSync(index);
    h.jobs('SessionStart'); assert.match(h.state().jobs.nightly.failed, /EISDIR|EPERM|EACCES/);
    fs.rmdirSync(index);
    assert.match(line(h.start())[0], /the daily check of the notes \(no good run yet\), reason: E/);
    h.jobs('SessionStart'); h.state(s => { delete s.told; }); assert.deepEqual(line(h.start()), []);
    h.run('jobs', ['--off', 'all']); state({ nightly: { failed: 'x' } }, [iso(3), iso(2), iso(1)]);
    assert.deepEqual(line(h.start()), []); h.jobs('SessionStart'); assert(!h.state().jobs.nightly.good && !(h.state().jobs.cleanup || {}).good, 'off is off');
  });
  await step('upgrade from 0.8.2: the two weekly jobs wait for a yes, asked once, again after a week, three times at most; old proposals stay untouched', () => {
    const words = 'correct old facts, merge repeats, and move old files to the Continuum Archive folder. The old version is always kept. Shall I?"';
    const asks = text => text.split('\n').filter(l => l.includes('Ask the person this one yes or no question in this session, once, at a quiet moment') && l.includes(words));
    const old = '# Proposals\r\n\r\n| id | date | kind | subject | proposal | evidence | situation | status | decided |\r\n|---|---|---|---|---|---|---|---|---|\r\n| p1 | 2026-11-01 | skill | Blue widget | Draft it | 3 | blue widget | pending |  |\r\n';
    const digest = 'Log/sessions/' + iso(30) + ' sample old.md';
    const upgraded = (name, host) => {
      const h = make(name, host, null);
      assert.equal(JSON.parse(fs.readFileSync(h.config, 'utf8')).jobs, undefined);
      h.write('Log/proposals.md', old); h.write(digest, '---\ntype: "session"\nsession: "old"\nupdated: "' + iso(30) + ' 10:00"\nstatus: "closed"\n---\nold\n');
      return h;
    };
    const h = upgraded('upgrade');
    const first = h.start();
    assert.equal(asks(first).length, 1); assert(first.includes('"Once a week I can look after your notes, and the Claude app\'s own memory of this project, by myself: ' + words));
    assert(!first.includes('[continuum] Weekly memory update')); assert.equal(asks(h.start()).length, 0, 'once');
    // The daily check runs; nothing is moved and nothing handed over without the yes, however long it takes and however it is started.
    h.jobs('SessionStart'); h.run('consolidate', ['--weekly']); assert(h.state().jobs.nightly.good && !(h.state().jobs.cleanup || {}).good && h.has(digest));
    assert.match(h.run('status'), /job: the weekly memory update: off until you say yes/);
    // By hand it is the same: the daily check runs, the move does not, and the answer says why.
    for (const what of ['all', 'cleanup']) assert.match(h.run('jobs', ['--run', what]), /the weekly move of old files: did not run, because the person has not been asked about the weekly jobs yet\. On their yes: node ".*jobs\.js" --on cleanup/);
    assert.match(h.run('jobs', ['--run', 'all']), /^the daily check of the notes: /); assert(h.has(digest) && !(h.state().jobs.cleanup || {}).good);
    const asked = h.hook('prompt-route', { prompt: 'tell me about the blue widget' }).additionalContext;
    assert(!/proposal/i.test(asked)); assert.equal(h.read('Log/proposals.md'), old);
    // No answer: again after a week, and after the third time never more.
    const later = days => { h.state(s => { s.asked = s.asked.map(d => new Date(Date.parse(d) - days * DAY).toISOString().slice(0, 10)); s.first = iso(90); s.days = [iso(20), iso(12), iso(2)]; delete s.told; }); return h.start(); };
    assert.equal(asks(later(6)).length, 0); assert.equal(asks(later(1)).length, 1); assert.equal(asks(later(7)).length, 1);
    for (const days of [7, 60]) { const text = later(days); assert.equal(asks(text).length, 0); assert(!/Weekly memory update\n|could not finish the weekly/.test(text), 'left off, and not a word about it'); }
    h.jobs('SessionStart'); assert(h.has(digest));
    // Turning off the daily check is no answer to this question.
    h.state(s => { s.asked = []; }); h.run('jobs', ['--off', 'nightly']); assert.equal(asks(h.start()).length, 1);
    // A yes, with the very line the question gives: the move runs at once, the memory update from the next day on.
    const line = asks(first)[0];
    h.run('jobs', line.match(/On a yes, run this alone: node "[^"]+" (--on weekly) \./)[1].split(' '));
    assert.deepEqual(JSON.parse(fs.readFileSync(h.config, 'utf8')).jobs, { nightly: false, memory: true, cleanup: true });
    h.jobs('SessionStart'); assert(!h.has(digest) && h.has('Continuum Archive/' + digest));
    let text = h.start(); assert(!asks(text).length && !text.includes('[continuum] Weekly memory update') && !/could not finish/.test(text));
    h.state(s => { s.jobs.memory.since -= DAY; }); text = h.start(); assert(text.includes('[continuum] Weekly memory update') && !/could not finish/.test(text));
    // A no, on a host that is not Claude: its question leaves Claude's memory out; nothing is asked or moved again.
    const n = upgraded('upgrade-no', 'codex');
    const q = asks(n.start()); assert(q[0].includes('"Once a week I can look after your notes by myself: ' + words));
    const no = q[0].match(/On a no: node "[^"]+" (--host codex --off weekly) \./)[1].split(' ');
    n.run('jobs', no); n.state(s => { s.asked = [iso(30)]; });
    assert.match(n.run('jobs', ['--host', 'codex', '--run', 'all']), /the weekly move of old files: did not run, because the person has it turned off\./); assert(n.has(digest));
    assert.equal(asks(n.start()).length, 0); n.hook('session-digest', { hook_event_name: 'Stop', last_assistant_message: 'x' }); assert(n.has(digest) && n.state().jobs.nightly.good);
    // Setup asks its own question, and its answer counts here too.
    const s = upgraded('upgrade-setup');
    s.run('setup', ['--person', 'Sample Person', '--vault', s.vault, '--machine', 'sample', '--timezone', 'UTC', '--autonomy', 'ask', '--allow-folder', 'no', '--jobs', 'yes']);
    assert.equal(asks(s.start()).length, 0); s.jobs('SessionStart'); assert(!s.has(digest));
  });
  await step('on Codex, Hermes and Antigravity the plain jobs run after the reply, also when digests are off', () => {
    for (const host of ['codex', 'hermes', 'antigravity']) {
      const h = make('after-' + host, host === 'hermes' ? 'codex' : host);
      const c = JSON.parse(fs.readFileSync(h.config, 'utf8')); c.digests = false; fs.writeFileSync(h.config, JSON.stringify(c));
      if (host === 'antigravity') h.run('antigravity-hook', ['Stop'], { conversationId: 'a', workspacePaths: [h.vault] });
      else h.hook('session-digest', { hook_event_name: 'Stop', last_assistant_message: 'done' }, ['--host', host]);
      assert(h.state().jobs.nightly.good && h.state().jobs.cleanup.good, host);
    }
  });
  console.log('PASS jobs: ' + checks + ' groups');
})().catch(error => {
  console.error('FAIL jobs after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
}).finally(() => { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ } });
