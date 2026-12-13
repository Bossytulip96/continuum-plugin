'use strict';
// Copies one file or folder of the package into the program folder, and takes out of a folder what this version no
// longer has, so a script or a starter note of an older version does not stay behind after an update. Only used for
// the package's own folders inside Continuum's program folder (guided.js checks that it is one).
const fs = require('fs');
const path = require('path');

function gone(from, to) {
  for (const e of fs.readdirSync(to, { withFileTypes: true })) {
    const target = path.join(to, e.name);
    if (!fs.existsSync(path.join(from, e.name))) fs.rmSync(target, { recursive: true, force: true });
    else if (e.isDirectory()) gone(path.join(from, e.name), target);
  }
}
module.exports = function mirror(from, to) {
  fs.cpSync(from, to, { recursive: true, force: true });
  if (fs.statSync(from).isDirectory()) gone(from, to);
};
