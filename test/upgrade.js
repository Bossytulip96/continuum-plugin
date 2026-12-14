'use strict';
// Setup over a notes folder of an older version: the untouched starter rules make room for the nine new ones, only on
// a yes; a page with anything of the person's own in it is theirs and stays as it is; and
// the guided setup shows the answers of last time. The old pages are the ones 0.8.2 came with (test/starter-0.8.2).
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-upgrade-')));
const RULES = 'Knowledge/Working Agreements.md';
const SPLIT = 'Knowledge/Skills/Split a large note.md';
let checks = 0;
const step = (name, fn) => { fn(); checks++; console.log('PASS upgrade ' + checks + ': ' + name); };
const today = new Date().toISOString().slice(0, 10);
const fill = text => text.replace(/\{\{person\}\}/g, 'Sam').replace(/\{\{machine\}\}/g, 'old-pc').replace(/\{\{date\}\}/g, '2026-11-20');
const before = name => fill(fs.readFileSync(path.join(root, 'test', 'starter-0.8.2', path.basename(name)), 'utf8').replace(/\r\n/g, '\n'));
let made = 0;
// A home with the notes folder and the settings a 0.8.2 setup left.
function make(change = (text) => text, eol = '\n') {
  const home = path.join(temp, 'h' + (++made)); const vault = path.join(home, 'Documents', 'My Notes');
  const env = { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CODEX_HOME: path.join(home, '.codex'), CONTINUUM_DESKTOP: path.join(home, 'Desktop') };
  delete env.CONTINUUM_CONFIG; delete env.CONTINUUM_HOST; delete env.CONTINUUM_DEBUG; delete env.NODE_OPTIONS;
  const p = rel => path.join(vault, ...rel.split('/'));
  for (const name of [RULES, 'START HERE.md', SPLIT]) { fs.mkdirSync(path.dirname(p(name)), { recursive: true }); fs.writeFileSync(p(name), change(before(name), name).replace(/\n/g, eol)); }
  fs.mkdirSync(path.join(home, '.continuum'), { recursive: true });
  fs.writeFileSync(path.join(home, '.continuum', 'config.json'), JSON.stringify({ version: 1, person: 'Sam', vault, machine: 'old-pc', timezone: 'Europe/London', autonomy: 'ask' }));
  const run = (script, args, input = '', expected = 0) => {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { env, input, encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, expected, r.stdout + r.stderr); return r.stdout + r.stderr;
  };
  const h = { vault, p, run, has: rel => fs.existsSync(p(rel)), read: rel => fs.readFileSync(p(rel), 'utf8'),
    setup: (...more) => run('setup.js', ['--person', 'Sam', '--vault', vault, '--machine', 'new-pc', '--timezone', 'UTC', '--autonomy', 'ask', '--allow-folder', 'no', '--jobs', 'yes', ...more]),
    guided: answers => run('guided-setup.js', ['--host', 'claude'], answers.join('\n') + '\n'),
    archived: rel => fs.readFileSync(p('Continuum Archive/' + rel.replace(/\.md$/, '') + ' up to ' + today + '.md'), 'utf8') };
  return h;
}
const both = h => [h.read(RULES), h.read('START HERE.md')];
const rulesOf = text => (text.match(/^## Standing rules\s*\r?\n([\s\S]*?)(?=^## |$(?![\s\S]))/m) || ['', ''])[1].split(/\r?\n/).filter(l => /^\d+\. /.test(l));
try {
  step('untouched rules of 0.8.2: setup says so; with yes the nine new rules are in their place, on both pages, and the old pages are kept whole', () => {
    for (const eol of ['\n', '\r\n']) {
      const h = make(undefined, eol);
      const was = both(h);
      assert.match(h.setup(), /^Old starter rules: Knowledge\/Working Agreements\.md still has the starter rules of an older version, as they came\. Run this again with --new-rules yes/m);
      assert.deepEqual(both(h), was, 'without an answer nothing changes');
      const out = h.setup('--new-rules', 'yes');
      assert.match(out, /^The 9 new rules are in Knowledge\/Working Agreements\.md\. The old page is kept whole: Continuum Archive\/Knowledge\/Working Agreements up to /m);
      const [rules, start] = both(h);
      const template = fs.readFileSync(path.join(root, 'vault-skeleton', RULES), 'utf8').replace(/\r\n/g, '\n').replace(/\{\{person\}\}/g, 'Sam').replace(/\{\{machine\}\}/g, 'new-pc').replace(/\{\{date\}\}/g, today);
      const noFields = t => t.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
      assert.equal(noFields(rules), noFields(template), 'the page is the new one, the person\'s block of fields aside');
      assert.equal(rulesOf(rules).length, 9); assert.deepEqual(rulesOf(start), []);
      assert(!/Proposals|bottom line|never shortened|say back the principle/i.test(rules + start)); assert(start.includes('## What matters most right now') && start.includes('[[Weekly memory update]]'));
      // The two skill notes the new pages name are there, and one the person has under that name is not replaced.
      for (const n of ['Make a short page', 'Weekly memory update']) assert(h.read('Knowledge/Skills/' + n + '.md').includes('# ' + n) && out.includes('Added: Knowledge/Skills/' + n + '.md'));
      assert.equal(h.archived(RULES), was[0]); assert.equal(h.archived('START HERE.md'), was[1]);
      if (eol === '\r\n') assert(!/[^\r]\n|\r\r/.test(rules + start) && /^---\r\ntype: /.test(rules), 'Windows line endings stay, in the block of fields too');
      assert(!/Old starter rules/.test(h.setup())); assert.match(h.setup('--new-rules', 'yes'), /left as it is/); assert.deepEqual(both(h), [rules, start], 'a second time changes nothing');
    }
  });
  step('a skill note of the person\'s own with the same name is not replaced', () => {
    const h = make(); fs.writeFileSync(h.p('Knowledge/Skills/Weekly memory update.md'), 'MINE');
    const out = h.setup('--new-rules', 'yes'); assert.equal(h.read('Knowledge/Skills/Weekly memory update.md'), 'MINE'); assert(!out.includes('Added: Knowledge/Skills/Weekly') && out.includes('Added: Knowledge/Skills/Make a short page.md'));
  });
  step('a start page that is missing is said to be missing, not to be the person\'s own', () => {
    const h = make(); fs.unlinkSync(h.p('START HERE.md'));
    const out = h.setup('--new-rules', 'yes'); assert.match(out, /START HERE\.md is not in the notes folder, so there was nothing to renew there\./); assert(!/START HERE\.md has something/.test(out)); assert.equal(rulesOf(h.read(RULES)).length, 9);
  });
  step('with no, nothing changes', () => {
    const h = make(); const was = both(h);
    assert(!/Old starter rules/.test(h.setup('--new-rules', 'no'))); assert.deepEqual(both(h), was); assert(!fs.existsSync(h.p('Continuum Archive')));
  });
  step('one word of the person\'s own anywhere makes a page theirs: nothing is asked and nothing touched', () => {
    const rules = { 'a changed rule': t => t.replace('2. Put the bottom line first', '2. Put the bottom line FIRST'), 'an added rule': t => t.replace(/(\n12\. .*\n)/, '$113. My own rule.\n'), 'a rule taken out': t => t.replace(/\n12\. .*\n/, '\n'),
      'a line without a number under the rules': t => t.replace(/(\n12\. .*\n)/, '$1\nA remark of mine.\n'), 'a section of their own': t => t + '\n## Mine\n\nMINE\n', 'a word in another section': t => t.replace('4. Log it:', '4. LOG IT:'), 'a changed field': t => t.replace('when_to_use: "', 'when_to_use: "my words, ') };
    for (const [why, change] of Object.entries(rules)) {
      const h = make((text, name) => (name === RULES ? change(text) : text)); const was = both(h);
      assert.notEqual(was[0], before(RULES), why);
      assert(!/Old starter rules/.test(h.setup()), why); assert.match(h.setup('--new-rules', 'yes'), /The rules page was left as it is/); assert.deepEqual(both(h), was, why); assert(h.has(SPLIT), why);
      assert(!/starter rules of an older Continuum/.test(h.guided(['', '', '', '', '', ''])), why); assert.deepEqual(both(h), was, why);
    }
    // What setup filled in and the count of its use are no change of the person's.
    const used = make(text => text.replace('last_used: ""', 'last_used: "2026-12-01 10:00"').replace('times_used: 0', 'times_used: 7'));
    assert.match(used.setup('--new-rules', 'yes'), /9 new rules are in/); assert.match(used.read(RULES), /last_used: "2026-12-01 10:00"\ntimes_used: 7\n/);
    // A start page with a row of their own stays whole, and the person is told; the rules page is renewed.
    const h = make((text, name) => (name === RULES ? text : text.replace('| a passing thought |', '| my own topic | [[My Note]] | |\n| a passing thought |'))); const was = h.read('START HERE.md');
    assert.match(h.setup(), /^Old starter rules:/m);
    const out = h.guided(['', '', '', '', '', '', '']);
    assert(out.includes('  START HERE.md has something of your own in it, so it was left as it is, with its old list of rules. The rules that count are in Knowledge/Working Agreements.md.')); assert.equal(h.read('START HERE.md'), was); assert.equal(rulesOf(h.read(RULES)).length, 9);
  });
  step('the untouched old note "Split a large note" moves to the archive with the same yes; a changed one stays', () => {
    const h = make(); const was = h.read(SPLIT); assert.match(h.setup('--new-rules', 'yes'), /^Moved to Continuum Archive: Knowledge\/Skills\/Split a large note\.md$/m);
    assert(!h.has(SPLIT)); assert.equal(h.read('Continuum Archive/' + SPLIT), was);
    const own = make((text, name) => (name === SPLIT ? text + 'MINE\n' : text)); assert(!/Moved to/.test(own.setup('--new-rules', 'yes'))); assert(own.read(SPLIT).endsWith('MINE\n'));
  });
  step('the guided setup over it: every question shows the answer of last time, Return takes it; the rules are asked about; the end says where to see the jobs', () => {
    const h = make();
    const out = h.guided(['', '', '', '', '', '', '']);
    for (const shown of ['What is your name? [Sam]', 'Where should your notes folder live? [' + h.vault + ']', 'What should this computer be called in your notes? [old-pc]', 'Your time zone was Europe/London last time.', 'Turn on the two weekly jobs? (Y/n)',
      'Your rules page still has the starter rules of an older Continuum, just as they came. This version starts with nine new ones. With yes they take the place of the old ones, and the old page is kept whole in the folder Continuum Archive.',
      'Use the nine new rules? (Y/n)', '  The nine new rules: yes']) assert(out.includes(shown), shown + '\n' + out);
    assert(out.includes('To see the jobs and when each last ran: ' + (process.platform === 'darwin' ? 'run' : 'double-click') + ' "Continuum Check for Claude".'));
    assert.equal(rulesOf(h.read(RULES)).length, 9);
    const c = JSON.parse(fs.readFileSync(path.join(h.vault, '..', '..', '.continuum', 'config.json'), 'utf8'));
    assert.deepEqual([c.person, c.machine, c.timezone, c.jobs.memory], ['Sam', 'old-pc', 'Europe/London', true]);
    // The next run: nothing about rules; a no to the jobs is shown as the answer of last time, and Return keeps it.
    assert(!/starter rules of an older Continuum/.test(h.guided(['', '', '', '', 'n', ''])));
    const off = h.guided(['', '', '', '', '', '']); assert(off.includes('Turn on the two weekly jobs? Last time you chose off. (y/N)') && off.includes('  The two weekly jobs: off'));
    const no = make(); const was = both(no);
    assert(no.guided(['', '', '', '', '', 'n', '']).includes('  The nine new rules: no, your rules stay')); assert.deepEqual(both(no), was);
    const check = no.run('guided-setup.js', ['--host', 'claude', '--check']);
    assert.match(check, /^Everything is in place\.\n\nThe jobs that look after your notes:\n {2}- the daily check of the notes: on, last good run none yet\n/); assert.equal(check.match(/^ {2}- /gm).length, 4);
    assert(no.guided(['', '', '', '', '', 'n', '']).includes('Turn on the two weekly jobs? Last time you chose on. (Y/n)'));
    // The two light checks run whatever the answer was.
    const light = h.run('guided-setup.js', ['--host', 'claude', '--check']);
    assert.match(light, /- the daily check of the notes: on,/); assert.match(light, /- the check that these ran: on,/); assert.match(light, /- the weekly memory update: off,/); assert.match(light, /- the weekly move of old files: off,/);
    fs.renameSync(h.vault, h.vault + ' moved');
    assert(h.guided(['', h.vault + ' moved', '', '', '', '']).includes('The notes folder of last time is not there any more: ' + h.vault + '\nIf you moved it, type its new address.'));
  });
  step('the gate asks before the assistant runs setup with a yes to the new rules, and not for a no', () => {
    const h = make();
    const ask = value => JSON.parse(h.run('action-gate.js', [], JSON.stringify({ tool_name: 'Bash', cwd: h.vault, tool_input: { command: 'node "' + path.join(root, 'scripts', 'setup.js') + '" --person Sam --vault "' + h.vault +
      '" --machine pc --timezone UTC --autonomy ask --allow-folder no --jobs no --new-rules ' + value } }))).hookSpecificOutput || {};
    assert.equal(ask('yes').permissionDecision, 'ask'); assert.equal(ask('no').permissionDecision, undefined);
  });
  const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  const page090 = git('show', 'v0.9.0:vault-skeleton/' + RULES); const start090 = git('show', 'v0.9.0:vault-skeleton/START HERE.md');
  if (git('rev-parse', '--verify', 'v0.9.0').status !== 0) console.log('SKIP upgrade: the way from 0.9.0, the tag v0.9.0 is not in this folder');
  else step('untouched rules of 0.9.0: the question comes, yes puts the new wording in place, and a start page that did not change is left alone', () => {
    assert.equal(page090.status, 0, page090.stderr); assert.equal(start090.status, 0, start090.stderr);
    const h = make((text, name) => (name === RULES ? fill(page090.stdout.replace(/\r\n/g, '\n')) : name === 'START HERE.md' ? fill(start090.stdout.replace(/\r\n/g, '\n')) : text));
    const was = both(h);
    assert.match(h.setup(), /^Old starter rules:/m);
    const out = h.setup('--new-rules', 'yes');
    assert.match(out, /^The 9 new rules are in /m); assert(!/START HERE\.md/.test(out), out);
    assert.match(h.read(RULES), /^2\. How we start: something small and clear I just do/m); assert.equal(h.archived(RULES), was[0]); assert.equal(h.read('START HERE.md'), was[1]);
    assert(!fs.existsSync(h.p('Continuum Archive/START HERE up to ' + today + '.md')), 'no copy of a page that did not change');
    assert(!/Old starter rules/.test(h.setup()));
  });
  const commits = git('log', '--format=%H', 'v0.8.2', '--', 'vault-skeleton');
  if (commits.status !== 0 || !commits.stdout.trim()) console.log('SKIP upgrade: the starter rules of every release, this folder has no git history');
  else step('the starter rules of every release from 0.1.0 to 0.9.0 are known', () => {
    const S = require('../scripts/lib/starter'); const known = require('../scripts/lib/starter-before.json');
    const list = [...commits.stdout.trim().split('\n'), 'v0.9.0']; // between those two only the released page counts
    assert.equal(git('rev-parse', '--verify', 'v0.9.0').status, 0, 'the tag v0.9.0 is here');
    for (const rev of list) for (const name of [S.RULES, S.START, S.SPLIT]) {
      const page = git('show', rev + ':vault-skeleton/' + name);
      if (page.status === 0) assert(known[name].includes(S.digest(page.stdout)), rev + ' ' + name);
    }
    console.log('     ' + list.length + ' versions of the starter notes checked');
  });
  console.log('PASS upgrade: ' + checks + ' groups');
} catch (error) {
  console.error('FAIL upgrade after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
} finally { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ } }
