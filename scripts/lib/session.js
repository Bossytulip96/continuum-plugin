'use strict';
// What Continuum keeps about one conversation: which notes were handed over in it, so each opens once, and the
// test for a message the person did not write.
const fs = require('fs');
const C = require('./config');
const X = require('./codex');
const V = require('./vault');

// A helper's hand-back, a background task that ended, a message from another agent: they arrive as a submitted
// message but are not the person talking, so no note opens for them and they are not the person's message in a
// digest. Only at the very start of the text: a person may quote such a line further down.
const REPORT = /^\s*(?:\[Subagent hand-back\]|<agent-message\b|<task\-notification>|<teammate-message\b|Another Claude session sent a message|\[SYSTEM NOTIFICATION\b)/i;
const isReport = text => REPORT.test(String(text || ''));

function read(c, sid) {
  let s = null;
  if (sid) { try { s = JSON.parse(fs.readFileSync(C.sessionFile(c, sid), 'utf8')); } catch (_) { /* none yet, or damaged: start again */ } }
  const given = s && typeof s === 'object' && s.given && typeof s.given === 'object' && !Array.isArray(s.given) ? s.given : {};
  return { given };
}
function write(c, sid, state) {
  if (sid) C.writeWhole(C.sessionFile(c, sid), JSON.stringify(state) + '\n');
}
// The text of a note without its usage fields, which change every time the note opens.
const mark = text => X.hash(V.setFm(text, { last_used: '', times_used: 0 })).slice(0, 16);
// SessionStart: a new, cleared or compacted conversation holds none of the notes any more; a resumed one does.
// whole: notes that went in with the start text itself ({ rel, text }).
function begin(c, sid, source, whole = []) {
  const state = source === 'resume' ? read(c, sid) : { given: {} };
  for (const e of whole) state.given[e.rel] = mark(e.text);
  if (Object.keys(state.given).length || (sid && fs.existsSync(C.sessionFile(c, sid)))) write(c, sid, state);
}
module.exports = { isReport, read, write, mark, begin };
