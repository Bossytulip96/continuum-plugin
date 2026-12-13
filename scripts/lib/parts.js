'use strict';
// The Claude app shows only a short preview of a hook's text once ONE hook command gives more than 10,000
// characters, but every command under an event has its own 10,000. So the hook lines start the same script PARTS
// times, with --part=1 to --part=10. Part 1 does all the work, writes the text in slices to a small file and
// prints the first; the others only wait for that file and print their own slice. Without --part (Codex, Hermes,
// Antigravity, and hook lines from before 0.9.0) a script gives everything in one output.
const fs = require('fs');
const path = require('path');
const C = require('./config');
const X = require('./codex');
const { alive } = require('./split-state');

const PARTS = 10; // three notes of 25,000 characters are three pieces each, and one part is left over
const SLICE = 8990; // no slice is longer than this, its own heading included
const PRINTED = 9780; // and no slice takes more room than this in the JSON a hook prints, the wrapping around it left out
const WAIT_MS = 18000; // the hook lines stop a part after 20 seconds
const LATE_MS = 3000; // part 1 says it has started within this time, or it is not coming
const FRESH_MS = 15000; // a slice file older than this belongs to an earlier message with the same text
const SURE_MS = 1000; // all parts of one message are started together: a run that began this close to a part is its own

// The number in --part=N, taken out of the arguments; 0 when the flag is not there.
function take(argv) {
  const i = argv.findIndex(a => /^--part=\d+$/.test(String(a)));
  return i < 0 ? 0 : Number(argv.splice(i, 1)[0].slice(7));
}
const number = take(process.argv);

// The room a text takes in JSON: a quote, a backslash and a line break count double.
const printed = text => JSON.stringify(text).length - 2;
const fits = (text, room, money) => text.length <= room && printed(text) <= money;
// Cut into pieces of at most room characters and money printed ones, after a line break or a blank when one is near the end (so a piece is
// at least nine tenths full and the number of parts can be counted on). Joined together the pieces are the text
// again, character for character.
function cut(text, most, money = PRINTED) {
  const out = [];
  while (text && !fits(text, most, money)) {
    // The longest beginning that fits: one character takes at most six printed ones, so this never steps too far back.
    let room = Math.max(1, Math.min(most, text.length));
    for (let over; room > 1 && (over = printed(text.slice(0, room)) - money) > 0;) room = Math.max(1, room - Math.ceil(over / 6));
    let at = text.lastIndexOf('\n', room - 1) + 1;
    if (at < room * 0.9) at = text.lastIndexOf(' ', room - 1) + 1;
    if (at < room * 0.9) at = /[\uDC00-\uDFFF]/.test(text[room]) ? room - 1 : room;
    at = Math.max(1, at); // however small the room, every turn takes something
    out.push(text.slice(0, at));
    text = text.slice(at);
  }
  return text ? [...out, text] : out;
}
// A block is { name, open, body }: open('') is the heading of the whole block, open(', piece 2 of 3') that of a piece.
const whole = b => b.open('') + b.body;
function pieces(b) {
  if (fits(whole(b), SLICE - 40, PRINTED - 50)) return [whole(b)];
  const head = b.open(', piece 10 of 10');
  const found = cut(b.body, SLICE - 40 - head.length, PRINTED - 50 - printed(head));
  return found.map((text, i) => b.open(', piece ' + (i + 1) + ' of ' + found.length) + text);
}
// Blocks into slices. Parts can arrive in any order, so a block stays inside one part when it fits. head(sent, left,
// count) gives the lines for the top of part 1; reserve characters are kept free for them. A block that does not fit
// in the parts there are is named in left, never cut short.
function pack(blocks, head = () => '', reserve = 0) {
  const bins = [{ size: 40 + reserve, room: 50 + reserve + 100, texts: [] }]; // size in characters, room as printed
  const sent = [];
  const left = [];
  for (const b of blocks) {
    const before = bins.map(x => ({ ...x, texts: [...x.texts] }));
    for (const text of pieces(b)) {
      const room = printed(text) + 4; // the empty line that joins two blocks is two characters, four as printed
      let bin = bins.find(x => x.size + text.length + 2 <= SLICE && x.room + room <= PRINTED);
      if (!bin) { bin = { size: 40, room: 50, texts: [] }; bins.push(bin); }
      bin.texts.push(text);
      bin.size += text.length + 2;
      bin.room += room;
    }
    if (bins.length > PARTS) { bins.splice(0, bins.length, ...before); left.push(b.name); } else sent.push(b.name);
  }
  let top = head(sent, left, bins.length);
  // The head names the notes to open, so it is never cut for want of a little room: packed again with the room it needs.
  const need = Math.max(top.length, printed(top) - 100) + 1;
  if (reserve && need > reserve && reserve < SLICE - 100) return pack(blocks, head, Math.min(SLICE - 100, Math.max(need, reserve + 200)));
  if (!fits(top, reserve, reserve + 100)) top = (cut(top, Math.max(1, reserve - 4), reserve + 90)[0] || '') + ' ...';
  if (!reserve) top = '';
  const texts = bins.map((x, i) => (i ? x.texts : [top, ...x.texts]).filter(Boolean).join('\n\n'));
  const slices = texts.length < 2 ? texts.filter(Boolean)
    : texts.map((t, i) => '[continuum] Part ' + (i + 1) + ' of ' + texts.length + '\n\n' + t);
  return { slices, sent, left };
}
// One slice file per message: the prompt_id is new for every message; without one, the text stands in. Beside it
// part 1 leaves <name>.run with its process number the moment it starts. Both say which run they are of and when it
// was started, so a message with the same text a moment later is not answered with the slices of this one.
const born = Date.now() - process.uptime() * 1000;
const runId = X.hash(process.pid + ' ' + born).slice(0, 12);
function slot(input) {
  const id = [input.session_id, input.hook_event_name, input.prompt_id || X.hash(input.prompt || ''), input.source].join('|');
  return path.join(path.dirname(C.configPath()), 'parts', X.hash(id).slice(0, 32) + '.json');
}
const stamped = value => JSON.stringify({ at: Date.now(), born, run: runId, ...value });
// The slices appear under their name at once and whole. Windows refuses to rename over a file that nine other parts
// keep opening, so the name is free before: part 1 takes away what an earlier message with the same text left.
function put(file, slices) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, stamped({ slices }), 'utf8');
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      if (i >= 100) throw e;
      try { fs.unlinkSync(file); } catch (_) { /* not there */ }
      C.pause(20);
    }
  }
}
function begin(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  prune(path.dirname(file));
  try { fs.unlinkSync(file); } catch (_) { /* not there */ }
  fs.writeFileSync(file + '.run', stamped({ pid: process.pid }), 'utf8');
}
const output = (event, text) => (text ? { hookSpecificOutput: { hookEventName: event, additionalContext: text } } : {});
// Part 1: make(input, c) returns the slices. Whatever happens, the other parts are released.
function lead(event, make) {
  return (input, c) => {
    const file = slot(input);
    const tell = fn => { try { fn(); } catch (e) { C.logError(e); } };
    tell(() => begin(file));
    let slices = [];
    try { slices = make(input, c); } finally { tell(() => put(file, slices)); }
    return output(event, slices[0]);
  };
}
function prune(dir) {
  try {
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      try { if (Date.now() - fs.statSync(file).mtimeMs > 3600000) fs.unlinkSync(file); } catch (_) { /* gone, or in use */ }
    }
  } catch (_) { /* no folder yet */ }
}
// Each part takes the slices of a run once. Without a prompt_id this is how a part knows that a run was for an earlier
// message with the same text: its own number has been there already.
const taken = (file, run) => file + '.' + run + '.' + number;
function claim(file, run) {
  try { fs.writeFileSync(taken(file, run), '', { flag: 'wx' }); return true; } catch (_) { return false; }
}
// Parts 2 and up: wait for part 1 and print one slice. They end at once when there is nothing to wait for: no
// usable settings or input, part 1 stopped, or it never started.
async function follow(event) {
  const started = born;
  let text = '';
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    C.load();
    const file = slot(input);
    const look = name => {
      let s = null;
      try { s = JSON.parse(fs.readFileSync(name, 'utf8')); } catch (_) { return null; } // not there yet, or being written
      if (!s || s.at < started - FRESH_MS) return null;
      if (input.prompt_id) return s;
      if (fs.existsSync(taken(file, s.run))) return null;
      // Nobody took it, but it began well before this part: it can be of a message that was broken off. The own run
      // gets a moment to show itself first.
      return s.born >= started - SURE_MS || Date.now() - started > 1500 ? s : null;
    };
    for (let last = false; ;) {
      const waited = Date.now() - started;
      const found = look(file);
      if (found && (input.prompt_id || claim(file, found.run))) { text = found.slices[number - 1] || ''; break; }
      if (last) break;
      const busy = look(file + '.run');
      if (waited > WAIT_MS || (!busy && waited > LATE_MS)) break;
      // Part 1 is gone: one more look, because it may have finished between the two readings. A note it left well before
      // this part started can be from an earlier message with the same text, so then the new one gets its time to come.
      if (busy && !alive(busy.pid) && (busy.at >= started - 1000 || waited > LATE_MS)) { last = true; continue; }
      await new Promise(resolve => setTimeout(resolve, waited < 2000 ? 40 : 120));
    }
  } catch (_) { /* part 1 reports it */ }
  process.stdout.write(JSON.stringify(output(event, text)) + '\n');
  process.exitCode = 0;
}
// The main of a hook script: one(input, c) gives the whole hook answer, many(input, c) the slices.
function main(event, one, many) {
  if (number > 1) return follow(event);
  return C.hook(event, number === 1 ? lead(event, many) : one);
}
module.exports = { PARTS, SLICE, number, take, cut, pieces, pack, whole, slot, main, output };
