'use strict';
const fs = require('fs');
const path = require('path');
const C = require('./lib/config');
const allowed = require('./lib/claude-allow');

function setup(args) {
  const answers = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!/^--(person|vault|machine|timezone|autonomy|allow-folder|jobs|new-rules)$/.test(args[i]) || args[i + 1] === undefined) {
      throw new Error('Use --person --vault --machine --timezone --autonomy --allow-folder --jobs --new-rules with one value each');
    }
    if (answers[args[i].slice(2)] !== undefined) throw new Error('Duplicate setup argument');
    answers[args[i].slice(2)] = args[i + 1];
  }
  for (const name of ['person', 'vault', 'machine', 'timezone', 'autonomy']) {
    if (!answers[name]) throw new Error('Missing --' + name);
  }
  const allow = String(answers['allow-folder'] || '').toLowerCase();
  delete answers['allow-folder'];
  if (allow !== 'yes' && allow !== 'no') {
    throw new Error('Missing --allow-folder: ask the sixth setup question, then pass yes or no');
  }
  // The two weekly jobs (lib/jobs.js). Left out, the config keeps what it says about them; when it says nothing, they
  // stay off and the person is asked in a session. The two light checks are not part of the question: they run.
  const jobs = answers.jobs === undefined ? null : String(answers.jobs).toLowerCase();
  delete answers.jobs;
  if (jobs !== null && jobs !== 'yes' && jobs !== 'no') throw new Error('Use --jobs yes or no');
  // Untouched starter rules of an older version (lib/starter.js): yes puts the new ones in their place.
  const rules = answers['new-rules'] === undefined ? null : String(answers['new-rules']).toLowerCase();
  delete answers['new-rules'];
  if (rules !== null && rules !== 'yes' && rules !== 'no') throw new Error('Use --new-rules yes or no');
  const file = C.configPath();
  let previous = {};
  if (fs.existsSync(file)) previous = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const c = C.validate({ version: 1, gates: { 'vendor-write': true, 'email-send': true,
    'vault-delete': true, 'system-change': true, money: 'never' },
    inject: { startPage: 'START HERE.md', maxNoteChars: 25000, maxNotesPerPrompt: 3 },
    digests: true, quietHours: null, ...previous, ...answers,
    ...(jobs === null ? {} : { jobs: { ...(previous.jobs || {}), ...Object.fromEntries(C.WEEKLY.map(n => [n, jobs === 'yes'])) } }) }, file);
  fs.mkdirSync(c.vault, { recursive: true });
  const empty = fs.readdirSync(c.vault).length === 0;
  const created = [];
  if (empty) {
    const replacements = { person: c.person, machine: c.machine, date: C.date(c) };
    function copy(dir, rel = '') {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw new Error('Skeleton links are not supported');
        const next = path.join(rel, entry.name);
        const from = C.pluginPath('vault-skeleton', next);
        const to = C.vaultPath(c, next);
        if (entry.isDirectory()) { fs.mkdirSync(to, { recursive: true }); copy(from, next); }
        else if (entry.isFile()) {
          const body = fs.readFileSync(from, 'utf8').replace(/\{\{(person|machine|date)\}\}/g,
            (_, name) => replacements[name]);
          fs.writeFileSync(to, body, { encoding: 'utf8', flag: 'wx' });
          created.push(next);
        }
      }
    }
    copy(C.pluginPath('vault-skeleton'));
  }
  const { configPath, configDir, ...saved } = c;
  fs.mkdirSync(configDir, { recursive: true });
  // A yes to the weekly jobs in a notes folder that is in use counts from today, not from the first day of use.
  const fresh = C.WEEKLY.filter(n => jobs === 'yes' && !created.length && (previous.jobs || {})[n] !== true);
  if (fresh.length) require('./lib/jobs').since(c, fresh);
  C.writeJson(C.configFile(c, path.basename(file)), saved);
  console.log('Config saved: ' + file);
  console.log('Vault: ' + c.vault);
  if (jobs !== null) console.log('The two weekly jobs: ' + (jobs === 'yes' ? 'on' : 'off'));
  console.log(created.length ? 'Created ' + created.length + ' template files.' :
    'Existing vault preserved; no template files written.');
  const starter = require('./lib/starter');
  if (rules === 'yes') starter.renew(c).forEach(l => console.log(l));
  else if (rules === null && starter.old(c.vault)) console.log('Old starter rules: ' + starter.RULES + ' still has the starter rules of an older version, as they came. ' +
    'Run this again with --new-rules yes to put the nine new ones in their place; the old page is kept whole in Continuum Archive.');
  let folder = 'Claude Code asks before reading folders outside the one it started in. ' +
    'Start Claude inside the vault, or use --add-dir, to read it without that question.';
  // The allowed-folder answer is about Claude Code's settings, so a Codex setup leaves them alone.
  if (C.host.name() !== 'claude') return c;
  if (allow === 'yes') {
    try { folder = allowed.allowFolder(c); } catch (e) { folder = 'Not added: ' + e.message + '. ' + folder; }
  }
  console.log(folder);
  if (jobs !== null) {
    try { console.log(allowed.allowEditing(c, jobs === 'yes')); } catch (e) { console.log('Claude will ask each time before it changes a note: ' + e.message + '.'); }
  }
  return c;
}
// Codex (--host codex) also writes the hooks file and AGENTS.md, and accepts --hooks and --remove.
// Hermes (--host hermes) also installs the adapter into --hermes-home and accepts --node, --digests, --remove.
// Claude (the default host) writes hooks into Claude's user settings.json only when asked: --hooks user, or
// --remove (the double-click setup). A plain run, as the plugin's setup skill does it, is unchanged.
if (require.main === module) C.runCli(() => {
  const args = process.argv.slice(2);
  if (C.host.isCodex()) return require('./lib/codex-setup').run(args, setup);
  if (C.host.isHermes()) return require('./lib/hermes-setup').run(args, setup);
  // Antigravity (--host antigravity) accepts --hooks plugin|global and --remove; --allow-folder is optional there.
  if (C.host.isAntigravity()) return require('./lib/antigravity-setup').run(args, setup);
  const claude = require('./lib/claude-setup');
  return claude.wanted(args) ? claude.run(args, setup) : setup(args);
});
module.exports = { setup };
