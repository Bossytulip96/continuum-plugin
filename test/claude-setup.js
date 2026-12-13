'use strict';
// Double-click route for the Claude desktop app: setup.js (claude host) --hooks user writes Continuum's hook
// entries into Claude's user settings.json (CLAUDE_CONFIG_DIR in a temp folder), merged with foreign keys and
// hooks; idempotent; a moved program folder replaces old entries; --remove keeps the rest; invalid JSON is left
// alone; dated copies; status lines. A plain setup.js run (the plugin route) still writes no hooks.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
// The real path: on a Mac the temporary folder sits behind a link (/var is /private/var), and setup writes real paths.
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-claudesetup-')));
const home = path.join(temp, 'home');
const claudeDir = path.join(temp, 'claude');
const settings = path.join(claudeDir, 'settings.json');
const vault = path.join(temp, 'My Vault');
const copies = path.join(home, '.continuum', 'claude-settings-copies');
const env = { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: claudeDir, CODEX_HOME: path.join(temp, 'codex') };
delete env.CONTINUUM_CONFIG; delete env.CONTINUUM_DEBUG; delete env.CONTINUUM_HOST;
const answers = ['--person', 'Sample Person', '--vault', vault, '--machine', 'sample', '--timezone', 'UTC', '--autonomy', 'ask', '--allow-folder', 'no'];
let checks = 0;
function run(name, args, expected = 0, from = root) {
  const r = spawnSync(process.execPath, [path.join(from, 'scripts', name + '.js'), ...args], { cwd: temp, env, encoding: 'utf8', timeout: 15000 });
  assert.ifError(r.error); assert.equal(r.status, expected, r.stderr + r.stdout);
  return r.stdout + r.stderr;
}
const read = () => JSON.parse(fs.readFileSync(settings, 'utf8'));
const entries = data => Object.entries(data.hooks || {}).flatMap(([e, gs]) => gs.flatMap(g => g.hooks.map(h => ({ e, m: g.matcher, h }))));
// Every line of hooks/hooks.json: the ten parts of the start text and of the routed notes, the gate, the digest, the jobs.
const COUNT = Object.values(JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8')).hooks).flatMap(gs => gs.flatMap(g => g.hooks)).length;
const slash = p => p.split(path.sep).join('/');
const foreign = { permissions: { allow: ['Bash(ls)'], deny: ['Read(./secret)'] }, enabledPlugins: { 'other@market': true }, model: 'sample-model',
  hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo other-stop' }] }],
    Notification: [{ matcher: '', hooks: [{ type: 'command', command: 'echo other-note' }] }] } };
function step(name, fn) { fn(); checks++; console.log('PASS claude-setup ' + checks + ': ' + name); }
try {
  step('a plain setup run (the plugin route) writes no hooks and no settings file', () => {
    const out = run('setup', answers);
    assert(!/Claude hooks/.test(out)); assert(!fs.existsSync(settings));
    assert(fs.existsSync(path.join(home, '.continuum', 'config.json')) && fs.existsSync(path.join(vault, 'START HERE.md')));
    assert(!/claude hooks/.test(run('status', [])), 'status says nothing about hooks that are not expected');
  });
  step('fresh settings file: the exec-form entries from hooks/hooks.json with absolute node and program paths', () => {
    const out = run('setup', [...answers, '--hooks', 'user']);
    assert.equal(COUNT, 26);
    assert(out.includes('(' + COUNT + ' Continuum hook(s); 0 other hook(s) kept)') && /Claude hooks written: .*settings\.json/.test(out), out);
    const template = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'hooks.json'), 'utf8')).hooks;
    const data = read();
    assert.deepEqual(Object.keys(data), ['hooks']);
    assert.deepEqual(Object.keys(data.hooks), Object.keys(template));
    for (const [event, groups] of Object.entries(template)) groups.forEach((g, i) => {
      assert.equal(data.hooks[event][i].matcher, g.matcher);
      g.hooks.forEach((h, j) => assert.deepEqual(data.hooks[event][i].hooks[j], { type: 'command', command: process.execPath,
        args: [h.args[0].replace('${CLAUDE_PLUGIN_ROOT}', slash(root)), ...h.args.slice(1)], timeout: h.timeout, ...(h.async ? { async: true } : {}) }));
    });
    for (const { h } of entries(data)) assert(fs.existsSync(h.args[0]) && path.isAbsolute(h.command));
  });
  step('the written hook line really runs: SessionStart stdin gives the start page and the standing rules back', () => {
    const h = read().hooks.SessionStart[0].hooks[0];
    const e2 = { ...env }; delete e2.CLAUDE_PLUGIN_ROOT;
    const r = spawnSync(h.command, h.args, { cwd: vault, env: e2, encoding: 'utf8', timeout: 15000,
      input: JSON.stringify({ session_id: 's1', hook_event_name: 'SessionStart', source: 'startup', cwd: vault }) });
    assert.equal(r.status, 0, r.stderr);
    const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    assert.match(text, /# START HERE/); assert.match(text, /\[continuum\] Standing rules\s+1\. How I answer you/);
  });
  step('a second run rewrites nothing and makes no copy', () => {
    const before = fs.readFileSync(settings); const stat = fs.statSync(settings).mtimeMs;
    assert.match(run('setup', [...answers, '--hooks', 'user']), /Claude hooks unchanged/);
    assert(fs.readFileSync(settings).equals(before)); assert.equal(fs.statSync(settings).mtimeMs, stat);
    assert(!fs.existsSync(copies));
  });
  step('merge into a file with foreign keys and hooks: all kept, a dated copy made, then idempotent', () => {
    fs.writeFileSync(settings, JSON.stringify(foreign, null, 4));
    const before = fs.readFileSync(settings, 'utf8');
    assert.match(run('setup', [...answers, '--hooks', 'user']), /26 Continuum hook\(s\); 2 other hook\(s\) kept\)[\s\S]*kept at .*settings-\d{8}-\d{6}\.json/);
    const data = read();
    for (const k of ['permissions', 'enabledPlugins', 'model']) assert.deepEqual(data[k], foreign[k], k);
    assert.deepEqual(data.hooks.Notification, foreign.hooks.Notification);
    assert.deepEqual(data.hooks.Stop[0], foreign.hooks.Stop[0], 'the foreign Stop hook stays first');
    assert.equal(entries(data).length, COUNT + 2);
    const kept = fs.readdirSync(copies);
    assert.equal(kept.length, 1); assert.equal(fs.readFileSync(path.join(copies, kept[0]), 'utf8'), before);
    assert.match(run('setup', [...answers, '--hooks', 'user']), /unchanged/); assert.equal(fs.readdirSync(copies).length, 1);
    assert(!fs.readdirSync(claudeDir).some(f => f.endsWith('.tmp')), 'no temporary file left');
  });
  step('--allow-folder yes adds the vault to the allowed folders and keeps every other permission', () => {
    run('setup', [...answers.slice(0, -1), 'yes', '--hooks', 'user']);
    const data = read();
    assert.deepEqual(data.permissions.allow, foreign.permissions.allow); assert.deepEqual(data.permissions.deny, foreign.permissions.deny);
    assert.deepEqual(data.permissions.additionalDirectories, [vault]); assert.equal(entries(data).length, COUNT + 2);
  });
  step('a moved program folder (or another node path) replaces the old entries instead of adding more', () => {
    const moved = path.join(temp, 'continuum-moved');
    for (const n of ['scripts', 'hooks', 'vault-skeleton']) fs.cpSync(path.join(root, n), path.join(moved, n), { recursive: true });
    const data = read();
    data.hooks.Stop.push({ hooks: [{ type: 'command', command: 'node', args: ['C:/Old/.continuum/program/scripts/session-digest.js'], timeout: 8 }] });
    fs.writeFileSync(settings, JSON.stringify(data));
    assert.match(run('setup', [...answers, '--hooks', 'user'], 0, moved), /26 Continuum hook\(s\); 2 other hook\(s\) kept/);
    const after = entries(read());
    assert.equal(after.length, COUNT + 2);
    const mine = after.filter(x => x.h.args);
    assert.equal(mine.length, COUNT); for (const x of mine) assert(x.h.args[0].startsWith(slash(moved) + '/scripts/'), x.h.args[0]);
    fs.rmSync(moved, { recursive: true });
    assert.match(run('status', ['--guided'], 1), /FAIL claude hooks: 26 Continuum hook\(s\).*missing script/);
    run('setup', [...answers, '--hooks', 'user']);
  });
  step('another program\'s hook in a folder that only has "continuum" in its name is never taken out', () => {
    const tool = path.join(temp, 'my-continuum-tool'); const real = path.join(temp, 'older copy');
    for (const [dir, name] of [[tool, 'their-tool'], [real, 'continuum']]) {
      fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ name })); fs.writeFileSync(path.join(dir, 'scripts', 'session-digest.js'), '');
    }
    const line = p => ({ type: 'command', command: 'node', args: [p], timeout: 8 });
    const theirs = [slash(tool) + '/scripts/session-digest.js', 'C:/Gone/continuum/scripts/action-gate.js', 'C:/Gone/continuum-notes/scripts/session-start.js'];
    const mine = [slash(real) + '/scripts/session-digest.js', 'D:/Gone/.continuum/program/scripts/session-start.js'];
    fs.writeFileSync(settings, JSON.stringify({ hooks: { Stop: [{ hooks: [...theirs, ...mine].map(line) }] } }));
    assert.match(run('setup', [...answers, '--hooks', 'user']), /26 Continuum hook\(s\); 3 other hook\(s\) kept/);
    assert.deepEqual(read().hooks.Stop[0].hooks, theirs.map(line));
    run('setup', ['--remove']); assert.deepEqual(read(), { hooks: { Stop: [{ hooks: theirs.map(line) }] } });
  });
  step('a change to the rule that is broken off half way is put right by status, by the next setup and by Remove', () => {
    const rule = 'Edit(/' + (process.platform === 'win32' ? '/' + vault[0].toLowerCase() + slash(vault).slice(2) : vault) + '/**)';
    const note = path.join(home, '.continuum', 'claude-allow.json');
    const yes = [...answers, '--jobs', 'yes'];
    // Ends the program like a power cut, right before or right after settings.json gets its new text.
    const cut = path.join(temp, 'cut.js');
    fs.writeFileSync(cut, 'const fs = require("fs"); const real = fs.renameSync; fs.renameSync = (a, b) => { const hit = /settings\\.json$/.test(b); if (hit && process.env.CUT === "before") process.exit(70); real(a, b); if (hit) process.exit(70); };');
    const broken = (when, args) => { env.NODE_OPTIONS = '--require "' + slash(cut) + '"'; env.CUT = when; try { run('setup', args, 70); } finally { delete env.NODE_OPTIONS; delete env.CUT; } };
    const start = { permissions: { allow: ['Bash(ls)'] } };
    const fresh = () => { fs.rmSync(note, { force: true }); fs.writeFileSync(settings, JSON.stringify(start)); };
    const has = () => ((read().permissions || {}).allow || []).includes(rule);
    // Cut before: the rule never got in, so one the person writes later is the person's.
    fresh(); broken('before', yes); assert(!has() && JSON.parse(fs.readFileSync(note, 'utf8')).open);
    run('status', []); assert(!fs.existsSync(note));
    fs.writeFileSync(settings, JSON.stringify({ permissions: { allow: [rule] } })); run('setup', ['--remove']); assert(has());
    // Cut after: the rule is in and known as ours, so Remove takes it out, with or without a status in between.
    for (const between of [() => run('status', []), () => {}]) { fresh(); broken('after', yes); assert(has()); between(); run('setup', ['--remove']); assert.deepEqual(read(), start); assert(!fs.existsSync(note)); }
    // Cut while it is taken out: the next step of any kind finishes that, and only that.
    for (const next of [() => run('status', []), () => run('setup', ['--remove']), () => run('setup', [...answers, '--jobs', 'no'])]) {
      fresh(); run('setup', yes); assert(has()); broken('before', ['--remove']); assert(has()); next(); assert.deepEqual(read(), start); assert(!fs.existsSync(note));
    }
    fs.writeFileSync(settings, JSON.stringify(foreign, null, 4));
  });
  step('lines written by 0.8.2 (one per script, no parts, no jobs): status says so, and setup replaces them', () => {
    const old = { SessionStart: ['session-start.js'], UserPromptSubmit: ['prompt-route.js', 'session-digest.js'], PreToolUse: ['action-gate.js'], Stop: ['session-digest.js'], SessionEnd: ['session-digest.js'] };
    const data = JSON.parse(JSON.stringify(foreign));
    for (const [event, names] of Object.entries(old)) {
      data.hooks[event] = [...(data.hooks[event] || []), { ...(event === 'SessionStart' ? { matcher: 'startup|resume|clear|compact' } : event === 'PreToolUse' ? { matcher: 'Bash|PowerShell|Write|Edit|mcp__.*' } : {}),
        hooks: names.map(n => ({ type: 'command', command: process.execPath, args: [slash(root) + '/scripts/' + n], timeout: 8 })) }];
    }
    fs.writeFileSync(settings, JSON.stringify(data, null, 2));
    assert.match(run('status', ['--guided'], 1), /FAIL claude hooks: the lines are from another version of Continuum; run setup again/);
    assert.match(run('setup', [...answers, '--hooks', 'user']), /26 Continuum hook\(s\); 2 other hook\(s\) kept/);
    const after = entries(read());
    assert.equal(after.length, COUNT + 2);
    assert(!after.some(x => x.h.args && /(?:session-start|prompt-route)\.js$/.test(x.h.args[0]) && !x.h.args[1]), 'no line without a part is left');
  });
  step('the yes to the jobs: one rule for the notes folder, no more; a second run adds nothing, a no and Remove take it out', () => {
    const rule = 'Edit(/' + (process.platform === 'win32' ? '/' + vault[0].toLowerCase() + slash(vault).slice(2) : vault) + '/**)';
    fs.writeFileSync(settings, JSON.stringify(foreign, null, 4));
    const yes = [...answers, '--jobs', 'yes', '--hooks', 'user'];
    assert(run('setup', yes).includes('Claude may change files inside the vault without asking each time: ' + rule));
    assert.deepEqual(read().permissions, { ...foreign.permissions, allow: ['Bash(ls)', rule] });
    const before = fs.readFileSync(settings, 'utf8');
    run('setup', yes); assert.equal(fs.readFileSync(settings, 'utf8'), before);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, '.continuum', 'config.json'), 'utf8')).jobs, { memory: true, cleanup: true });
    // Another notes folder: the rule moves with it.
    const other = path.join(temp, 'Other Notes');
    run('setup', yes.map(a => (a === vault ? other : a)));
    assert.deepEqual(read().permissions.allow, ['Bash(ls)', rule.replace('My Vault', 'Other Notes')]);
    // An address with a sign the app may read as part of the rule gets none, and the person is told.
    const company = path.join(temp, 'OneDrive - Company (US)', 'Notes');
    assert.match(run('setup', yes.map(a => (a === vault ? company : a))), /^Claude will ask each time before it changes a note: the address of your notes folder has a sign, such as \( or \[, or a place that cannot be written safely as a rule\.$/m);
    assert.deepEqual(read().permissions.allow, ['Bash(ls)']);
    run('setup', [...answers, '--jobs', 'no', '--hooks', 'user']);
    assert.deepEqual(read().permissions, foreign.permissions);
    assert.equal(JSON.parse(fs.readFileSync(path.join(home, '.continuum', 'config.json'), 'utf8')).jobs.cleanup, false);
    run('setup', yes);
    assert.match(run('setup', ['--remove']), /Removed the rule that let Claude change notes without asking each time\./);
    assert.deepEqual(read(), foreign);
    // A rule the person wrote is never ours, so nothing takes it out.
    fs.writeFileSync(settings, JSON.stringify({ permissions: { allow: [rule] } }));
    run('setup', yes); run('setup', ['--remove']);
    assert.deepEqual(read(), { permissions: { allow: [rule] } });
    fs.writeFileSync(settings, JSON.stringify(foreign, null, 4));
    run('setup', [...answers, '--hooks', 'user']);
  });
  step('status: read-only PASS lines for the settings file, the hooks, their scripts and node', () => {
    const before = fs.readFileSync(settings, 'utf8');
    const out = run('status', ['--guided']);
    assert.match(out, /PASS claude settings .*settings\.json readable/);
    assert.match(out, /PASS claude hooks: 26 Continuum hook\(s\) in .*, every script exists/);
    assert.match(out, /PASS claude hooks node: .* exists/);
    assert.equal(fs.readFileSync(settings, 'utf8'), before);
    console.log(out.trim().split('\n').map(l => '    ' + l).join('\n'));
  });
  step('--remove takes out only Continuum entries, keeps the file and every other key, makes a copy', () => {
    const n = fs.readdirSync(copies).length;
    const out = run('setup', ['--remove']);
    assert.match(out, /Removed Continuum hooks from .*everything else in it kept/); assert.match(out, /vault and the config are left untouched/);
    const data = read();
    assert.deepEqual(data.hooks, foreign.hooks); assert.equal(data.model, 'sample-model'); assert.deepEqual(data.enabledPlugins, foreign.enabledPlugins);
    assert.equal(fs.readdirSync(copies).length, n + 1);
    assert.match(run('setup', ['--remove']), /No Continuum hooks in/);
    assert.match(run('status', ['--guided'], 1), /FAIL claude hooks: none in/);
    assert(!/FAIL/.test(run('status', [])), 'without --guided a settings file with no Continuum hooks is not judged');
    // A file that held only Continuum hooks keeps existing, without its empty hooks key.
    fs.writeFileSync(settings, '{}');
    run('setup', [...answers, '--hooks', 'user']); run('setup', ['--remove']);
    assert.deepEqual(read(), {});
  });
  step('a settings file that is not valid JSON, or not an object, is left alone with a plain sentence', () => {
    for (const bad of ['{"hooks": [', '[1,2]', '{"hooks": []}']) {
      fs.writeFileSync(settings, bad);
      const n = fs.existsSync(copies) ? fs.readdirSync(copies).length : 0;
      assert.match(run('setup', [...answers, '--hooks', 'user'], 1), /could not be read as settings .* so it was left alone/);
      assert.match(run('setup', ['--remove'], 1), /left alone/);
      assert.equal(fs.readFileSync(settings, 'utf8'), bad); assert.equal(fs.readdirSync(copies).length, n);
      assert.match(run('status', ['--guided'], 1), /FAIL claude settings .* cannot be read/);
    }
    run('setup', [...answers, '--hooks', 'bogus'], 1);
  });
  console.log('PASS claude-setup: ' + checks + ' groups');
} catch (error) {
  console.error('FAIL claude-setup after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
} finally {
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ }
}
