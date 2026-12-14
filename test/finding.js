'use strict';
// Finding notes: starter rule 7, the start text block for folders whose rules do not say it, the two
// router lines, and the Codex start-text budget. Every script runs as a real child process against throwaway
// folders made by setup.
const assert = require('assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'continuum-finding-'));
let checks = 0;
const step = (name, fn) => { fn(); checks++; console.log('PASS finding ' + checks + ': ' + name); };
const ctx = out => (out.hookSpecificOutput || {}).additionalContext || '';
const fm = (terms, pattern) => '---\ntype: reference\npattern: ' + pattern + '\nabout: Fixture\nwhen_to_use: "' + terms + '"\ntrust: ask\nstatus: active\nsuperseded_by: ""\nlast_used: ""\ntimes_used: 0\n---\n';
// One throwaway home, config and notes folder per name, made by that host's own setup.
function make(host, name = host) {
  const base = path.join(temp, name);
  const home = path.join(base, 'home');
  const vault = path.join(base, 'vault');
  const config = path.join(base, 'config', 'config.json');
  const env = { ...process.env, USERPROFILE: home, HOME: home, CONTINUUM_CONFIG: config, CLAUDE_CONFIG_DIR: path.join(base, 'claude'),
    CODEX_HOME: path.join(base, 'codex-home'), CONTINUUM_DESKTOP: path.join(base, 'desktop') };
  delete env.CONTINUUM_DEBUG; delete env.CONTINUUM_HOST;
  const flag = host === 'claude' ? [] : ['--host', host];
  function run(script, args = [], input, expected = 0) {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', script + '.js'), ...args], { cwd: root, env, encoding: 'utf8', timeout: 20000,
      input: input === undefined ? '' : JSON.stringify(input), maxBuffer: 4 * 1024 * 1024 });
    assert.ifError(r.error);
    if (expected !== null) assert.equal(r.status, expected, script + ' ' + args.join(' ') + ': ' + r.stderr + r.stdout);
    return r;
  }
  let session = 0;
  const hook = (script, extra = {}) => JSON.parse(run(script, flag, { session_id: name + '-' + (++session), transcript_path: path.join(base, 'rollout.jsonl'), cwd: vault,
    hook_event_name: script === 'session-start' ? 'SessionStart' : 'UserPromptSubmit', ...extra }).stdout);
  const p = rel => path.join(vault, ...rel.split('/'));
  const h = { host, vault, flag, run, hook, p, read: rel => fs.readFileSync(p(rel), 'utf8'),
    write: (rel, text) => { fs.mkdirSync(path.dirname(p(rel)), { recursive: true }); fs.writeFileSync(p(rel), text); },
    start: () => ctx(hook('session-start', { source: 'startup' })),
    ask: prompt => ctx(hook('prompt-route', { prompt })),
    limit: n => { const c = JSON.parse(fs.readFileSync(config, 'utf8')); const was = c.inject.maxNoteChars; c.inject.maxNoteChars = n; fs.writeFileSync(config, JSON.stringify(c)); return was; } };
  run('setup', [...flag, ...(host === 'hermes' ? ['--hermes-home', path.join(base, 'hermes-home')] : []),
    '--person', 'Sample Person', '--vault', vault, '--machine', 'sample', '--timezone', 'UTC', '--autonomy', 'ask', '--allow-folder', 'no', '--jobs', 'yes']);
  return h;
}
// A notes folder as an earlier version or another system made it: its own start page and rules, without the sentences of starter rule 7.
function older(h, pageExtra = '') {
  h.write('START HERE.md', fm('', 'start') + '# My own start page\n\nNothing about finding here.\n' + pageExtra);
  h.write('Knowledge/Working Agreements.md', fm('my rules', 'working-agreements') + '# Rules\n\n## Standing rules\n\n1. Be brief.\n2. Ask before sending mail.\n');
}
const BLOCK = '[continuum] Finding notes\n\nA note reaches you by its lookup words (when_to_use words in the message: it is loaded for you), by a link from another ' +
  'note (open it yourself) or by search (no lookup word, nothing loaded: search every note yourself, the folder Continuum Archive included). When the person asks about or refers to something the notes ' +
  'may hold, read each note in full and follow its links to the end (a note already read is an end) before you answer or state a fact. Then give the correct answer, or "I could not find a ' +
  'definite answer" with where you looked.';
const LOADED = '[continuum] Vault notes loaded for this message. Read each one in full, then follow its links and the other places it names ' +
  '(another note, a file, a live system, reading only) to the end of the path before you answer. One note read is not the notes checked.';
const NONE = '[continuum] No note matched this message, so none was loaded. If it asks about or refers to something the notes may hold, ' +
  'search every note yourself, the folder Continuum Archive included, and read what you find in full before you answer.';
try {
  const claude = make('claude'); const codex = make('codex'); const hermes = make('hermes');
  step('nine starter rules, one line each; rule 7 holds the finding sentences; every host loads them at the start, once', () => {
    const wa = claude.read('Knowledge/Working Agreements.md');
    const page = claude.read('START HERE.md');
    const section = wa.match(/^## Standing rules\s*\r?\n([\s\S]*?)(?=^##\s)/m)[1].split(/\r?\n/).filter(Boolean);
    assert.deepEqual(section.map(l => (l.match(/^(\d+)\.\s/) || [])[1]), Array.from({ length: 9 }, (_, i) => String(i + 1)));
    assert.match(wa, /^7\. I check before I say it: .*One note read is not the notes checked: when no note was loaded, I search every note, the folder Continuum Archive included, .*"I could not find a definite answer" and where I looked\..*\r?$/m);
    assert.match(wa, /^1\. .*starts with "Question:", and comes after my suggestion when there is a choice\./m);
    assert.match(wa, /^2\. How we start: something small and clear I just do, exactly what you asked, in your words\. I look nothing up and add nothing that you did not ask for\. .*but when it can't be undone or could do harm, I always ask first\. .*From that alone I write no note and change nothing, and I don't bring up saving\. .*"does that make sense\?", I use that moment/m);
    assert.match(wa, /^5\. .*I don't bring up work unless it can't wait; if you bring it up, we work on it\. Work that is due goes on its project's list with its date; .*I keep what I say about it short;/m);
    assert(!/even a small draft|I name each part/.test(wa));
    assert.match(wa, /^6\. .*how many things are left, like "2 things left to do", with the real number, and the list\./m);
    assert.match(wa, /^8\. .*when the weekly update is on, I fix old facts and merge repeats every week, without asking you each time\./m);
    assert.match(wa, /^9\. .*For notes Continuum does that by itself, with a dated copy before every change with the file tools, so I make none\. A delete is not copied, so I ask first\./m);
    for (const gone of [/4 things/, /bottom line/i, /say back the principle/i, /proposal/i, /\bsplit\b/i]) { assert.doesNotMatch(wa, gone); assert.doesNotMatch(page, gone); }
    assert(!/^## Standing rules/m.test(page) && page.includes('[[Working Agreements]]'), 'the start page points to the rules and does not repeat them');
    assert.match(page, /A message with none of the phrases loads nothing; the assistant then searches the notes itself\./);
    for (const h of [claude, codex, hermes]) {
      const text = h.start();
      assert.match(text, /\[continuum\] Standing rules\n\n1\. How I answer you \("I" is the assistant, "you" is Sample Person\)[\s\S]*\n\n7\. I check before I say it[\s\S]*\n\n9\. Nothing gets lost/, h.host);
      assert(text.includes('\n\n(Asked for the standing rules: say that there are nine and that they are in Knowledge/Working Agreements.md, and name each in a few words, in as many lines as that takes.)'), h.host);
      assert.equal(text.split('How I answer you').length, 2, h.host + ': the rules are in the start text once');
    }
  });
  step('the start text names the notes folder on Claude, Hermes and Antigravity, and who keeps the copies', () => {
    const kept = 'Continuum itself keeps a dated copy of a note before every change with the file tools; make none yourself.';
    assert(claude.start().includes('\n\n[continuum] Notes folder\n\nYour notes are in ' + claude.vault + ' and nowhere else, so look for a note only there. ' + kept + '\n\n[continuum] Standing rules'));
    for (const h of [hermes, make('antigravity')]) { const text = h.start(); assert(text.includes('Your Continuum notes are in this folder:\n' + h.vault) && text.includes(kept), h.host); }
    assert(codex.start().includes('Continuum makes the copy in .backups, before every change, and writes the log.'));
  });
  step('a folder whose rules carry the two sentences gets no second copy; take either out and the block opens the start text', () => {
    for (const h of [claude, codex, hermes]) {
      assert(!h.start().includes('[continuum] Finding notes'), h.host + ': the starter rules already say it');
      assert(h.start().startsWith('[continuum] Start page'), h.host);
    }
    const wa = claude.read('Knowledge/Working Agreements.md');
    for (const gone of [/One note read is not the notes checked/, /I could not find a definite answer/]) {
      claude.write('Knowledge/Working Agreements.md', wa.replace(gone, ''));
      assert(claude.start().startsWith(BLOCK + '\n\n[continuum] Start page'), 'a sentence removed by the person (' + gone + '): the block is back');
    }
    claude.write('Knowledge/Working Agreements.md', wa);
  });
  step('a folder made before 0.6.1 gets the block first, once, on Claude Code, Codex and Hermes', () => {
    for (const h of [make('claude', 'older-claude'), make('codex', 'older-codex'), make('hermes', 'older-hermes')]) {
      older(h);
      const text = h.start();
      assert(text.startsWith(BLOCK + '\n\n[continuum] Start page\n\n'), h.host + ': ' + text.slice(0, 160));
      assert(text.includes('# My own start page') && text.includes('[continuum] Standing rules\n\n1. Be brief.\n\n2. Ask before sending mail.\n\n(Asked for the standing rules: say that there are two and that'));
      assert.equal(text.split('[continuum] Finding notes').length, 2, 'once');
      assert(!/\n7\. I check before I say it/.test(text), 'no starter rule is written into a folder that has its own');
      assert(BLOCK.length < 650, 'the block stays short: ' + BLOCK.length);
    }
  });
  step('rules kept in another layout (the whole note loads): the block shows unless that note says it', () => {
    const h = make('hermes', 'layout');
    older(h);
    h.write('Knowledge/Working Agreements.md', fm('my rules', 'working-agreements') + '# Rules\n\n## 1. Be brief\n\nKeep it short.\n');
    assert(h.start().startsWith(BLOCK), 'no such rule in the whole note');
    h.write('Knowledge/Working Agreements.md', fm('my rules', 'working-agreements') + '# Rules\n\n## 1. Check first\n\nSay "I could not find a definite answer" and where you looked.\n');
    assert(h.start().startsWith(BLOCK), 'one of the two sentences is not enough');
    h.write('Knowledge/Working Agreements.md', fm('my rules', 'working-agreements') + '# Rules\n\n## 1. Check first\n\nOne note read is not the notes checked. Say "I could not find a definite answer" and where you looked.\n');
    assert(!h.start().includes('[continuum] Finding notes'));
  });
  step('a line about long notes still comes first, then the block, then the start page', () => {
    const h = make('claude', 'large');
    older(h, '\n## Extra\n\n' + 'more words on a line\n'.repeat(200));
    h.limit(600);
    const text = h.start();
    assert(text.startsWith('[continuum] Notes that have grown long: ') && text.split('\n')[0].includes('START HERE.md ('), text.slice(0, 300));
    assert(text.indexOf(BLOCK) > 0 && text.indexOf(BLOCK) < text.indexOf('[continuum] Start page'));
  });
  step('routed notes come under the line that says to read each in full and follow its links, on every host', () => {
    for (const h of [claude, codex, hermes]) {
      h.write('Knowledge/Garden.md', fm('tomato bed, garden plan', 'garden') + '# Garden\n\nThe main note.\n\n## Subject notes\n\n- [[Garden Soil]]\n');
      h.write('Knowledge/Garden Soil.md', fm('soil mix', 'garden-soil') + '# Garden Soil\n\nCompost was added in May.\n');
      const text = h.ask('what did we decide for the tomato bed');
      assert(text.startsWith(LOADED + '\n\n--- Knowledge/Garden.md ---\n'), h.host + ': ' + text.slice(0, 200));
      assert(text.includes('- [[Garden Soil]]') && !text.includes('Compost was added'), 'a main note loads with its list; the subject note is reached by the link');
      assert.equal(text.split('[continuum] Vault notes loaded').length, 2, 'the line is said once, above all notes');
      assert(!text.includes('[continuum] No note was loaded'));
    }
  });
  step('a message that routes no note gets the search line, on every host; a one or two word message gets nothing', () => {
    for (const h of [claude, codex, hermes]) {
      // Hermes does not work from inside the notes folder, so its lines also say where the notes are.
      const none = h.host === 'hermes' ? NONE + '\n\n[continuum] Notes folder:\n' + h.vault : NONE;
      assert.equal(h.ask('that was an issue we both looked at last week'), none, h.host);
      assert.equal(h.ask('check the greenhouse'), none, h.host + ': three words');
      for (const short of ['ok', 'go ahead', 'thank you', 'Yes!', '  ']) assert.equal(h.ask(short), '', h.host + ': ' + JSON.stringify(short));
    }
    // A parked note does not count as loaded, so the search line is still said.
    claude.write('Knowledge/Old Plan.md', fm('harbor plan', 'old-plan').replace('status: active', 'status: parked') + '# Old Plan\n');
    assert.equal(claude.ask('what about the harbor plan'), NONE);
  });
  step('a routed note over the load limit keeps both the line above it and its own notice', () => {
    const was = claude.limit(400);
    claude.write('Knowledge/Long One.md', fm('long subject', 'long-one') + '# Long One\n\n' + 'a line of plain words here\n'.repeat(40));
    const text = claude.ask('tell me about the long subject');
    assert(text.startsWith(LOADED)); assert.match(text, /\[continuum\] This note is \d+ characters and only the first \d+ were loaded\. The rest is in the file Knowledge\/Long One\.md\./);
    claude.limit(was); fs.rmSync(claude.p('Knowledge/Long One.md'));
  });
  const codexLimit = JSON.parse(fs.readFileSync(path.join(root, 'hooks', 'codex-hooks.json'), 'utf8')).hooks.SessionStart[0].hooks[0].additionalContextLimit;
  step('codex: a fresh notes folder with five past sessions fits the start text Codex loads, with room for the person\'s own rules', () => {
    const fresh = make('codex', 'codex-fresh');
    const bare = fresh.start();
    for (let i = 1; i <= 5; i++) {
      fresh.write('Log/sessions/2026-01-0' + i + ' sample codex s' + i + '.md', '---\ntype: "session"\npattern: "session-digest"\nabout: "' + ('A first message of ordinary length, about seventy characters long, number ' + i).slice(0, 70) +
        '"\nmachine: "sample-computer"\nhost: "codex"\nsession: "s' + i + '"\nstarted: "2026-01-0' + i + ' 09:00"\nupdated: "2026-01-0' + i + ' 09:30"\nstatus: "closed"\n---\n# Session digest\n');
    }
    const text = fresh.start();
    assert(text.includes('[continuum] Recent sessions (metadata only)') && text.length > bare.length + 600, 'five session lines are in the start text');
    assert(!text.includes('Codex loads only the first'), 'no cut line on a fresh folder');
    // Counted as if the plugin sat in a long folder (150 characters), so a short path on this computer hides nothing.
    const counted = text.length + (text.split(root).length - 1) * Math.max(0, 150 - root.length);
    assert(counted <= codexLimit - 600, 'fresh Codex start text with five sessions is ' + counted + ' of ' + codexLimit + '; at least 600 must stay free');
    assert(text.indexOf('[continuum] Chat approval') > 0 && text.endsWith('loaded in this chat.'), 'the last block is whole');
    const status = fresh.run('status', ['--host', 'codex'], undefined, null).stdout;
    assert.match(status, /note sizes \(limit 25000 characters\): none over the limit or close to it/);
    assert(!/codex start text:/.test(status), 'status does not report a start text over the limit');
    console.log('     codex fresh start text: ' + bare.length + ' of ' + codexLimit + ' characters; with five sessions: ' + text.length + ', and ' + counted + ' in a long folder');
  });
  step('codex: when an older folder\'s start text is over the limit, the block is whole inside the part Codex keeps', () => {
    const h = make('codex', 'codex-over');
    older(h, '\n## A long section\n\n' + 'a line of ordinary words in a long start page\n'.repeat(260));
    const text = h.start();
    assert(text.length > codexLimit, 'the fixture is over the limit: ' + text.length);
    assert.match(text, /^\[continuum\] This start text is \d+ characters and Codex loads only the first \d+, so the end is missing\./);
    assert(text.slice(0, codexLimit).includes(BLOCK + '\n\n[continuum] Start page'), 'the whole block comes before the cut');
    assert(text.indexOf(BLOCK) < 1200, 'only the short warning line is ahead of it');
  });
  step('a new folder whose start text outgrows what the host keeps gets the block back, ahead of the start page', () => {
    for (const [host, name] of [['codex', 'grown-codex'], ['claude', 'grown-claude'], ['hermes', 'grown-hermes']]) {
      const h = make(host, name);
      assert(!h.start().includes('[continuum] Finding notes'), host + ': fits, so the rules carry it');
      h.write('START HERE.md', h.read('START HERE.md') + '\n## My own section\n\n' + 'a line of ordinary words the person added\n'.repeat(160));
      const text = h.start();
      assert(text.length > 10000 && /\n7\. I check before I say it/.test(text), host + ': over 10,000 characters, the rules still loaded further down');
      assert(text.slice(0, 10000).includes(BLOCK + '\n\n[continuum] Start page'), host + ': the block is whole inside the first 10,000 characters');
      assert.equal(text.split('[continuum] Finding notes').length, 2);
      if (host === 'codex') assert.match(text, /^\[continuum\] This start text is \d+ characters and Codex loads only the first 10000/);
      else assert(text.startsWith(BLOCK));
    }
  });
  step('the Codex rules file written by setup carries the finding lines for both cases', () => {
    const agents = codex.read('AGENTS.md');
    assert.match(agents, /read each loaded note in full, then follow its links and the other places it names \(reading only\) to the end of the path before answering/);
    assert.match(agents, /^- Finding: check every place that holds the answer before stating a fact\./m);
    assert.match(agents, /^B\. Route: .*in full\. Follow their links.*\(reading only\).*search every note, the folder `Continuum Archive` included\. Then give the correct answer, or "I could not find a definite answer" with where you looked\.\r?$/m);
  });
  console.log('PASS finding: ' + checks + ' groups');
} catch (error) {
  console.error('FAIL finding after ' + checks + ' groups: ' + error.stack);
  process.exitCode = 1;
} finally {
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch (_) { /* best effort */ }
}
