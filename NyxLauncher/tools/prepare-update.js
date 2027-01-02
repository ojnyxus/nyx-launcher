'use strict';
// After `npm run dist`: checks that the update files electron-builder produced are consistent and copies exactly the
// ones the server needs into dist/updates/ - upload that folder's content as assets of a GitHub Release (https://github.com/ojnyxus/nyx-launcher/releases)
//   latest.yml                       (the launcher reads this first)
//   NYX-Launcher-Setup-<ver>.exe     (the installer it downloads)
//   NYX-Launcher-Setup-<ver>.exe.blockmap
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function field(yml, name) {
  const m = new RegExp('^' + name + ':\\s*(.+)$', 'm').exec(yml);
  return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : '';
}

function prepare({ distDir, outDir = path.join(distDir, 'updates'), version }) {
  const ymlPath = path.join(distDir, 'latest.yml');
  if (!fs.existsSync(ymlPath)) throw new Error('dist/latest.yml is missing. Run "npm run dist" first (the build needs build.publish in package.json).');
  const yml = fs.readFileSync(ymlPath, 'utf8');
  const ymlVersion = field(yml, 'version');
  const file = field(yml, 'path');
  const sha512 = field(yml, 'sha512');
  if (!ymlVersion || !file || !sha512) throw new Error('latest.yml is incomplete (version / path / sha512).');
  if (version && ymlVersion !== version) throw new Error(`latest.yml says ${ymlVersion} but package.json says ${version}. Build again after changing the version.`);
  if (!/^[A-Za-z0-9._-]+$/.test(file)) throw new Error(`The installer name "${file}" contains spaces or special characters; set nsis.artifactName without spaces.`);
  const exe = path.join(distDir, file);
  if (!fs.existsSync(exe)) throw new Error(`${file} (named in latest.yml) is not in dist/.`);
  const actual = crypto.createHash('sha512').update(fs.readFileSync(exe)).digest('base64');
  if (actual !== sha512) throw new Error('The installer does not match the checksum in latest.yml (rebuilt or modified after the build?). Build again.');
  const files = [file, file + '.blockmap', 'latest.yml'].filter((f) => fs.existsSync(path.join(distDir, f)));
  if (!files.includes(file + '.blockmap')) throw new Error(`${file}.blockmap is missing - differential downloads would fail.`);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(distDir, f), path.join(outDir, f));
  return { version: ymlVersion, file, files, outDir };
}

module.exports = { prepare, field };

if (require.main === module) {
  try {
    const root = path.join(__dirname, '..');
    const r = prepare({ distDir: path.join(root, 'dist'), version: require(path.join(root, 'package.json')).version });
    console.log(`Update ${r.version} is ready in ${r.outDir}:\n  ${r.files.join('\n  ')}\n\nUpload these files as assets of a new GitHub Release tagged v${r.version} (https://github.com/ojnyxus/nyx-launcher/releases)..\nUpload the .exe first and latest.yml LAST, so nobody sees a new version before its installer exists.`);
  } catch (e) { console.error('\n' + e.message + '\n'); process.exit(1); }
}
