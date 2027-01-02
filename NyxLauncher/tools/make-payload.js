'use strict';
// Copies the freshly built NSIS installer into installer/payload and records how big the installed launcher is, so the
// setup program can show a believable progress bar. Run by build-setup.bat after "npm run dist".
const fs = require('fs');
const path = require('path');

function dirBytes(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? dirBytes(p) : fs.statSync(p).size;
  }
  return total;
}

function makePayload({ distDir, payloadDir, version }) {
  const file = `NYX-Launcher-Setup-${version}.exe`;
  const src = path.join(distDir, file);
  if (!fs.existsSync(src)) throw new Error(`${file} is not in dist/. Run "npm run dist" first.`);
  const unpacked = path.join(distDir, 'win-unpacked');
  fs.rmSync(payloadDir, { recursive: true, force: true });
  fs.mkdirSync(payloadDir, { recursive: true });
  fs.copyFileSync(src, path.join(payloadDir, file));
  const manifest = { version, file, installedBytes: fs.existsSync(unpacked) ? dirBytes(unpacked) : 0 };
  fs.writeFileSync(path.join(payloadDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

module.exports = { makePayload, dirBytes };

if (require.main === module) {
  try {
    const root = path.join(__dirname, '..');
    const m = makePayload({ distDir: path.join(root, 'dist'), payloadDir: path.join(root, 'installer', 'payload'), version: require(path.join(root, 'package.json')).version });
    console.log(`Payload ready: ${m.file} (installed size ${(m.installedBytes / 1048576).toFixed(0)} MB)`);
  } catch (e) { console.error('\n' + e.message + '\n'); process.exit(1); }
}
