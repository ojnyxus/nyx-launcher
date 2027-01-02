'use strict';
// Pure helpers of the NYX Setup program (no Electron here, so they are unit-tested).
const path = require('path');

/** The folder the launcher is installed to. Checked before anything is written. */
function validateDir(input) {
  let dir = String(input || '').trim().replace(/[\\/]+$/, '');
  if (!dir) return { ok: false, error: 'Choose an install folder.' };
  if (dir.length > 200) return { ok: false, error: 'That path is too long.' };
  if (!/^[A-Za-z]:[\\/]/.test(dir) || /^[A-Za-z]:[\\/]?$/.test(dir)) return { ok: false, error: 'Use a folder on a drive, for example C:\\Games\\NYX Launcher.' };
  if (/["<>|?*\0]/.test(dir.slice(2))) return { ok: false, error: 'The folder name contains characters Windows does not allow.' };
  if (dir.split(/[\\/]/).some((p) => p === '..' || p === '.')) return { ok: false, error: 'Use a full folder path without "..".' };
  if (/^[A-Za-z]:[\\/](windows|program files( \(x86\))?)([\\/]|$)/i.test(dir)) return { ok: false, error: 'This folder needs administrator rights. Pick one in your user folder or on another drive.' };
  return { ok: true, dir };
}

/**
 * NSIS wants "/D=<dir>" as the LAST argument, unquoted, even with spaces in the path. The caller must spawn with
 * windowsVerbatimArguments so Node does not wrap it in quotes.
 */
const installerArgs = (dir) => ['/S', `/D=${dir}`];

/** Progress shown while the silent installer runs: size on disk vs the size the build measured, never 100 before it ends. */
function estimateProgress(bytesNow, bytesExpected, finished) {
  if (finished) return 100;
  if (!(bytesExpected > 0)) return 0;
  return Math.max(0, Math.min(96, Math.round((bytesNow / bytesExpected) * 100)));
}

function parseManifest(text) {
  let m;
  try { m = JSON.parse(text); } catch { throw new Error('payload/manifest.json is not valid JSON.'); }
  if (!m || typeof m.version !== 'string' || typeof m.file !== 'string' || !/^[A-Za-z0-9._-]+$/.test(m.file)) throw new Error('payload/manifest.json is missing "version" or "file".');
  return { version: m.version, file: m.file, installedBytes: Number(m.installedBytes) > 0 ? Number(m.installedBytes) : 0 };
}

const defaultDir = (localAppData) => path.win32.join(localAppData, 'Programs', 'NYX Launcher');

/** Human text for the installer's exit code. */
function explainExit(code) {
  if (code === 0) return '';
  if (code === 1) return 'The installation was cancelled.';
  if (code === 2) return 'The installer could not write to the folder. Pick another folder and try again.';
  return `The installer stopped with code ${code}. Close other copies of NYX Launcher and your antivirus scan, then try again.`;
}

module.exports = { validateDir, installerArgs, estimateProgress, parseManifest, defaultDir, explainExit };
