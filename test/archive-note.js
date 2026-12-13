'use strict';
// archive-note.js: a note is copied whole and compared; a copy belongs to a note by its exact path or by a rename that
// was written down; a short page has to be short, to open by its words and to name every copy of its own.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-archive-')));
const DAY = 86400000;
let checks = 0;
const step = (name, fn) => { fn(); checks++; console.log('PASS archive-note ' + checks + ': ' + name); };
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
try {
  step('archive-note: a dry run changes nothing; the copy is the note byte for byte; nothing is overwritten; only notes are taken', () => {
    const h = make('archive');
    const bytes = Buffer.concat([Buffer.from('\ufeff' + fm('roof', 'roof') + '# Roof\r\n\r\nold line\r\n', 'utf8'), Buffer.from([0xe9, 0x0d, 0x0a])]);
    h.write('Knowledge/House/Roof.md', bytes);
    const to = 'Continuum Archive/Knowledge/House/Roof up to ' + today + '.md';
    const dry = h.run('archive-note', ['--dry-run', 'Knowledge/House/Roof.md']);
    assert(dry.startsWith('Dry run, nothing was copied: Knowledge/House/Roof.md (') && dry.includes(bytes.length + ' bytes) to ' + to)); assert(!h.has('Continuum Archive'));
    assert.match(h.run('archive-note', ['Knowledge/House/Roof.md', h.p('Home.md')]), /^Copied whole and checked: Knowledge\/House\/Roof\.md .*\nCopied whole and checked: Home\.md /);
    assert(fs.readFileSync(h.p(to)).equals(bytes)); assert(fs.readFileSync(h.p('Knowledge/House/Roof.md')).equals(bytes));
    assert.match(h.run('archive-note', ['Knowledge/House/Roof.md']), /^Already there, the same: /);
    h.write('Knowledge/House/Roof.md', 'another text');
    assert.match(h.run('archive-note', ['Knowledge/House/Roof.md']), /Roof up to \d{4}-\d{2}-\d{2} \(2\)\.md/); assert(fs.readFileSync(h.p(to)).equals(bytes));
    fs.rmSync(h.p(to.replace('.md', ' (2).md'))); // the checks further down look for every copy of this note
    fs.writeFileSync(path.join(h.base, 'outside.md'), 'x');
    for (const bad of ['../outside.md', 'Knowledge/None.md', to, '.backups/x.md', 'Knowledge']) assert.match(h.run('archive-note', [bad], undefined, 1), /nothing was copied/, bad);
    // Claude's own memory folder of a project: the one place outside the notes it takes a file from.
    const memory = path.join(h.base, 'claude', 'projects', 'C--notes', 'memory', 'roof.md');
    fs.mkdirSync(path.dirname(memory), { recursive: true }); fs.writeFileSync(memory, 'a memory');
    assert.match(h.run('archive-note', [memory]), /to Continuum Archive\/Claude memory\/C--notes\/roof up to /);
    h.run('archive-note', ['--check', 'Knowledge/House/Roof.md'], undefined, 1);
    h.write('Knowledge/House/Roof.md', fm('roof', 'roof') + '# Roof\n\nTrue now.\n\n## Where the rest is\n\n- [[' + to.slice(0, -3) + ']]: old line\n');
    assert.match(h.run('archive-note', ['--check', 'Knowledge/House/Roof.md']), /is a short page: \d+ characters; its whole original is Continuum Archive/);
    // A link to the archived copy of some other note is not the original of this one; the own copy beside it is found.
    const page = h.read('Knowledge/House/Roof.md');
    h.write('Knowledge/Garden.md', fm('garden', 'garden') + 'GARDEN\n'); h.run('archive-note', ['Knowledge/Garden.md']);
    const garden = 'Continuum Archive/Knowledge/Garden up to ' + today + '.md';
    h.write('Knowledge/House/Roof.md', page.replace(to.slice(0, -3), garden.slice(0, -3)));
    assert.match(h.run('archive-note', ['--check', 'Knowledge/House/Roof.md'], undefined, 1), /the copy it names is of another note \(Continuum Archive\/Knowledge\/Garden up to/);
    h.write('Knowledge/House/Roof.md', page + '- [[' + garden.slice(0, -3) + ']]: the garden\n');
    assert.match(h.run('archive-note', ['--check', 'Knowledge/House/Roof.md']), /its whole original is Continuum Archive\/Knowledge\/House\/Roof up to/);
    // Shortened a second time: the page has to name both copies, the first one too.
    h.write('Knowledge/Twice.md', fm('twice', 'twice') + 'FIRST\n'); h.run('archive-note', ['Knowledge/Twice.md']);
    h.write('Knowledge/Twice.md', fm('twice', 'twice') + 'SECOND\n'); h.run('archive-note', ['Knowledge/Twice.md']);
    const c1 = 'Continuum Archive/Knowledge/Twice up to ' + today; const twice = list => fm('twice', 'twice') + '# T\n\n## Where the rest is\n\n' + list.map(x => '- [[' + x + ']]: a\n').join('');
    h.write('Knowledge/Twice.md', twice([c1 + ' (2)'])); assert.match(h.run('archive-note', ['--check', 'Knowledge/Twice.md'], undefined, 1), /has lost an earlier copy of this note: Continuum Archive\/Knowledge\/Twice up to \d{4}-\d{2}-\d{2}\.md/);
    h.write('Knowledge/Twice.md', twice([c1, c1 + ' (2)'])); h.run('archive-note', ['--check', 'Knowledge/Twice.md']);
    // Renamed and moved since it was copied: it counts once the rename is written down.
    fs.renameSync(h.p('Knowledge/House/Roof.md'), h.p('Knowledge/Tiles.md'));
    const asks = h.run('archive-note', ['--check', 'Knowledge/Tiles.md'], undefined, 1); // the same pattern field alone is no proof
    const line = asks.match(/write it down first: node "[^"]+archive-note\.js" (--renamed) "([^"]+)" "([^"]+)"/).slice(1);
    assert.deepEqual(line, ['--renamed', 'Knowledge/House/Roof.md', 'Knowledge/Tiles.md']); assert.equal(h.gate('node "' + script('archive-note.js') + '" --renamed "a.md" "b.md"'), 'allow');
    assert.match(h.run('archive-note', line), /^Written down: Knowledge\/House\/Roof\.md is now Knowledge\/Tiles\.md/); assert.match(h.run('archive-note', ['--check', 'Knowledge/Tiles.md']), /Roof up to/);
    // A note of the same name in another folder is another note; a rename is written down only when it happened.
    h.write('Knowledge/Other/Garden.md', fm('garden', 'garden') + '## Where the rest is\n\n- [[' + garden.slice(0, -3) + ']]\n');
    assert.match(h.run('archive-note', ['--check', 'Knowledge/Other/Garden.md'], undefined, 1), /the copy it names is of another note/);
    assert.match(h.run('archive-note', ['--renamed', 'Knowledge/Garden.md', 'Knowledge/Other/Garden.md'], undefined, 1), /is still there, so it was not renamed/);
    assert.match(h.run('archive-note', ['--renamed', 'Knowledge/Nothing.md', 'Knowledge/Garden.md'], undefined, 1), /holds no copy of Knowledge\/Nothing\.md/);
    h.write('Knowledge/House/Roof.md', page);
    h.write('Knowledge/House/Roof.md', h.read('Knowledge/House/Roof.md') + 'x'.repeat(9000));
    assert.match(h.run('archive-note', ['--check', 'Knowledge/House/Roof.md'], undefined, 1), /a short page has 9000 or fewer/);
  });
  console.log('PASS archive-note: ' + checks + ' groups');
} catch (error) {
  console.error('FAIL archive-note after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
} finally { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ } }
