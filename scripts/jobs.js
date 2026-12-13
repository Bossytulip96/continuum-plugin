#!/usr/bin/env node
'use strict';
// The jobs that run by themselves (lib/jobs.js), from the command line and as a hook of the Claude app.
//   node jobs.js --status                              each job, on or off, with its last good run
//   node jobs.js --done memory <list id> "<what changed>"   the weekly memory update is finished
//   node jobs.js --on weekly    (or --off) the person's answer about the weekly update and the weekly move together
//   node jobs.js --off memory   (or --on; nightly, memory, cleanup, check, weekly, all)
//   node jobs.js --run nightly  (or cleanup, all)      run a plain job now
// As a hook (--hook) it runs beside the session ("async"), says nothing, and does only what is due.
const C = require('./lib/config');
const F = require('./lib/filing');
const J = require('./lib/jobs');
const D = require('./decision-log');

const USAGE = 'usage: jobs.js --status | --done memory <list id> "<what changed>" | --on|--off weekly|nightly|memory|cleanup|check|all | --run nightly|cleanup|all';
function main([flag, name, ...words]) {
  const c = C.load();
  const list = name === 'all' ? Object.keys(J.NAMES) : name === 'weekly' ? C.WEEKLY : [name];
  if (flag === '--status' && name === undefined) return J.report(c);
  if (flag === '--done' && name === 'memory') {
    // The id of the worklist that was handed out; without it, or with an old one, the run counts and no note is marked.
    const id = /^list-[0-9a-f]{8}$/.test(words[0] || '') ? words.shift() : '';
    J.done(c, words.join(' '), id);
    D.append(c, 'action: weekly memory update', 'job', 'done', words.join(' ') || 'no change needed');
    return ['Recorded: ' + J.NAMES.memory + ' is done; it is due again in seven days.'];
  }
  if (!list.every(n => J.NAMES[n])) throw new Error(USAGE);
  if (flag === '--on' || flag === '--off') {
    J.turn(c, list, flag === '--on');
    D.append(c, 'action: jobs', 'job', 'turned ' + flag.slice(2), list.join(', '));
    return J.report(C.load());
  }
  if (flag === '--run' && (name === 'all' || ['nightly', 'cleanup'].includes(name))) {
    // The weekly move changes the notes folder, so also by hand it runs only with the person's yes.
    const off = list.includes('cleanup') && !C.jobs(c).cleanup;
    const no = off ? [J.NAMES.cleanup + ': did not run, because the person ' + (C.unasked(c) ? 'has not been asked about the weekly jobs yet' : 'has it turned off') +
      '. On their yes: ' + F.script('jobs.js', '--on cleanup')] : [];
    const force = list.filter(n => n === 'nightly' || (n === 'cleanup' && !off));
    const ran = force.length ? J.run(c, { force }) : [];
    return ran.length || !force.length ? [...ran, ...no] : ['Nothing ran: another session is running the jobs at this moment.', ...no];
  }
  throw new Error(USAGE);
}
if (require.main === module) {
  if (process.argv[2] === '--hook') C.hook('Jobs', (input, c) => { J.run(c, { event: input.hook_event_name }); return {}; });
  else C.runCli(() => main(process.argv.slice(2)).forEach(line => console.log(line)));
}
module.exports = { main };
