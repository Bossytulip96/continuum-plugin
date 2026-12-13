'use strict';
// Claude desktop app install steps run by setup.js (claude host) with --hooks user or --remove: Continuum's
// hook entries go straight into the "hooks" key of Claude's user settings.json (CLAUDE_CONFIG_DIR, else
// %USERPROFILE%\.claude), in exec form with this folder's absolute paths and the node.exe running setup.
// The plugin route (hooks/hooks.json) is not used here. Every other key and hook in the file is kept.
const fs = require('fs');
const path = require('path');
const os = require('os');
const C = require('./config');
const allowed = require('./claude-allow');

const ROOT = path.resolve(__dirname, '..', '..');
const slash = p => String(p).split(path.sep).join('/');
const plain = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const settingsFile = () => path.join(path.resolve(C.normalize(process.env.CLAUDE_CONFIG_DIR ||
  path.join(process.env.USERPROFILE || os.homedir(), '.claude'))), 'settings.json');
const template = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'hooks', 'hooks.json'), 'utf8')).hooks;
const SCRIPTS = [...new Set(Object.values(template()).flatMap(gs => gs.flatMap(g => g.hooks.map(h => path.posix.basename(h.args[0])))))];
// The script path an entry runs: its first argument (exec form), else the first .js path in its command string.
function target(h) {
  if (!plain(h)) return '';
  if (Array.isArray(h.args) && typeof h.args[0] === 'string') return slash(h.args[0]);
  const m = typeof h.command === 'string' && h.command.match(/"([^"]+\.js)"|(\S+\.js)/);
  return m ? slash(m[1] || m[2]) : '';
}
// The program folders whose hook lines a setup wrote into Claude's settings, so the lines of a folder that was moved or
// taken away are still known as ours. Written down before the settings file is changed.
const foldersFile = () => path.join(path.dirname(C.configPath()), 'claude-programs.json');
function folders() {
  try { const list = JSON.parse(fs.readFileSync(foldersFile(), 'utf8')).folders; return Array.isArray(list) ? list.filter(f => typeof f === 'string') : []; }
  catch (_) { return []; }
}
function remember() {
  const list = folders();
  if (!list.includes(slash(ROOT))) C.writeJson(foldersFile(), { folders: [...list, slash(ROOT)].slice(-20) });
}
const isContinuum = dir => ['plugin.json', '.claude-plugin/plugin.json'].some(f => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).name === 'continuum'; } catch (_) { return false; }
});
// Ours: one of Continuum's hook scripts in the scripts/ folder of this program folder, of a folder an earlier setup
// wrote down, of the folder the guided setup makes (.continuum/program, also when it is gone), or of a folder that
// holds Continuum's own plugin.json. A name with "continuum" in it alone says nothing.
function ours(h) {
  const t = target(h);
  if (t.toLowerCase().startsWith((slash(ROOT) + '/scripts/').toLowerCase())) return true;
  const m = t.match(/^(.*)\/scripts\/([a-z-]+\.js)$/i);
  if (!m || !SCRIPTS.includes(m[2].toLowerCase())) return false;
  if (folders().some(f => f.toLowerCase() === m[1].toLowerCase())) return true;
  return /\/\.continuum\/program$/i.test(m[1]) || isContinuum(C.normalize(m[1]));
}
// hooks/hooks.json with ${CLAUDE_PLUGIN_ROOT} made absolute and "node" made the absolute node path.
function generated(nodePath = process.execPath) {
  const out = {};
  for (const [event, groups] of Object.entries(template())) {
    out[event] = groups.map(g => ({ ...g, hooks: g.hooks.map(h => ({ ...h, command: nodePath,
      args: h.args.map(a => a.split('${CLAUDE_PLUGIN_ROOT}').join(slash(ROOT))) })) }));
  }
  return out;
}
function read(file) {
  if (!fs.existsSync(file)) return {};
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim() || '{}'); } catch (_) { data = null; }
  if (!plain(data) || (data.hooks !== undefined && !plain(data.hooks))) {
    throw new Error('Claude\'s settings file ' + file + ' could not be read as settings (it is not valid JSON, or its hooks part is not a list of events), so it was left alone');
  }
  return data;
}
// Drops Continuum's entries, then groups and events left empty; everything else stays as it was.
function without(hooks) {
  const out = {};
  for (const [event, groups] of Object.entries(hooks || {})) {
    if (!Array.isArray(groups)) { out[event] = groups; continue; }
    const kept = groups.map(g => plain(g) && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter(h => !ours(h)) } : g)
      .filter(g => !plain(g) || !Array.isArray(g.hooks) || g.hooks.length);
    if (kept.length) out[event] = kept;
  }
  return out;
}
const handlers = hooks => Object.entries(hooks || {}).flatMap(([event, gs]) => (Array.isArray(gs) ? gs : [])
  .flatMap(g => plain(g) && Array.isArray(g.hooks) ? g.hooks.map(h => ({ event, matcher: g.matcher, h })) : []));
const mine = hooks => handlers(hooks).filter(x => ours(x.h)).map(x => JSON.stringify([x.event, x.matcher || '', x.h])).sort();
const count = hooks => handlers(hooks).length;
function stamp() { return new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-'); }
// The dated copy goes in Continuum's settings folder, not next to Claude's file.
function keepCopy(file) {
  const dir = path.join(path.dirname(C.configPath()), 'claude-settings-copies');
  fs.mkdirSync(dir, { recursive: true });
  let copy = path.join(dir, 'settings-' + stamp() + '.json');
  for (let n = 2; fs.existsSync(copy); n++) copy = path.join(dir, 'settings-' + stamp() + '-' + n + '.json');
  fs.copyFileSync(file, copy);
  return copy;
}
// Writes or merges Continuum's entries. Returns the lines to print.
function install(file = settingsFile(), nodePath = process.execPath) {
  const data = read(file);
  const fresh = generated(nodePath);
  if (JSON.stringify(mine(data.hooks)) === JSON.stringify(mine(fresh))) return ['Claude hooks unchanged: ' + file];
  const hooks = without(data.hooks);
  const foreign = count(hooks);
  for (const [event, groups] of Object.entries(fresh)) hooks[event] = [...(Array.isArray(hooks[event]) ? hooks[event] : []), ...groups];
  const copy = fs.existsSync(file) ? keepCopy(file) : null;
  remember();
  C.writeJson(file, { ...data, hooks });
  return ['Claude hooks written: ' + file + ' (' + count(fresh) + ' Continuum hook(s); ' + foreign + ' other hook(s) kept)',
    ...(copy ? ['The file as it was is kept at ' + copy + '.'] : [])];
}
function uninstall(file = settingsFile()) {
  if (!fs.existsSync(file)) { allowed.forget(); return ['No Claude settings file at ' + file + '; nothing to remove.']; }
  read(file); // a file that cannot be read is left alone, and so is the record of the rules
  allowed.settle(file);
  const data = read(file);
  const had = mine(data.hooks).length > 0;
  const next = { ...data };
  if (had) { next.hooks = without(data.hooks); if (!Object.keys(next.hooks).length) delete next.hooks; }
  // The rule that let Claude change notes without asking goes too, when setup added it.
  const rule = allowed.takeOut(next);
  if (!had && !rule) return ['No Continuum hooks in ' + file + '; left as it is.'];
  const copy = keepCopy(file);
  if (rule) allowed.open([], allowed.added());
  C.writeJson(file, next);
  allowed.forget();
  return [(had ? 'Removed Continuum hooks from ' : 'No Continuum hooks in ') + file + '; everything else in it kept. Copy kept at ' + copy + '.',
    ...(rule ? ['Removed the rule that let Claude change notes without asking each time.'] : [])];
}
// Read-only, for status.js: what the settings file holds of ours.
function inspect(file = settingsFile()) {
  if (!fs.existsSync(file)) return { file, exists: false, entries: [] };
  const data = read(file);
  const entries = handlers(data.hooks).filter(x => ours(x.h));
  // Lines written by another version do not start every part, or not the jobs: setup has to run again.
  const shape = list => JSON.stringify(list.map(x => [x.event, x.matcher || '', path.posix.basename(target(x.h)), (x.h.args || []).slice(1), x.h.async === true]).sort());
  return { file, exists: true, entries: entries.map(x => x.h), current: shape(entries) === shape(handlers(generated())) };
}
function parse(args) {
  const rest = [];
  let hooks = null;
  let remove = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--remove') { remove = true; continue; }
    if (args[i] === '--hooks') {
      hooks = String(args[++i] || '').toLowerCase();
      if (!['user', 'none'].includes(hooks)) throw new Error('Use --hooks user or none');
      continue;
    }
    rest.push(args[i]);
  }
  return { rest, hooks, remove };
}
function run(args, setup) {
  const { rest, hooks, remove } = parse(args);
  if (remove) {
    uninstall().forEach(l => console.log(l));
    console.log('The vault and the config are left untouched.');
    return;
  }
  setup(rest);
  if (hooks === 'user') install().forEach(l => console.log(l));
  else console.log('No Claude hooks written (--hooks none).');
}
const wanted = args => args.includes('--remove') || args.includes('--hooks');
module.exports = { run, wanted, install, uninstall, inspect, generated, ours, settingsFile, target, SCRIPTS, ROOT };
