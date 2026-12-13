#!/usr/bin/env node
'use strict';
// The counts for the status skill (--status), and the plain jobs by hand: --nightly rebuilds the index and checks the
// note sizes, --weekly does that and, when the person said yes to the weekly jobs, moves old files to Continuum
// Archive. They run by themselves too (lib/jobs.js).
const fs = require('fs');
const config = require('./lib/config');
const vault = require('./lib/vault');
const filing = require('./lib/filing');
const jobs = require('./lib/jobs');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
}
function status(c) {
  const notes = vault.list(c);
  const skills = notes.filter(n => n.fm && (n.fm.type === 'skill' || n.rel.startsWith('Knowledge/Skills/')) && n.name !== 'README');
  const sessions = notes.filter(n => n.fm && n.fm.type === 'session')
    .sort((a, b) => String(b.fm.updated || '').localeCompare(String(a.fm.updated || '')));
  const approvals = readJson(config.configFile(c, 'approvals.json'));
  const entries = Object.entries(approvals);
  const active = entries.filter(([level, row]) => {
    if (!['vendor-write', 'email-send', 'vault-delete', 'system-change', 'new-note'].includes(level) ||
      !row || typeof row !== 'object') return false;
    const now = Date.now();
    return Number.isFinite(row.issued) && Number.isFinite(row.expires) && row.issued <= now &&
      now - row.issued < config.ttl(c) && row.expires > now && row.expires <= row.issued + config.ttl(c) &&
      typeof row.note === 'string' && row.note.trim().length > 0;
  });
  console.log([
    'Config: ' + c.configPath,
    'Vault: ' + c.vault,
    'Notes: ' + notes.length,
    'Skills: ' + skills.length,
    'Last digest: ' + (sessions.length ? sessions[0].rel + ' (' + sessions[0].fm.updated + ')' : 'none'),
    'Approvals in force: ' + active.length + (active.length ? ' (' + active.map(([level]) => level).join(', ') + ')' : ''),
    ...filing.report(c, filing.sizes(c, notes)).map((line, i) => i ? '- ' + line : line.charAt(0).toUpperCase() + line.slice(1)),
    'Jobs that run by themselves:',
    ...jobs.report(c).map(line => '- ' + line.replace(/^job: /, ''))
  ].join('\n'));
}
module.exports = { status };
if (require.main === module) config.runCli(() => {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !['--status', '--nightly', '--weekly'].includes(args[0])) {
    throw new Error('usage: consolidate.js --status|--nightly|--weekly');
  }
  const c = config.load();
  if (args[0] === '--status') return status(c);
  const ran = jobs.run(c, { force: args[0] === '--weekly' && config.jobs(c).cleanup ? ['nightly', 'cleanup'] : ['nightly'] });
  console.log(ran.length ? ran.join('\n') : 'Nothing ran: another session is running the jobs at this moment.');
});
