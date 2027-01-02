'use strict';
// Auto-update state machine. It wraps an electron-updater "autoUpdater" (an EventEmitter) that is handed in, so the
// logic can be tested without Electron. Updates come from the generic provider configured in package.json
// (build.publish.url): the launcher downloads latest.yml, compares versions, downloads the new installer in the
// background and installs it when the user restarts (or on the next quit).
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 8 * 1000;

/** Short, human sentence for the Settings page instead of a stack trace. */
function friendly(err) {
  const m = String((err && (err.message || err.code)) || err || '');
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::ERR|getaddrinfo/i.test(m)) return 'Cannot reach the update server. Check your internet connection.';
  if (/404|Cannot find latest|not found/i.test(m)) return 'No update information was found on the server yet.';
  if (/sha512|checksum|signature/i.test(m)) return 'The downloaded update did not pass the safety check and was discarded.';
  if (/EACCES|EPERM|EBUSY/i.test(m)) return 'Windows blocked the update. Close other copies of the launcher and try again.';
  return 'Update check failed: ' + m.split('\n')[0].slice(0, 160);
}

function create({ autoUpdater, currentVersion, isPackaged, send = () => {}, canInstall = () => true, enabled = () => true, timers = { setTimeout, setInterval, clearInterval } }) {
  let state = { state: 'idle', current: currentVersion, version: null, percent: 0, notes: '', error: null, checkedAt: 0, manual: false };
  let interval = null;
  let checking = false;

  const set = (patch) => { state = { ...state, ...patch }; send(state); return state; };

  autoUpdater.autoDownload = true;           // download in the background as soon as an update is found
  autoUpdater.autoInstallOnAppQuit = true;   // ...and install it when the launcher is closed
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => set({ state: 'checking', error: null }));
  autoUpdater.on('update-available', (info) => set({ state: 'available', version: info.version, notes: notesOf(info), percent: 0, checkedAt: Date.now() }));
  autoUpdater.on('update-not-available', () => { checking = false; set({ state: 'none', version: null, percent: 0, checkedAt: Date.now() }); });
  autoUpdater.on('download-progress', (p) => set({ state: 'downloading', percent: Math.max(0, Math.min(100, Math.round(p.percent || 0))) }));
  autoUpdater.on('update-downloaded', (info) => { checking = false; set({ state: 'ready', version: info.version, percent: 100, notes: notesOf(info) }); });
  autoUpdater.on('error', (e) => { checking = false; set({ state: 'error', error: friendly(e) }); });

  function notesOf(info) {
    const n = info && info.releaseNotes;
    const text = Array.isArray(n) ? n.map((x) => x.note || '').join('\n') : String(n || '');
    return text.replace(/<[^>]*>/g, '').trim().slice(0, 600); // shown as plain text only
  }

  async function check({ manual = false } = {}) {
    if (!isPackaged) return set({ state: 'error', error: 'Updates only work in the installed launcher (not when started from source).', manual });
    if (checking || state.state === 'downloading' || state.state === 'ready') return state;
    checking = true;
    set({ manual });
    try { await autoUpdater.checkForUpdates(); } catch (e) { checking = false; set({ state: 'error', error: friendly(e) }); }
    return state;
  }

  /** Restart into the new version. Refuses while a game is running (it would be killed). */
  function install() {
    if (state.state !== 'ready') throw new Error('No update is ready to install.');
    if (!canInstall()) throw new Error('Close Minecraft first, then restart to update.');
    autoUpdater.quitAndInstall(true, true); // silent install, then start the launcher again
  }

  function start() {
    if (!isPackaged) return;
    timers.setTimeout(() => { if (enabled()) check(); }, FIRST_CHECK_MS);
    interval = timers.setInterval(() => { if (enabled()) check(); }, CHECK_EVERY_MS);
  }
  function stop() { if (interval) timers.clearInterval(interval); interval = null; }

  return { check, install, start, stop, get state() { return state; }, friendly };
}

module.exports = { create, friendly, CHECK_EVERY_MS, FIRST_CHECK_MS };
