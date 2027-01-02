'use strict';
// Runs before every build: takes the freshly built NYX COMBAT jar from ../NyxCombat into bundled-mods/, so the installer
// always ships the mod itself (nothing is downloaded from Modrinth).
const fs = require('fs');
const path = require('path');

const isModJar = (f) => /^nyxcombat-.*\.jar$/i.test(f) && !/-(sources|dev|javadoc)\.jar$/i.test(f);

function copyMod(root = path.join(__dirname, '..')) {
  const from = path.join(root, '..', 'NyxCombat', 'build', 'libs');
  const to = path.join(root, 'bundled-mods');
  fs.mkdirSync(to, { recursive: true });
  const built = fs.existsSync(from)
    ? fs.readdirSync(from).filter(isModJar).map((f) => ({ f, at: fs.statSync(path.join(from, f)).mtimeMs })).sort((a, b) => b.at - a.at)
    : [];
  if (built.length) {
    for (const old of fs.readdirSync(to).filter(isModJar)) fs.rmSync(path.join(to, old));
    fs.copyFileSync(path.join(from, built[0].f), path.join(to, built[0].f));
    return built[0].f;
  }
  const manual = fs.readdirSync(to).filter(isModJar);
  if (manual.length) return manual[0];
  throw new Error('No NYX COMBAT jar. Build the mod first (in NyxCombat: gradlew.bat build) or put nyxcombat-*.jar into NyxLauncher/bundled-mods.');
}

module.exports = { copyMod };

if (require.main === module) {
  try { console.log('Bundled mod: ' + copyMod()); }
  catch (e) { console.error('\n' + e.message + '\n'); process.exit(1); }
}
