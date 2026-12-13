'use strict';
// A lock file: one program at a time. It holds the process number of its owner, and it is taken over only when that
// program is gone or the lock is older than oldMs. Whoever cannot have it does nothing; there is no going on without it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { alive } = require('./split-state');

const age = file => Date.now() - fs.statSync(file).mtimeMs;
// Left behind by a crash? A lock that cannot be read yet may be one that is being written this very moment.
function leftOver(file, oldMs) {
  try {
    let owner = null;
    const raw = fs.readFileSync(file, 'utf8');
    try { owner = JSON.parse(raw); } catch (_) { /* judged by its age */ }
    return owner ? !alive(Number(owner.pid)) || age(file) > oldMs : age(file) > 120000;
  } catch (_) { return false; } // gone meanwhile: not ours to take now
}
// Gives the function that releases the lock, or null.
function take(file, oldMs, again = true) {
  const mine = JSON.stringify({ pid: process.pid, at: Date.now(), id: crypto.randomBytes(6).toString('hex') });
  const make = () => {
    try { fs.writeFileSync(file, mine, { flag: 'wx' }); } catch (_) { return null; }
    return () => { try { if (fs.readFileSync(file, 'utf8') === mine) fs.unlinkSync(file); } catch (_) { /* taken over as old */ } };
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const release = make();
  if (release || !leftOver(file, oldMs)) return release;
  // Only one program at a time may clear a lock that was left, and it looks once more before it does.
  const clearing = file + '.clearing';
  try { fs.writeFileSync(clearing, '', { flag: 'wx' }); } catch (_) {
    // Left by a crash in the middle of clearing: taken away, and one more try.
    try { if (!again || age(clearing) <= 10000) return null; fs.unlinkSync(clearing); } catch (_) { return null; }
    return take(file, oldMs, false);
  }
  try {
    if (!leftOver(file, oldMs)) return null;
    fs.unlinkSync(file);
    return make();
  } catch (_) { return null; } finally { try { fs.unlinkSync(clearing); } catch (_) { /* gone */ } }
}
module.exports = { take };
