'use strict';
const fs = require('fs');
const C = require('./lib/config');
const V = require('./lib/vault');
const D = require('./decision-log');
const X = require('./lib/codex');
const F = require('./lib/filing');
const P = require('./lib/parts');
const S = require('./lib/session');

const CORRECTION = /\b(that['’]s wrong|that is wrong|not what i (asked|meant|wanted)|too (long|much|many)|stop (doing|adding|asking)|i said|don['’]t (do|add|use|say) that|incorrect|you (missed|forgot|ignored|assumed)|why did you|please (stop|don['’]t)|undo)\b/i;
// A loaded note is where the looking starts, not where it ends: the entries a question needs may sit in a
// note this one links to.
const LOADED = '[continuum] Vault notes loaded for this message. Read each one in full, then follow its links and the ' +
  'other places it names (another note, a file, a live system, reading only) to the end of the path before you ' +
  'answer. One note read is not the notes checked.';
// No lookup phrase matched, so nothing was loaded. The start text says to search then, but in a long session that is far
// back; this line says it at the moment it applies. Not for a one or two word message ("ok", "go", "thank you").
const NONE = '[continuum] No note matched this message, so none was loaded. If it asks about or refers to ' +
  'something the notes may hold, search every note yourself, the folder ' + V.ARCHIVE + ' included, and read what you find in full before you answer.';

// The usage fields are rewritten from a fresh read of the file, never from the text that was loaded, and only when the
// note's time and size are still the same right before it is replaced: a count can be missed, a save cannot be lost.
// A file that is not valid UTF-8 is loaded but left untouched: rewriting it would corrupt it.
function count(c, e) {
  try {
    const look = () => { const st = fs.statSync(e.file); return st.mtimeMs + ' ' + st.size; };
    const before = look();
    const bytes = fs.readFileSync(e.file);
    const fresh = bytes.toString('utf8');
    if (!Buffer.from(fresh, 'utf8').equals(bytes)) return;
    const used = Number((V.readFm(fresh) || {}).times_used);
    C.writeWhole(e.file, V.setFm(fresh, { last_used: C.stamp(c), times_used: Number.isSafeInteger(used) && used >= 0 ? used + 1 : 1 }), () => look() === before);
  } catch (err) { C.logError(err); }
}
// The slices for this message. inParts: cut for the hook parts of the Claude app; otherwise one text holds it all.
function slices(input, c, inParts) {
  // A helper's report or a background notice is not the person talking: no note, no correction line, no search line.
  if (S.isReport(input.prompt)) return [];
  const prompt = String(input.prompt || '').toLowerCase();
  // On Codex one message can arrive several times (side sessions); only the first firing of
  // the same text inside a short window writes usage counts and correction lines. All get the context.
  let writes = true;
  if (C.host.fromInputs()) { try { writes = X.claim(c, String(input.prompt || '')); } catch (err) { C.logError(err); } }
  if (writes && CORRECTION.test(prompt)) D.append(c, 'correction (candidate)', 'correction', 'candidate', String(input.prompt).slice(0, 120));
  const matched = V.list(c, 'Knowledge').filter(e => V.readFm(e.text))
    .map(e => ({ ...e, score: V.matches(e.fm.when_to_use, prompt) }))
    .filter(e => e.score > 0 && !/^(parked|superseded)$/i.test(e.fm.status || ''))
    .sort((a, b) => b.score - a.score || a.text.length - b.text.length || a.rel.localeCompare(b.rel));
  // Each note opens once in a conversation; the list is forgotten when the conversation is cleared or compacted.
  const state = S.read(c, input.session_id);
  const fresh = matched.filter(e => !state.given[e.rel]).slice(0, c.inject.maxNotesPerPrompt);
  const again = matched.filter(e => state.given[e.rel]).slice(0, c.inject.maxNotesPerPrompt);
  // In parts a note is handed over whole, the smallest first, as long as it fits in what is left of them; one output
  // holds each note up to maxNoteChars.
  const block = (e, body) => ({ name: e.rel, open: piece => '--- ' + e.rel + piece + ' ---\n', body });
  const blocks = inParts ? [...fresh].sort((a, b) => a.text.length - b.text.length).map(e => block(e, e.text))
    : fresh.map(e => block(e, F.fit(e.text, c.inject.maxNoteChars, e.rel)));
  // The line that says a note was loaded before also covers the case that its text is no longer there.
  const lines = [];
  if (again.length) {
    lines.push('[continuum] Already loaded earlier in this conversation: ' + again.map(e => e.rel +
      (state.given[e.rel] === S.mark(e.text) ? '' : ' (changed since then, so open the file again)')).join(', ') +
      '. If you do not see the text of one of them above, open the file.');
  } else if (!fresh.length && V.words(prompt).length >= 3) lines.push(NONE);
  // On Hermes the working folder is not the notes folder, so every loaded or search line also says where the notes are.
  const where = C.host.isHermes() && (fresh.length || lines.length) ? ['[continuum] Notes folder:\n' + C.oneLine(c.vault)] : [];
  let sent = fresh.map(e => e.rel);
  let out;
  if (inParts) {
    const head = (loaded, left, parts) => [loaded.length ? LOADED : '',
      parts > 1 ? '[continuum] They come in ' + parts + ' parts, in any order: ' + loaded.join('; ') + '. If a part is missing, open the file.' : '',
      left.length ? '[continuum] ' + (left.length > 1 ? 'These notes also match' : 'This note also matches') + ' and did not fit. Open ' + (left.length > 1 ? 'each' : 'it') +
        ' with the Read tool and read all of it before you answer: ' + left.join('; ') : '',
      ...lines].filter(Boolean).join('\n\n');
    const packed = P.pack(blocks, head, 1500);
    out = packed.slices;
    // A note too long for all ten parts together would not fit in a later message either: named once is enough.
    sent = [...packed.sent, ...blocks.filter(b => packed.left.includes(b.name) && P.pack([b], head, 1500).left.length).map(b => b.name)];
  } else {
    const text = [...(blocks.length ? [LOADED, ...blocks.map(P.whole)] : []), ...lines, ...where].join('\n\n');
    out = text ? [text] : [];
  }
  const loaded = fresh.filter(e => sent.includes(e.rel));
  if (loaded.length) {
    for (const e of loaded) state.given[e.rel] = S.mark(e.text);
    try { S.write(c, input.session_id, state); } catch (err) { C.logError(err); }
    if (writes) loaded.forEach(e => count(c, e));
  }
  return out;
}
const route = (input, c) => P.output('UserPromptSubmit', slices(input, c, false)[0]);
if (require.main === module) P.main('UserPromptSubmit', route, (input, c) => slices(input, c, true));
module.exports = { route };
