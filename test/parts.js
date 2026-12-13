'use strict';
// The hook parts of the Claude app, with the very commands setup writes into settings.json, started side by side as
// the app starts them: long notes and a long start text arrive whole; one part does the work; a part that has nothing
// to wait for ends at once; each note opens once per conversation; a helper's report opens none.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-parts-')));
const home = path.join(temp, 'home');
const vault = path.join(temp, 'My Notes Folder'); // a path with spaces
const configDir = path.join(home, '.continuum');
const env = { ...process.env, USERPROFILE: home, HOME: home, CLAUDE_CONFIG_DIR: path.join(temp, 'claude'), CODEX_HOME: path.join(temp, 'codex'), CONTINUUM_DESKTOP: path.join(temp, 'desktop') };
delete env.CONTINUUM_CONFIG; delete env.CONTINUUM_DEBUG; delete env.CONTINUUM_HOST; delete env.NODE_OPTIONS;
let checks = 0;
const step = async (name, fn) => { await fn(); checks++; console.log('PASS parts ' + checks + ': ' + name); };
const p = rel => path.join(vault, ...rel.split('/'));
const read = rel => fs.readFileSync(p(rel), 'utf8');
const write = (rel, text) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); };
const fm = (terms, pattern) => '---\ntype: reference\npattern: ' + pattern + '\nabout: Fixture\nwhen_to_use: "' + terms + '"\ntrust: ask\nstatus: active\nsuperseded_by: ""\nlast_used: ""\ntimes_used: 0\n---\n';
const bare = text => text.replace(/^(?:last_used|times_used):.*\r?\n/gm, ''); // without the two fields that count its use
const used = rel => (read(rel).match(/^times_used: "?(\d+)/m) || [])[1];
// A note of exactly n characters, with lines of different lengths.
function long(terms, tag, n) {
  let text = fm(terms, tag);
  for (let i = 0; text.length < n; i++) text += tag + ' line ' + i + ' ' + 'some ordinary words '.repeat(1 + (i * 7) % 40).trim() + '.\n' + (i % 5 ? '' : '\n');
  return text.slice(0, n - 1) + '\n';
}
let config;
const setConfig = change => { const c = JSON.parse(fs.readFileSync(config, 'utf8')); change(c); fs.writeFileSync(config, JSON.stringify(c)); };
const lines = event => JSON.parse(fs.readFileSync(path.join(temp, 'claude', 'settings.json'), 'utf8')).hooks[event].flatMap(g => g.hooks);
let message = 0;
// Starts every given hook line at the same moment; gives each one's context text and how long it took.
function fire(event, input, { pick = () => true, extra = {}, late = () => 0 } = {}) {
  const all = lines(event).filter(pick);
  const body = JSON.stringify({ session_id: 's', prompt_id: 'm' + (++message), cwd: vault, hook_event_name: event, transcript_path: path.join(temp, 'project', 's.jsonl'), ...input });
  return Promise.all(all.map(h => new Promise((resolve, reject) => setTimeout(() => {
    const at = Date.now();
    const child = spawn(h.command, h.args, { cwd: temp, env: { ...env, ...extra } });
    let out = ''; let err = '';
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
    child.on('error', reject);
    child.on('close', code => {
      try { assert.equal(code, 0, err); resolve({ args: h.args, ms: Date.now() - at, err, out, text: ((JSON.parse(out).hookSpecificOutput || {}).additionalContext) || '' }); } catch (e) { reject(e); }
    });
    child.stdin.end(body);
  }, late(h)))));
}
const part = n => h => h.args[1] === '--part=' + n;
const parts = list => list.filter(r => /^--part=/.test(r.args[1] || ''));
const texts = list => parts(list).map(r => r.text).filter(Boolean);
// Puts a note together again from its pieces, whatever part each came in.
function together(list, name) {
  const found = [];
  for (const text of texts(list)) {
    const blocks = text.split(/(?=^--- .*? ---\n)/m);
    for (let [i, block] of blocks.entries()) {
      if (i < blocks.length - 1) block = block.slice(0, -2); // the empty line that joins two blocks in one part
      const m = block.match(/^--- (.+?)(?:, piece (\d+) of (\d+))? ---\n/);
      if (m && m[1] === name) found.push({ n: Number(m[2] || 1), of: Number(m[3] || 1), body: block.slice(m[0].length) });
    }
  }
  assert(found.length && found.every(f => f.of === found.length), name + ': ' + found.length + ' pieces of ' + (found[0] || {}).of);
  return found.sort((a, b) => a.n - b.n).map(f => f.body).join('');
}
(async () => {
  const setup = spawnSync(process.execPath, [path.join(root, 'scripts', 'setup.js'), '--person', 'Sample Person', '--vault', vault, '--machine', 'sample', '--timezone', 'UTC',
    '--autonomy', 'ask', '--allow-folder', 'no', '--jobs', 'yes', '--hooks', 'user'], { env, encoding: 'utf8' });
  assert.equal(setup.status, 0, setup.stderr);
  config = path.join(configDir, 'config.json');
  const names = ['Roof', 'Garden', 'Kitchen'];
  await step('three notes of 25,000 characters in one message arrive whole, in ten parts at most, none over 9,000 characters', async () => {
    const before = {};
    names.forEach((n, i) => { before[n] = long('house plan, ' + n.toLowerCase(), n.toLowerCase(), 25000); if (i === 1) before[n] = before[n].replace(/\n/g, '\r\n').slice(0, 24998) + '\r\n'; write('Knowledge/' + n + '.md', before[n]); });
    const got = await fire('UserPromptSubmit', { session_id: 'three', prompt: "that's wrong, tell me about the house plan" });
    const t = texts(got);
    assert(t.length > 6 && t.length <= 10, t.length + ' parts');
    assert(t.every(x => x.length < 9000), t.map(x => x.length).join(' '));
    t.forEach(x => assert.match(x, new RegExp('^\\[continuum\\] Part \\d+ of ' + t.length + '\\n\\n')));
    for (const n of names) assert.equal(together(got, 'Knowledge/' + n + '.md'), before[n], n + ' is the file, character for character');
    const first = got.find(r => r.args[1] === '--part=1').text;
    assert.match(first, /Vault notes loaded for this message\./); assert.match(first, new RegExp('They come in ' + t.length + ' parts, in any order: .*Roof\\.md'));
    console.log('     ' + t.length + ' parts of ' + t.map(x => x.length).join(', ') + ' characters; slowest ' + Math.max(...got.map(r => r.ms)) + ' ms');
    // The work was done once: one use per note, one correction line.
    for (const n of names) assert.equal(used('Knowledge/' + n + '.md'), '1');
    const log = fs.readdirSync(p('Log')).filter(f => f.startsWith('decisions-')).map(f => read('Log/' + f)).join('');
    assert.equal(log.split('correction (candidate)').length, 2);
  });
  await step('a note that fits stays inside one part, and the parts with nothing to say print nothing', async () => {
    write('Knowledge/Small.md', fm('small thing', 'small') + 'SMALL BODY\n');
    const got = parts(await fire('UserPromptSubmit', { session_id: 'small', prompt: 'the small thing' }));
    assert.equal(got.length, 10);
    assert.deepEqual(got.filter(r => r.text).map(r => r.args[1]), ['--part=1']);
    assert.match(got[0].text, /^\[continuum\] Vault notes loaded[^\n]*\n\n--- Knowledge\/Small\.md ---\n[\s\S]*SMALL BODY/);
  });
  await step('a long start page, long rules and the rest of the start text arrive whole too', async () => {
    const page = read('START HERE.md');
    write('START HERE.md', page + '\n## More\n\n' + long('', 'page', 18000));
    const got = await fire('SessionStart', { session_id: 'start', source: 'startup' });
    const t = texts(got);
    assert(t.length > 2 && t.every(x => x.length <= 9000), t.map(x => x.length).join(' '));
    const all = t.join('\n');
    const body = read('START HERE.md');
    const pieces = t.flatMap(x => [...x.matchAll(/^\[continuum\] Start page, piece (\d+) of (\d+)\n\n([\s\S]*?)(?=\n\n\[continuum\] |$(?![\s\S]))/gm)]).sort((a, b) => a[1] - b[1]);
    assert.equal(pieces.length, Number(pieces[0][2])); assert.equal(pieces.map(m => m[3]).join('').replace(/\s+$/, ''), body.replace(/\s+$/, ''));
    for (const part of ['[continuum] Standing rules\n\n1. How I answer you', '\n\n9. Nothing gets lost', '[continuum] Chat approval']) assert(all.includes(part), part);
    write('START HERE.md', page);
  });
  await step('the same text twice within seconds, from an app that gives a message no number of its own: no part repeats the first one', async () => {
    const same = { session_id: 'twice', prompt: 'the house plan', prompt_id: undefined };
    const first = await fire('UserPromptSubmit', same);
    assert(texts(first).length > 6);
    // The notes are handed over, so the second message has one line and nothing for parts 2 to 10, however early they start.
    for (const ms of [0, 600]) {
      const second = await fire('UserPromptSubmit', same, { late: h => (h.args[1] === '--part=1' ? ms : 0) });
      assert.equal(texts(second).length, 1, ms + ' ms'); assert.match(texts(second)[0], /^\[continuum\] Already loaded earlier/);
    }
    // Changed notes in a cleared conversation: every piece is of the new text.
    names.forEach(n => write('Knowledge/' + n + '.md', long('house plan', 'new' + n.toLowerCase(), 24000)));
    await fire('SessionStart', { session_id: 'twice', source: 'clear' });
    const third = await fire('UserPromptSubmit', same, { late: h => (h.args[1] === '--part=1' ? 600 : 0) });
    for (const n of names) assert.equal(bare(together(third, 'Knowledge/' + n + '.md')), bare(read('Knowledge/' + n + '.md')), n);
    // A message that was broken off: its slices are there and nobody took them.
    const P = require('../scripts/lib/parts');
    process.env.USERPROFILE = home; process.env.HOME = home;
    const left = { session_id: 'broken', hook_event_name: 'UserPromptSubmit', prompt: 'the small thing' };
    fs.writeFileSync(P.slot(left), JSON.stringify({ at: Date.now(), born: Date.now() - 4000, run: 'old', slices: Array(10).fill('OLD SLICE') }));
    const after = await fire('UserPromptSubmit', { ...left, prompt_id: undefined }, { late: h => (h.args[1] === '--part=1' ? 600 : 0) });
    assert(!texts(after).some(t => t.includes('OLD SLICE'))); assert.match(texts(after).join(''), /SMALL BODY/);
  });
  await step('quotes, backslashes and line breaks take more room in print: what one command prints stays under 9,900 characters, its text under 9,000', async () => {
    const heavy = (terms, tag, n, unit) => { let t = fm(terms, tag); while (t.length < n) t += unit; return t.slice(0, n - 1) + '\n'; };
    write('Knowledge/Quotes.md', heavy('hard words', 'quotes', 12000, '"C:\\notes\\a" said "yes"\n'));
    write('Knowledge/Breaks.md', heavy('hard words', 'breaks', 12000, '-\n'));
    write('Knowledge/Signs.md', heavy('hard words', 'signs', 3000, '\u0001\u0002'));
    for (const [event, input] of [['UserPromptSubmit', { session_id: 'hard', prompt: 'the hard words' }], ['SessionStart', { session_id: 'hard', source: 'startup' }], ['UserPromptSubmit', { session_id: 'hard2', prompt: 'the house plan' }]]) {
      if (event === 'SessionStart') write('START HERE.md', read('START HERE.md') + '\n"\\" '.repeat(3000));
      const got = await fire(event, input);
      const worst = Math.max(...got.map(r => r.out.length));
      assert(got.every(r => r.out.length < 9900) && texts(got).every(t => t.length < 9000), event + ': ' + worst);
      if (input.prompt === 'the hard words') for (const n of ['Quotes', 'Breaks', 'Signs']) assert.equal(bare(together(got, 'Knowledge/' + n + '.md')), bare(read('Knowledge/' + n + '.md')), n);
      console.log('     ' + event + ': the longest output is ' + worst + ' characters, in ' + texts(got).length + ' parts');
    }
    write('START HERE.md', read('START HERE.md').split('\n"\\" ')[0]);
  });
  await step('each note opens once per conversation; clear and compact forget the list, resume does not; a changed note is named', async () => {
    const ask = async (session_id, prompt) => texts(await fire('UserPromptSubmit', { session_id, prompt })).join('\n');
    const start = (session_id, source) => fire('SessionStart', { session_id, source });
    await start('once', 'startup');
    assert.match(await ask('once', 'the small thing'), /SMALL BODY/);
    const again = await ask('once', 'and the small thing again');
    assert(!again.includes('SMALL BODY')); assert.match(again, /^\[continuum\] Already loaded earlier in this conversation: Knowledge\/Small\.md\. If you do not see the text of one of them above, open the file\.$/);
    assert.match(await ask('another', 'the small thing'), /SMALL BODY/, 'another conversation gets it');
    await start('once', 'resume'); assert(!(await ask('once', 'the small thing')).includes('SMALL BODY'), 'a resumed conversation still holds the text');
    for (const source of ['compact', 'clear']) { await start('once', source); assert.match(await ask('once', 'the small thing'), /SMALL BODY/, source); }
    write('Knowledge/Small.md', read('Knowledge/Small.md').replace('SMALL BODY', 'OTHER BODY'));
    assert.match(await ask('once', 'the small thing'), /Knowledge\/Small\.md \(changed since then, so open the file again\)/);
    // A note not handed over yet still comes along with one that was.
    write('Knowledge/Second.md', fm('small thing', 'second') + 'SECOND BODY\n');
    const both = await ask('once', 'the small thing');
    assert(both.includes('SECOND BODY') && !both.includes('OTHER BODY') && both.includes('Already loaded earlier in this conversation: Knowledge/Small.md'));
  });
  await step('a helper\'s hand-back, a background notice and a message from another agent open nothing and are not the person\'s message', async () => {
    const transcript = path.join(temp, 'project', 'report.jsonl');
    const digests = () => fs.readdirSync(p('Log/sessions')).map(f => read('Log/sessions/' + f)).find(t => t.includes('"report"')) || '';
    const reports = ['[Subagent hand-back] the small thing is done, that\'s wrong', '<task\u002dnotification>\nthe small thing', '<agent-message from="helper">the small thing</agent-message>',
      'Another Claude session sent a message:\nthe small thing'];
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    fs.writeFileSync(transcript, ['My own first words', ...reports].map(text => JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { content: text } })).join('\n'));
    const before = used('Knowledge/Small.md');
    const log = () => fs.readdirSync(p('Log')).filter(f => f.startsWith('decisions-')).map(f => read('Log/' + f)).join('').split('correction (candidate)').length;
    const n = log();
    for (const prompt of reports) assert.deepEqual(texts(await fire('UserPromptSubmit', { session_id: 'report', prompt, transcript_path: transcript })), [], prompt);
    assert.equal(used('Knowledge/Small.md'), before); assert.equal(log(), n);
    assert.match(digests(), /My own first words/); assert(!/small thing|hand-back/.test(digests()), digests());
    // The person may quote such a line further down in a message of their own.
    assert.match(texts(await fire('UserPromptSubmit', { session_id: 'report2', prompt: 'the small thing, and this: [Subagent hand-back]' })).join(''), /BODY/);
  });
  await step('a part that started before part 1, and a notes folder that answers slowly: every part still arrives', async () => {
    names.forEach(n => write('Knowledge/' + n + '.md', long('house plan', n.toLowerCase(), 24000)));
    const list = await fire('UserPromptSubmit', { session_id: 'late', prompt: 'the house plan' }, { late: h => (h.args[1] === '--part=1' ? 900 : 0) });
    assert.equal(together(list, 'Knowledge/Roof.md').slice(-300), read('Knowledge/Roof.md').slice(-300));
    // Every reading of a file in the notes folder takes 250 ms longer here, as on a slow network drive.
    const slow = path.join(temp, 'slow.js');
    fs.writeFileSync(slow, 'const fs = require("fs"); const v = ' + JSON.stringify(vault) + '; for (const n of ["readFileSync", "statSync"]) { const real = fs[n]; fs[n] = function (f, ...a) { ' +
      'if (String(f).startsWith(v)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 125); return real.call(fs, f, ...a); }; }\n');
    const got = await fire('UserPromptSubmit', { session_id: 'slow', prompt: 'the house plan' }, { extra: { NODE_OPTIONS: '--require "' + slow.split(path.sep).join('/') + '"' } });
    const one = got.find(r => r.args[1] === '--part=1').ms;
    assert(one > 2500, 'the fixture is slow: ' + one + ' ms');
    for (const n of names) assert.match(together(got, 'Knowledge/' + n + '.md'), new RegExp(n.toLowerCase() + ' line 0 '));
    console.log('     slow folder: part 1 took ' + one + ' ms, the last part ' + Math.max(...parts(got).map(r => r.ms)) + ' ms');
  });
  await step('when part 1 fails, stops or never comes, the others end quickly and print nothing', async () => {
    const others = h => /^--part=(?:[2-9]|10)$/.test(h.args[1] || '');
    const quick = (got, limit, why) => { assert.deepEqual(texts(got), [], why); const ms = Math.max(...got.map(r => r.ms)); assert(ms < limit, why + ': ' + ms + ' ms'); return ms; };
    // It fails while it works: the rules note cannot be read (a folder stands in its place).
    const rules = p('Knowledge/Working Agreements.md');
    fs.renameSync(rules, rules + '.aside'); fs.mkdirSync(rules);
    const failed = quick(parts(await fire('SessionStart', { session_id: 'f1', source: 'startup' })), 6000, 'part 1 failed');
    fs.rmdirSync(rules); fs.renameSync(rules + '.aside', rules);
    // It was stopped half way: its note names a program that is gone.
    const dead = spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim();
    const P = require('../scripts/lib/parts');
    process.env.USERPROFILE = home; process.env.HOME = home;
    const input = { session_id: 'f2', prompt_id: 'dead', hook_event_name: 'UserPromptSubmit' };
    fs.writeFileSync(P.slot(input) + '.run', JSON.stringify({ at: Date.now(), pid: Number(dead) }));
    quick(await fire('UserPromptSubmit', { ...input, prompt: 'the house plan' }, { pick: others }), 2500, 'part 1 was stopped');
    const never = quick(await fire('UserPromptSubmit', { session_id: 'f3', prompt: 'the house plan' }, { pick: others }), 6000, 'part 1 never started');
    const saved = fs.readFileSync(config, 'utf8');
    for (const [why, body] of [['settings that cannot be read', '{broken'], ['no settings', null]]) {
      if (body === null) fs.unlinkSync(config); else fs.writeFileSync(config, body);
      const got = await fire('UserPromptSubmit', { session_id: 'f4', prompt: 'the house plan' });
      quick(got, 2500, why);
      if (body === null) assert.equal(got.filter(r => /continuum-setup/.test(r.err) && /^--part/.test(r.args[1] || '')).length, 1, 'setup is named once');
    }
    fs.writeFileSync(config, saved);
    assert(!/rename/.test(fs.readFileSync(path.join(configDir, 'hooks.log'), 'utf8')), 'no slice file was refused its name');
    console.log('     part 1 failed: ' + failed + ' ms; never started: ' + never + ' ms');
  });
  await step('notes over 25,000 characters arrive whole on Claude, the smallest first, as long as ten parts hold them', async () => {
    names.forEach((n, i) => write('Knowledge/' + n + '.md', long('house plan', n.toLowerCase(), 27000 + i * 300)));
    const got = await fire('UserPromptSubmit', { session_id: 'long', prompt: 'the house plan' });
    for (const n of names) assert.equal(bare(together(got, 'Knowledge/' + n + '.md')), bare(read('Knowledge/' + n + '.md')), n);
    assert(!texts(got).some(t => /only the first \d+ were loaded|did not fit/.test(t))); assert(got.every(r => r.out.length < 9900));
    // The start page too.
    const page = read('START HERE.md'); write('START HERE.md', page + '\n' + long('', 'page', 30000));
    const start = texts(await fire('SessionStart', { session_id: 'long', source: 'startup' }));
    assert(start.join('').includes(read('START HERE.md').trimEnd().slice(-200)) && !start.some(t => t.includes('[continuum] This note is')));
    assert(start.some(t => /\[continuum\] Notes that have grown long: .*a note counts as long from 25000 characters on\./.test(t)));
    write('START HERE.md', page);
    // One note too long for all ten parts: named with the way to read it, once, and the others arrive beside it.
    write('Knowledge/Roof.md', long('house plan', 'roof', 100000));
    const ask = async () => texts(await fire('UserPromptSubmit', { session_id: 'huge', prompt: 'the house plan' }));
    const t = await ask();
    assert(t[0].includes('[continuum] This note also matches and did not fit. Open it with the Read tool and read all of it before you answer: Knowledge/Roof.md')); assert(t.join('').includes('kitchen line 0 '));
    assert(!(await ask()).join('').includes('did not fit'), 'named once');
  });
  await step('notes that do not fit in ten parts are named, not cut, and count as not loaded', async () => {
    names.forEach(n => write('Knowledge/' + n + '.md', long('house plan', n.toLowerCase(), 40000)));
    const got = await fire('UserPromptSubmit', { session_id: 'much', prompt: 'the house plan' });
    const first = got.find(r => r.args[1] === '--part=1').text;
    const m = first.match(/This note also matches and did not fit\. Open it with the Read tool and read all of it before you answer: (Knowledge\/\w+\.md)\n/);
    assert(m, first.slice(0, 900));
    const left = m[1];
    assert(!texts(got).some(t => t.includes('--- ' + left)));
    for (const n of names.map(x => 'Knowledge/' + x + '.md')) if (n !== left) assert.equal(bare(together(got, n)), bare(read(n)));
    assert.equal(used(left), '0');
    assert.match(texts(await fire('UserPromptSubmit', { session_id: 'much', prompt: 'the house plan' })).join(''), new RegExp('--- ' + left.replace('.', '\\.')), 'it comes with the next message');
  });
  await step('slice files are taken away after an hour; without --part one output holds everything, as on the other hosts', async () => {
    const dir = path.join(configDir, 'parts');
    const old = path.join(dir, 'old.json');
    fs.writeFileSync(old, '{}'); fs.utimesSync(old, new Date(Date.now() - 3700000), new Date(Date.now() - 3700000));
    await fire('UserPromptSubmit', { session_id: 'prune', prompt: 'ok' }, { pick: part(1) });
    assert(!fs.existsSync(old) && fs.readdirSync(dir).length > 0 && !fs.readdirSync(dir).some(f => f.endsWith('.tmp')));
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'prompt-route.js')], { env, encoding: 'utf8', input: JSON.stringify({ session_id: 'plain', prompt: 'the house plan' }) });
    const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
    assert(text.length > 70000 && !/Part \d+ of/.test(text));
    const P = require('../scripts/lib/parts');
    for (const s of ['a\u{1F600}'.repeat(50), 'x'.repeat(99), 'one two '.repeat(30), 'a\nb\n'.repeat(40)]) {
      const c = P.cut(s, 20);
      assert.equal(c.join(''), s); assert.equal(P.cut(s, 20, 25).join(''), s); assert(P.cut(s, 20, 25).every(x => JSON.stringify(x).length <= 27)); assert(c.every(x => x.length <= 20 && !/^[\uDC00-\uDFFF]/.test(x)));
    }
  });
  console.log('PASS parts: ' + checks + ' groups');
})().catch(error => {
  console.error('FAIL parts after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
}).finally(() => { try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ } });
