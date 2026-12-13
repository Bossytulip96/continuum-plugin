'use strict';
// The four jobs that run by themselves, without a scheduler and without a program left running: a computer is off at
// night, so each runs when it is due and a session is there. nightly (once a day: the index and the note sizes) and
// cleanup (once a week: old files to Continuum Archive) are plain code. memory (once a week) is the assistant's: the
// start text asks for it. check looks whether the others ran and says one line when they did not. The two weekly
// ones change the notes, so they run only after the person said yes: in setup, or in a session (startText asks).
// jobs.json in the settings folder holds the last good run of each.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./config');
const V = require('./vault');
const F = require('./filing');
const A = require('./archive');
const W = require('./worklist');
const lock = require('./lock');

const HOUR = 3600000;
const NAMES = { nightly: 'the daily check of the notes', memory: 'the weekly memory update',
  cleanup: 'the weekly move of old files', check: 'the check that these ran' };
const file = c => C.configFile(c, 'jobs.json');
const command = args => F.script('jobs.js', args);

function read(c) {
  let s = null;
  try { s = JSON.parse(fs.readFileSync(file(c), 'utf8')); } catch (_) { /* none yet, or damaged: start again */ }
  if (!s || typeof s !== 'object' || Array.isArray(s)) s = {};
  if (!s.jobs || typeof s.jobs !== 'object') s.jobs = {};
  for (const name of Object.keys(NAMES)) if (!s.jobs[name] || typeof s.jobs[name] !== 'object') s.jobs[name] = {};
  if (!Array.isArray(s.days)) s.days = [];
  if (!s.first) s.first = C.date(c);
  return s;
}
// Read, change, write, one program at a time. The small lock is held for a moment only. Without it nothing is read,
// changed or written and the answer is null: what was to be done is simply due again.
function update(c, change) {
  let release = null;
  for (let i = 0; i < 80 && !release; i++) {
    release = lock.take(file(c) + '.lock', 10 * 60000);
    if (!release) C.pause(25);
  }
  if (!release) return null;
  try {
    const s = read(c);
    const before = JSON.stringify(s);
    const out = change(s);
    if (JSON.stringify(s) !== before || !fs.existsSync(file(c))) C.writeWhole(file(c), JSON.stringify(s, null, 1) + '\n');
    return out;
  } finally { release(); }
}
const day = (c, ms) => (Number.isFinite(ms) ? C.date(c, ms) : '');
// The day a job counts from: its last good run or the day it was turned on, whichever is later; without either, the
// first day Continuum was used with these jobs.
const from = (c, s, name) => [day(c, s.jobs[name].good), day(c, s.jobs[name].since)].sort().pop() || s.first;
// Turned on today.
const since = (c, names) => update(c, s => { for (const n of names) s.jobs[n].since = Date.now(); return true; });
function due(c, s, name, today = C.date(c)) {
  if (!C.jobs(c)[name]) return false;
  const good = day(c, s.jobs[name].good);
  if (name === 'nightly') return good !== today;
  if (name === 'cleanup') return !good || A.days(good, today) >= 7;
  if (name !== 'memory' || s.handed === today) return false;
  // Notes that were there before the person said yes get their first turn the day after; new ones in a week.
  if (!good && s.jobs.memory.since) return day(c, s.jobs.memory.since) < today;
  return A.days(good || s.first, today) >= 7;
}
// Too long without a good run. Counted in days of use, so a computer that was off for a month does not warn on the
// first morning back, when the job has simply not had its turn yet.
function late(c, s, name, today) {
  const job = s.jobs[name];
  if (job.failed) return true;
  const last = from(c, s, name);
  if (name === 'nightly') return s.days.filter(d => d >= last && d < today && d !== day(c, job.good)).length >= 3;
  const start = new Date(Date.parse(last + 'T00:00:00Z') + 7 * 86400000).toISOString().slice(0, 10);
  return A.days(last, today) > 10 && s.days.filter(d => d >= start && d < today).length >= 2;
}

const RUN = {
  nightly(c) {
    const notes = V.buildIndex(c);
    const rows = F.sizes(c, notes);
    prune(c);
    return { done: true, note: notes.length + ' notes in the list; ' + rows.filter(r => r.state === 'over').length + ' over the size limit, ' +
      rows.filter(r => r.state === 'close').length + ' close to it' };
  },
  cleanup: (c, until) => A.cleanup(c, until)
};
// Continuum's own files in the settings folder: the list of notes opened per conversation, for conversations not used
// in three months, and what a crash left of a half written file a day ago.
function prune(c) {
  const old = (dir, days, rx) => {
    let names = [];
    try { names = fs.readdirSync(dir).filter(name => rx.test(name)); } catch (_) { return; }
    for (const name of names) {
      try { if (Date.now() - fs.statSync(path.join(dir, name)).mtimeMs > days * 24 * HOUR) fs.unlinkSync(path.join(dir, name)); } catch (_) { /* in use */ }
    }
  };
  old(C.configFile(c, 'sessions'), 90, /\.json$/);
  for (const dir of [c.configDir, C.configFile(c, 'sessions')]) old(dir, 1, /\.json\.[0-9a-f-]+\.tmp$/);
}
// One run at a time, whatever session started it.
const takeLock = c => lock.take(C.configFile(c, 'jobs-run.lock'), 30 * 60000);
// Runs the plain jobs that are due. event SessionStart looks every time, any other event at most once an hour.
// until: a moment after which no new step starts (hosts where this runs inside a hook); the rest follows next time.
// force: these jobs now, due or not. Returns one line per job that ran.
function run(c, { event = 'SessionStart', until = Infinity, force = [] } = {}) {
  const plain = Object.keys(RUN);
  const wanted = s => plain.filter(name => force.length ? force.includes(name) : due(c, s, name));
  const look = update(c, s => {
    if (!force.length && event !== 'SessionStart' && !s.partial && Date.now() - (s.checked || 0) < HOUR) return false;
    s.checked = Date.now();
    if (!wanted(s).length) { s.partial = false; return false; } // turned off meanwhile, or done by another session
    return true;
  });
  if (!look) return [];
  const release = takeLock(c);
  if (!release) return [];
  const lines = [];
  try {
    for (const name of plain) {
      if (!wanted(read(c)).includes(name)) continue; // another session may have run it just now
      let out;
      try { out = RUN[name](c, until); } catch (e) { C.logError(e); out = { failed: String(e.message || e).slice(0, 200) }; }
      update(c, s => {
        const job = s.jobs[name];
        if (out.done) Object.assign(job, { good: Date.now(), note: out.note, failed: null });
        else if (out.failed) job.failed = out.failed;
        s.partial = !out.done && !out.failed;
      });
      lines.push(NAMES[name] + ': ' + (out.failed ? 'failed, ' + out.failed : out.note + (out.done ? '' : ' so far; the rest follows')));
    }
  } finally { release(); }
  return lines;
}
// Hosts other than Claude: after the reply, where the digest is written. Those hooks may take eight seconds.
function afterReply(c) {
  try { run(c, { event: 'Stop', until: Date.now() + 4000 }); } catch (e) { C.logError(e); }
}

// What a session start says about the jobs. first: lines for the person, through the assistant; block: the weekly
// memory update, handed to one session a day until it is recorded as done.
function startText(c, input, entries) {
  const on = C.jobs(c);
  const today = C.date(c);
  const got = update(c, s => {
    if (!s.days.includes(today)) s.days = [...s.days, today].slice(-60);
    const out = { memory: due(c, s, 'memory', today), last: day(c, s.jobs.memory.good), ask: false, late: [] };
    if (out.memory) {
      s.handed = today;
      out.work = W.build(c, entries, s.seen);
      // --done names this id, so a session that was handed an older list cannot mark what it never saw.
      out.work.id = 'list-' + crypto.randomBytes(4).toString('hex');
      s.listed = { id: out.work.id, ids: out.work.ids };
    }
    // Never asked (a config from before 0.9.0): once, again after a week without an answer, three times at most.
    const asked = Array.isArray(s.asked) ? s.asked : [];
    if (C.unasked(c) && asked.length < 3 && (!asked.length || A.days(asked[asked.length - 1], today) >= 7)) { s.asked = [...asked, today]; out.ask = true; }
    if (on.check) {
      if (day(c, s.jobs.check.good) !== today) s.jobs.check.good = Date.now();
      if (s.told !== today) {
        out.late = ['nightly', 'memory', 'cleanup'].filter(name => on[name] && late(c, s, name, today))
          .map(name => ({ name, good: day(c, s.jobs[name].good), failed: s.jobs[name].failed }));
        if (out.late.length) s.told = today;
      }
    }
    return out;
  });
  const first = [];
  if (!got) return { first, block: null }; // another session holds the state; it says what there is to say
  if (got.late.length) {
    first.push('[continuum] Tell the person this in one line: ' + got.late.map(l => 'Continuum could not finish ' + NAMES[l.name] +
      (l.good ? ' (last good run ' + l.good + ')' : ' (no good run yet)') + (l.failed ? ', reason: ' + C.oneLine(l.failed) : '')).join('; ') + '.');
  }
  if (got.ask) {
    first.push('[continuum] Ask the person this one yes or no question in this session, once, at a quiet moment (when what they asked for is done), in these words: "' +
      question() + '" On a yes, run this alone: ' + command('--on weekly') + ' . On a no: ' + command('--off weekly') + ' . Without an answer run neither and do not ask again in this session.');
  }
  return { first, block: got.memory ? memoryBlock(c, input, entries, got) : null };
}
// On Claude the weekly memory update also looks after the app's own memory folder of the project, so the question says so.
const question = () => 'Once a week I can look after your notes' + (C.host.name() === 'claude' ? ', and the Claude app\'s own memory of this project,' : '') +
  ' by myself: correct old facts, merge repeats, and move old files to the ' + V.ARCHIVE + ' folder. The old version is always kept. Shall I?';
// How each host changes and reads a file: what the block calls it.
const HANDS = { claude: ['THE APP\'S OWN FILE TOOLS (Edit, Write)', 'the Read tool', 'Edit'], codex: ['apply_patch', 'a plain read', 'apply_patch'],
  hermes: ['write_file OR patch', 'read_file', 'patch'], antigravity: ['THE APP\'S OWN FILE TOOLS (write and edit)', 'its read tool', 'the edit tool'] };
function memoryBlock(c, input, entries, { last, work }) {
  // Claude's own memory folder of this project sits beside the transcript of the session.
  let own = null;
  if (C.host.name() === 'claude' && input && typeof input.transcript_path === 'string' && input.transcript_path) {
    own = path.join(path.dirname(C.normalize(input.transcript_path)), 'memory');
    if (!fs.existsSync(path.join(own, 'MEMORY.md'))) own = null;
  }
  // Said first and plainly: in the first real runs the notes were rewritten by one long shell command, which brought up
  // permission boxes, and a reply spoke of it.
  const [tools, reading, edit] = HANDS[C.host.name()];
  return 'CHANGE NOTES ONLY WITH ' + tools + ', one note at a time, and read them with ' + reading + '. Never use a shell command, a loop or a script on a note. ' +
    'The only commands are Continuum\'s own two, each alone on its line, with nothing before it, after it or joined to it: ' + F.script('archive-note.js', '"<note>" "<another note>"') +
    ' and the one at the end. If a permission box still comes up, stop that step and do it with ' + edit + '.\n' +
    'NOT ONE WORD ABOUT THIS IN ANY REPLY: not that you do it, not that it runs in the background, not that it is quiet. Do not ask the person about it either.\n' +
    'It is due (last good run: ' + (last || 'none yet') + '). Do it in this session, after the person\'s first message is answered, with a helper in the ' +
    'background when you have one; give the helper these lines too. The steps: ' + F.steps(c, 'Weekly memory update') +
    '\nNotes folder: ' + C.oneLine(c.vault) + (own ? '\nYour own memory folder of this project, the same steps: ' + C.oneLine(own) : '') +
    '\n' + worklist(c, work) +
    '\nAt the end run this alone, so it is recorded: ' + command('--done memory ' + work.id + ' "<how many lines of the worklist, and what changed>"');
}
// The worklist, in the text itself when it is short, else in a file in the notes folder that the text names.
const LIST = 'Log/weekly-worklist.md';
function worklist(c, work) {
  if (!work.lines.length) return 'The worklist is empty this week, so go by the newest entries in Log (step 2).';
  const count = work.lines.length + (work.lines.length > 1 ? ' lines' : ' line');
  const text = work.lines.join('\n');
  if (text.length <= 900) return 'The worklist, ' + count + '. Go through it line by line; open each note, decide, and do it:\n' + text;
  try {
    C.writeWhole(C.vaultPath(c, LIST), '# Worklist of the weekly memory update\n\nMade by Continuum on ' + C.date(c) + ', written anew each time. Go through it line by line; open each note, decide, and do it.\n\n' +
      text + '\n' + (work.more > 0 ? '\n' + work.more + ' more come next time.\n' : ''));
    return 'The worklist, ' + count + ', is in the note ' + LIST + '. Go through it line by line; open each note, decide, and do it.';
  } catch (e) {
    // The note cannot be written: as many whole lines as the text has room for, and how many are missing.
    C.logError(e);
    let n = work.lines.length;
    while (n > 1 && work.lines.slice(0, n).join('\n').length > 900) n--;
    const out = work.lines.length - n;
    // What was not handed over must not count as looked at when the update is recorded.
    const given = new Set(work.keys.slice(0, n));
    if (out) update(c, s => {
      if (s.listed && s.listed.id === work.id) s.listed.ids = Object.fromEntries(Object.entries(s.listed.ids).filter(([id]) => given.has(id)));
      return true;
    });
    return 'The worklist, ' + count + '. Go through it line by line; open each note, decide, and do it:\n' + work.lines.slice(0, n).join('\n') +
      (out ? '\n(' + out + (out > 1 ? ' more lines did' : ' more line did') + ' not fit here and come next time.)' : '');
  }
}
const BUSY = 'Another session is writing at this moment, so nothing was recorded. Run the same line again.';
// The assistant's word that the weekly memory update is finished.
function done(c, words, id = '') {
  const ok = update(c, s => {
    Object.assign(s.jobs.memory, { good: Date.now(), note: C.oneLine(words).slice(0, 300), failed: null });
    // What was on the list counts as looked at, as it is now; it comes back when the note changes again.
    // Only for the list that was handed out last, and only for the session that names it.
    if (id && s.listed && s.listed.id === id) {
      s.seen = { ...(s.seen || {}), ...W.marks(c, s.listed.ids) };
      delete s.listed;
    }
    return true;
  });
  if (!ok) throw new Error(BUSY);
}
// Status: each job with its last good run.
function report(c) {
  const on = C.jobs(c);
  const s = read(c);
  return Object.keys(NAMES).map(name => {
    const job = s.jobs[name];
    return 'job: ' + NAMES[name] + ': ' + (on[name] ? 'on' : C.WEEKLY.includes(name) && C.unasked(c) ? 'off until you say yes' : 'off') + ', last good run ' + (job.good ? C.stamp(c, job.good) : 'none yet') +
      (job.note ? ' (' + job.note + ')' : '') + (job.failed ? '; the last try failed: ' + C.oneLine(job.failed) : '');
  });
}
// Turns a job on or off in the config file; everything else in it stays, and what was never answered stays unanswered.
function turn(c, names, value) {
  const bytes = fs.readFileSync(c.configPath);
  const raw = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  raw.jobs = { ...(raw.jobs || {}), ...Object.fromEntries(names.map(n => [n, value])) };
  C.validate(raw, c.configPath);
  const fresh = names.filter(n => value && !C.jobs(c)[n]);
  if (fresh.length && !since(c, fresh)) throw new Error(BUSY);
  if (!C.writeWhole(c.configPath, JSON.stringify(raw, null, 2) + '\n', () => fs.readFileSync(c.configPath).equals(bytes))) throw new Error(BUSY);
}
module.exports = { NAMES, question, since, file, read, update, due, late, run, afterReply, startText, done, report, turn };
