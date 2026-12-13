'use strict';
// The commands of this package that the gate knows by their exact form. Anything before, after or chained to
// them, and any other script with the same name, is an ordinary command again.
const config = require('./config');

const APPROVABLE = ['vault-delete', 'email-send', 'vendor-write', 'system-change', 'new-note'];
const slashes = value => String(value).replace(/[/\\]/g, '/').toLowerCase();
const unquoted = word => word.replace(/^["']|["']$/g, '');
const runs = (word, script) => slashes(config.normalize(unquoted(word))) === slashes(config.pluginPath('scripts', script));
// One word of a command as it may stand in these: no sign that bash or PowerShell acts on inside double quotes, no
// curly quote (PowerShell takes it for a straight one), and no backslash before the closing quote. An apostrophe, a
// comma, a question mark or an accent is an ordinary sign inside double quotes.
const IN = '"$`\\u201c-\\u201e\\r\\n';
const word = bare => '(?:"(?:[^' + IN + ']*[^' + IN + '\\\\])?"|\'[^\'\\u2018-\\u201b\\r\\n]*\'|[' + bare + ']+)';
// Without quotes a backslash is part of a path only in PowerShell. Bash swallows it and would run another file than
// the one that was read here, so there it does not count.
const WORDS = { PowerShell: word('\\w./:\\\\-'), Bash: word('\\w./:-') };
const wordOf = tool => WORDS[tool === 'PowerShell' ? 'PowerShell' : 'Bash'];
// The gate's own approve command carries the person's words as an argument, and
// those words often name a note and say "delete". Only the exact invocation is
// exempt: node, the script, a level, the words, on one line, nothing before or after.
const approve = (command, rx) => {
  const m = String(command).match(rx);
  if (!m || (/^antigravity$/i.test(m[2] || '') && !config.host.isAntigravity())) return false; // only the flag itself, never the quoted words
  return runs(m[1], 'approve.js') && APPROVABLE.includes(m[3].toLowerCase());
};
const exact = W => new RegExp('^\\s*node[ \\t]+(' + W + ')[ \\t]+(?:--host(?:=|[ \\t]+)(codex|antigravity)[ \\t]+)?([a-z-]+)[ \\t]+' + W + '\\s*$', 'i');
const isApproveCommand = (command, tool) => approve(command, exact(wordOf(tool)));
// The same command with a sign in the words that a shell would act on, as "$(...)": never run, and the answer says how
// to write it. LOOSE is only for recognizing it.
const LOOSE = /^\s*node\s+("[^"]+"|'[^']+'|\S+)\s+(?:--host(?:=|\s+)(codex|antigravity)\s+)?([a-z-]+)\s+("[^"]*"|'[^']*'|[^\s;&|<>]+)\s*$/i;
const isLooseApprove = (command, tool) => approve(command, LOOSE) && !isApproveCommand(command, tool);
const SIGNS = 'leave out any double quote (straight or curly), $, ` or backslash at the end, and write the rest as said';
// archive-note.js only copies a note into Continuum Archive; jobs.js --done only writes down that the weekly memory
// update is finished; jobs.js --on weekly and --off weekly only write down the answer the person gave to the question
// about the weekly jobs. So these run without a question.
// On one line: a line break starts a new command.
const keep = W => new RegExp('^\\s*node[ \\t]+(' + W + ')(?:[ \\t]+--host=[a-z]+)?((?:[ \\t]+' + W + '){1,12})\\s*$');
function isKeepCommand(command, tool) {
  const W = wordOf(tool);
  const m = String(command).match(keep(W));
  if (!m) return false;
  const args = (m[2].match(new RegExp(W, 'g')) || []).map(unquoted);
  if (args[0] === '--host') args.splice(0, 2);
  if (runs(m[1], 'archive-note.js')) return true;
  if (!runs(m[1], 'jobs.js')) return false;
  return (args[0] === '--done' && args[1] === 'memory' && (args.length <= 3 || (args.length === 4 && /^list-[0-9a-f]{8}$/.test(args[2])))) || (/^--(?:on|off)$/.test(args[0]) && args[1] === 'weekly' && args.length === 2);
}
module.exports = { APPROVABLE, SIGNS, isApproveCommand, isLooseApprove, isKeepCommand };
