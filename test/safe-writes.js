'use strict';
// Nothing is half written and no text is lost: a crash in the middle of writing a config leaves the whole old one;
// the state is never changed without its lock; a file moved to the archive never takes the place of another; a note
// saved while its use is counted keeps that save. The crash and the second writer are played by a small file that Node
// loads before the script (--require), so the scripts themselves are the real ones.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-safe-')));
const vault = path.join(temp, 'My Notes');
const dir = path.join(temp, 'config');
const config = path.join(dir, 'config.json');
const env = { ...process.env, USERPROFILE: path.join(temp, 'home'), HOME: path.join(temp, 'home'), CONTINUUM_CONFIG: config, CLAUDE_CONFIG_DIR: path.join(temp, 'claude'),
  CODEX_HOME: path.join(temp, 'codex'), CONTINUUM_DESKTOP: path.join(temp, 'desktop') };
delete env.CONTINUUM_DEBUG; delete env.CONTINUUM_HOST; delete env.NODE_OPTIONS;
let checks = 0;
const step = (name, fn) => { fn(); checks++; console.log('PASS safe-writes ' + checks + ': ' + name); };
const p = rel => path.join(vault, ...rel.split('/'));
const read = rel => fs.readFileSync(p(rel), 'utf8');
const write = (rel, text) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); };
const iso = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const tree = d => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? tree(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
// meddle: code that runs before the script, with fs and the real functions at hand.
function run(script, args = [], { input, meddle, expected = 0 } = {}) {
  const e = { ...env };
  if (meddle) {
    const file = path.join(temp, 'meddle.js');
    fs.writeFileSync(file, 'const fs = require("fs"); const path = require("path"); const real = { ...fs }; const vault = ' + JSON.stringify(vault) + ';\n' + meddle);
    e.NODE_OPTIONS = '--require "' + file.split(path.sep).join('/') + '"';
  }
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', script + '.js'), ...args], { cwd: root, env: e, encoding: 'utf8', timeout: 60000, input: input ? JSON.stringify(input) : '' });
  assert.equal(r.status, expected, script + ' ' + args.join(' ') + ': ' + r.stderr + r.stdout);
  return r.stdout + r.stderr;
}
const setup = (...more) => ['--person', 'Sample Person', '--vault', vault, '--machine', 'sample', '--timezone', 'UTC', '--autonomy', 'ask', '--allow-folder', 'no', ...more];
const state = change => { const f = path.join(dir, 'jobs.json'); const s = JSON.parse(fs.readFileSync(f, 'utf8')); if (change) { change(s); fs.writeFileSync(f, JSON.stringify(s)); } return s; };
const gate = () => JSON.parse(run('action-gate', [], { input: { tool_name: 'Bash', tool_input: { command: 'echo hello' }, cwd: vault } }));
try {
  run('setup', setup('--jobs', 'yes'));
  step('a crash while a config or a state file is written leaves the whole old one, and the gate goes on working', () => {
    run('approve', ['new-note', 'yes']); run('jobs', ['--run', 'nightly']);
    const cut = {
      'half of the text is written': name => 'fs.writeFileSync = (f, d, ...a) => { if (!(String(f).includes(' + JSON.stringify(name + '.') + ') && String(f).endsWith(".tmp"))) return real.writeFileSync(f, d, ...a); real.writeFileSync(f, d.slice(0, d.length / 2), ...a); process.exit(70); };',
      'the text is written and has not taken the name yet': name => 'fs.renameSync = (a, b) => { if (String(b).endsWith(' + JSON.stringify(name) + ')) process.exit(70); return real.renameSync(a, b); };'
    };
    for (const [name, script, args, input] of [['config.json', 'setup', setup('--jobs', 'no')], ['config.json', 'jobs', ['--off', 'all']], ['approvals.json', 'approve', ['email-send', 'yes']],
      ['jobs.json', 'jobs', ['--done', 'memory', 'x']]]) {
      const file = path.join(dir, name);
      const before = fs.readFileSync(file);
      for (const [when, meddle] of Object.entries(cut)) {
        run(script, args, { input, meddle: meddle(name), expected: 70 });
        assert(fs.readFileSync(file).equals(before), name + ', ' + script + ': ' + when);
      }
      assert.deepEqual(gate(), {}, 'the gate still reads its config after ' + script);
      run(script, args); assert(!fs.readFileSync(file).equals(before), name + ': the same command works afterwards');
      run('setup', setup('--jobs', 'yes'));
    }
    // What was written is read back: a disk that keeps something else is noticed before the old file is replaced.
    const before = fs.readFileSync(config);
    const waste = () => fs.readdirSync(dir).filter(f => f.endsWith('.tmp')).length;
    const n = waste();
    assert.match(run('jobs', ['--off', 'all'], { expected: 1, meddle: 'fs.readFileSync = (f, ...a) => (/config\\.json\\..*\\.tmp$/.test(String(f)) ? Buffer.from("other") : real.readFileSync(f, ...a));' }), /did not read back the same/);
    assert(fs.readFileSync(config).equals(before)); assert.equal(waste(), n, 'and the new text is taken away');
    // What a crash left beside the files goes with the daily check, a day later.
    for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.tmp'))) fs.utimesSync(path.join(dir, f), new Date(Date.now() - 2 * 86400000), new Date(Date.now() - 2 * 86400000));
    run('jobs', ['--run', 'nightly']); assert(n > 0 && waste() === 0);
  });
  step('without its lock nothing in the state changes and the job is due again; a lock goes only with its owner or with age', () => {
    const lock = path.join(dir, 'jobs.json.lock');
    run('jobs', ['--on', 'all']); run('jobs', ['--run', 'nightly']);
    state(s => { s.jobs.nightly.good = Date.now() - 86400000; s.jobs.cleanup.good = Date.now(); s.first = iso(30); });
    const before = fs.readFileSync(path.join(dir, 'jobs.json'));
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: Date.now() })); // this test, alive
    fs.utimesSync(lock, new Date(Date.now() - 60000), new Date(Date.now() - 60000)); // a minute old is not old
    run('jobs', ['--hook'], { input: { hook_event_name: 'SessionStart' } });
    const text = run('session-start', [], { input: { session_id: 'a', source: 'startup' } });
    assert(/Standing rules/.test(text) && !/Weekly memory update\\n/.test(text), 'the session starts, without handing over a job');
    assert.match(run('jobs', ['--done', 'memory', 'x'], { expected: 1 }), /nothing was recorded\. Run the same line again/);
    assert.match(run('jobs', ['--on', 'weekly'], { expected: 0 }), /the weekly memory update: on/); // nothing to turn on, so nothing to record
    assert(fs.readFileSync(path.join(dir, 'jobs.json')).equals(before)); assert(fs.existsSync(lock));
    const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim();
    for (const [owner, age] of [[Number(dead), 0], [process.pid, 11 * 60000]]) {
      state(s => { s.jobs.nightly.good = Date.now() - 86400000; s.checked = 0; });
      fs.writeFileSync(lock, JSON.stringify({ pid: owner })); fs.utimesSync(lock, new Date(Date.now() - age), new Date(Date.now() - age));
      run('jobs', ['--hook'], { input: { hook_event_name: 'SessionStart' } });
      assert(state().jobs.nightly.good > Date.now() - 60000); assert(!fs.existsSync(lock) && !fs.existsSync(lock + '.clearing'));
    }
  });
  step('a file moved to the archive never replaces one that appears there at that very moment, and a late save is not lost', () => {
    const name = 'Log/sessions/' + iso(20) + ' sample s1.md';
    const digest = '---\ntype: "session"\nsession: "s1"\nupdated: "' + iso(20) + ' 10:00"\nstatus: "closed"\n---\nMINE\n';
    const there = 'Continuum Archive/' + name;
    const all = () => tree(vault).filter(f => f.includes('sample s1')).map(f => fs.readFileSync(f, 'utf8')).sort();
    // Another computer writes the same name in the archive after the look and before the copy.
    write(name, digest);
    run('jobs', ['--run', 'cleanup'], { meddle: 'let once = false; fs.copyFileSync = (a, b, m) => { if (!once && String(b).includes("sample s1")) { once = true; real.mkdirSync(path.dirname(b), { recursive: true }); real.writeFileSync(b, "THEIRS"); } return real.copyFileSync(a, b, m); };' });
    assert.equal(read(there), 'THEIRS'); assert.equal(read(there.replace('.md', ' (2).md')), digest); assert(!fs.existsSync(p(name)));
    // The note is saved again after it was compared, right before it is taken away: that text goes back to its place.
    fs.rmSync(p('Continuum Archive'), { recursive: true }); write(name, digest);
    run('jobs', ['--run', 'cleanup'], { meddle: 'fs.renameSync = (a, b) => { if (String(b).endsWith(".old")) real.appendFileSync(a, "LATE LINE\\n"); return real.renameSync(a, b); };' });
    assert.equal(read(name), digest + 'LATE LINE\n'); assert(all().includes(digest)); assert(!tree(vault).some(f => f.endsWith('.old')));
    // A crash between the copy and the taking away: the note is still there, and whole in the archive as well.
    fs.rmSync(p('Continuum Archive'), { recursive: true }); write(name, digest);
    run('jobs', ['--run', 'cleanup'], { expected: 70, meddle: 'fs.renameSync = (a, b) => { if (String(b).endsWith(".old")) process.exit(70); return real.renameSync(a, b); };' });
    assert.equal(read(name), digest); assert.equal(read(there), digest);
    // Home.md saved while its old lines are copied: the save stays, and the lines go next time.
    write('Home.md', '# Home\n\n- ' + iso(30) + ': Old line\n- ' + iso(1) + ': New line\n');
    run('jobs', ['--run', 'cleanup'], { meddle: 'let once = false; fs.writeFileSync = (f, ...a) => { real.writeFileSync(f, ...a); if (!once && /Home\\.md\\..*\\.tmp$/.test(String(f))) { once = true; real.appendFileSync(path.join(vault, "Home.md"), "- saved just now\\n"); } };' });
    assert(read('Home.md').includes('saved just now') && read('Home.md').includes('Old line'));
    run('jobs', ['--run', 'cleanup']); assert(read('Home.md').includes('saved just now') && !read('Home.md').includes('Old line'));
    assert(read('Continuum Archive/Home/Home ' + iso(30).slice(0, 7) + '.md').split('Old line').length === 2);
  });
  step('a note saved while its use is counted keeps the save; only the count is missed', () => {
    const note = '---\ntype: reference\npattern: roof\nabout: x\nwhen_to_use: "the roof"\ntrust: ask\nstatus: active\nsuperseded_by: ""\nlast_used: ""\ntimes_used: 0\n---\nROOF\n';
    write('Knowledge/Roof.md', note);
    const ask = (session_id, meddle) => run('prompt-route', [], { input: { session_id, prompt: 'what about the roof' }, meddle });
    assert.match(ask('r1', 'fs.writeFileSync = (f, ...a) => { real.writeFileSync(f, ...a); if (/Roof\\.md\\..*\\.tmp$/.test(String(f))) real.appendFileSync(path.join(vault, "Knowledge", "Roof.md"), "SAVED MEANWHILE\\n"); };'), /ROOF/);
    assert.equal(read('Knowledge/Roof.md'), note + 'SAVED MEANWHILE\n'); assert(!tree(vault).some(f => f.endsWith('.tmp')));
    ask('r2'); assert.match(read('Knowledge/Roof.md'), /times_used: 1\n[\s\S]*SAVED MEANWHILE/);
  });
  step('two sessions that start the decision log of a month at the same moment both keep their line', () => {
    for (const f of tree(p('Log')).filter(x => path.basename(x).startsWith('decisions-'))) fs.rmSync(f);
    run('decision-log', ['mine', 'x', 'done', 'MY LINE'], { meddle: 'fs.existsSync = f => (/decisions-/.test(String(f)) ? false : real.existsSync(f)); let once = false; fs.writeFileSync = (f, ...a) => { if (!once && /decisions-/.test(String(f))) { once = true; real.writeFileSync(f, "THEIR LINE\\n"); } return real.writeFileSync(f, ...a); };' });
    const log = tree(p('Log')).filter(x => path.basename(x).startsWith('decisions-')).map(f => fs.readFileSync(f, 'utf8')).join('');
    assert(log.includes('THEIR LINE') && log.includes('MY LINE'), log);
  });
  console.log('PASS safe-writes: ' + checks + ' groups');
} catch (error) {
  console.error('FAIL safe-writes after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
} finally { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ } }
