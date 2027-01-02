'use strict';
// Turns a launcher error / game crash into a plain-language explanation plus ready-to-click fixes.
// Pure logic (no Electron): input is the error message, the game log tail, the newest crash report and the mod list.
// Fix ids are executed by fixes.js; fixes with run:'ui' are handled by the renderer (navigate, retry, copy report).
const fs = require('fs');
const path = require('path');

// ---------- reading what the game left behind ----------

/** Newest crash report written since `sinceMs` (or in the last 15 min). Returns { file, name, text, description } or null. */
function readCrash(gameDir, sinceMs) {
  try {
    const dir = path.join(gameDir, 'crash-reports');
    const since = sinceMs ? sinceMs - 5000 : Date.now() - 15 * 60 * 1000;
    let best = null;
    for (const f of fs.readdirSync(dir)) {
      if (!/^crash-.*\.txt$/.test(f)) continue;
      const st = fs.statSync(path.join(dir, f));
      if (st.mtimeMs >= since && (!best || st.mtimeMs > best.mtime)) best = { f, mtime: st.mtimeMs };
    }
    if (!best) return null;
    const file = path.join(dir, best.f);
    const text = fs.readFileSync(file, 'utf8').slice(0, 14000);
    const d = /^Description:\s*(.+)$/m.exec(text);
    return { file, name: best.f, text, description: d ? d[1].trim() : '' };
  } catch {
    return null;
  }
}

/** Last ~200 KB of logs/latest.log as text. */
function readLatestLog(gameDir) {
  try {
    const file = path.join(gameDir, 'logs', 'latest.log');
    const st = fs.statSync(file);
    const len = Math.min(st.size, 200 * 1024);
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      return buf.toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

/** Removes secrets and the Windows user name from text that is shown or copied for sharing. */
function redact(text) {
  return String(text || '')
    .replace(/(--accessToken\s+)\S+/gi, '$1<hidden>')
    .replace(/(auth_access_token["'=:\s]+)\S+/gi, '$1<hidden>')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/g, '$1<hidden>')
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '<token>')
    .replace(/([A-Za-z]:\\Users\\)[^\\\s"']+/gi, '$1<user>')
    .replace(/(\/(?:home|Users)\/)[^/\s"']+/g, '$1<user>');
}

// ---------- rule helpers ----------

const hit = (re, text) => {
  const m = re.exec(text);
  if (!m) return null;
  const start = text.lastIndexOf('\n', m.index) + 1;
  const end = text.indexOf('\n', m.index);
  return { m, line: text.slice(start, end < 0 ? undefined : end).trim().slice(0, 220) };
};

const norm = (s) => String(s).toLowerCase().replace(/[_\-\s]/g, '');
/** Installed mod files whose name contains one of the mod ids (id "fabric_api" matches "fabric-api-0.141.jar"). */
function modFiles(ids, mods) {
  const out = [];
  for (const id of ids) {
    const n = norm(id);
    if (n.length < 3) continue;
    for (const f of mods) if (!out.includes(f) && !f.endsWith('.disabled') && norm(f).includes(n)) out.push(f);
  }
  return out;
}

const SYSTEM_IDS = new Set(['minecraft', 'java', 'fabricloader', 'fabric-loader', 'fabric', 'mixinextras']);

const F = {
  retry: { id: 'retry', run: 'ui', label: 'Try again' },
  settings: { id: 'goto', run: 'ui', args: { view: 'settings' }, label: 'Open Settings' },
  mods: { id: 'goto', run: 'ui', args: { view: 'mods' }, label: 'Open Mods' },
  nyx: { id: 'goto', run: 'ui', args: { view: 'nyx' }, label: 'Open NYX account' },
  repair: { id: 'repair-files', run: 'main', label: 'Re-download game files', hint: 'Deletes only the launcher\'s cached game files. Your worlds and mods are not touched.' },
  openCrash: { id: 'open-crash', run: 'main', label: 'Open crash report' },
  openFolder: { id: 'open-folder', run: 'main', label: 'Open game folder' },
  openData: { id: 'open-data', run: 'main', label: 'Open launcher data folder' },
  safeMods: { id: 'disable-extra-mods', run: 'main', label: 'Turn off all extra mods', hint: 'Keeps NYX COMBAT and Fabric API. Turn the others back on in Mods.' },
};
const f = (base, over) => ({ ...base, ...over });

// ---------- the rules (most specific first) ----------

const RULES = [
  // Java could not even be started
  (c) => {
    const h = hit(/spawn .*enoent|cannot run java|java(?:\.exe)? is not recognized|\bjava\b.*not found/i, c.msg);
    if (!h) return null;
    return { id: 'java-missing', title: 'Java could not be started', detail: h.line,
      explain: 'The launcher could not run the Java file set in Settings. Normally NYX Launcher downloads the right Java by itself, so the fix is to stop using a custom path.',
      fixes: [f(F.settings, { id: 'clear-java-path', run: 'main', args: undefined, label: 'Use the built-in Java', primary: true, hint: 'Clears the custom Java path in Settings.' }), F.retry] };
  },
  (c) => {
    const h = hit(/UnsupportedClassVersionError|class file version 6[0-9]|requires java (?:runtime )?(?:version )?2\d|compiled by a more recent version of the java runtime/i, c.full);
    if (!h) return null;
    return { id: 'java-version', title: 'Wrong Java version', detail: h.line,
      explain: 'Minecraft 1.21.11 needs Java 21 or newer. The Java in your Settings is too old.',
      fixes: [{ id: 'clear-java-path', run: 'main', label: 'Use the built-in Java 21', primary: true, hint: 'Clears the custom Java path in Settings.' }, F.retry] };
  },
  // memory
  (c) => {
    const h = hit(/could not reserve enough space|invalid (?:maximum|initial) heap size|error occurred during initialization of vm|there is insufficient memory/i, c.full);
    if (!h) return null;
    return { id: 'ram-too-high', title: 'Not enough free memory to start', detail: h.line,
      explain: 'The game asked Windows for more memory than is free right now. Lower the memory for this instance or close other programs.',
      fixes: [{ id: 'lower-ram', run: 'main', label: 'Lower the memory', primary: true, hint: 'Sets this instance to a safe amount for your PC.' }, { id: 'reset-jvm-args', run: 'main', label: 'Reset Java arguments' }, F.retry] };
  },
  (c) => {
    const h = hit(/OutOfMemoryError|java heap space|GC overhead limit exceeded|Out of Memory Error/i, c.full);
    if (!h) return null;
    return { id: 'ram-too-low', title: 'The game ran out of memory', detail: h.line,
      explain: 'Minecraft used all the memory it was given. Giving it more usually fixes this, especially with many mods or high render distance.',
      fixes: [{ id: 'raise-ram', run: 'main', label: 'Give the game more memory', primary: true, hint: 'Adds 2 GB, never more than 60% of your PC\'s RAM.' }, F.retry] };
  },
  (c) => {
    const h = hit(/unrecognized vm option|unrecognized option:|could not create the java virtual machine|improperly specified vm option/i, c.full);
    if (!h) return null;
    return { id: 'bad-jvm-args', title: 'Invalid Java arguments', detail: h.line,
      explain: 'One of the Java arguments in Settings is not understood by this Java version, so the game cannot start.',
      fixes: [{ id: 'reset-jvm-args', run: 'main', label: 'Reset Java arguments', primary: true, hint: 'Restores the launcher\'s recommended arguments.' }, F.settings, F.retry] };
  },
  // mods
  (c) => {
    const h = hit(/requires (?:any )?version[^\n]*? of ([a-z0-9_.-]+), which is missing|could not find required mod[^\n]*?([a-z0-9_.-]+)/i, c.full);
    if (!h) return null;
    const dep = (h.m[1] || h.m[2] || '').toLowerCase();
    if (/^fabric(-api)?$/.test(dep) || dep === 'fabric_api') {
      return { id: 'fabric-api-missing', title: 'Fabric API is missing', detail: h.line,
        explain: 'NYX COMBAT (and most Fabric mods) need Fabric API, but it is not installed in this instance.',
        fixes: [{ id: 'install-fabric-api', run: 'main', label: 'Install Fabric API', primary: true, hint: 'Downloads it from Modrinth.' }, F.retry] };
    }
    return { id: 'mod-dependency', title: `A mod needs "${dep}"`, detail: h.line,
      explain: `One of your mods requires another mod (${dep}) that is not installed. Install it, or turn off the mod that needs it.`,
      fixes: [{ id: 'search-mod', run: 'ui', args: { query: dep }, label: `Find ${dep} on Modrinth`, primary: true }, F.safeMods, F.mods] };
  },
  (c) => {
    const h = hit(/incompatible mod set|mod resolution failed|duplicate mod|share(?:s)? the (?:same )?mod id|conflicts? with|\bbreaks\b[^\n]*mod|wrong version|is incompatible with/i, c.full);
    if (!h) return null;
    const ids = [];
    for (const m of c.full.split('\n').filter((l) => /incompatible|conflict|breaks|duplicate|wrong version|replace/i.test(l)).join('\n').matchAll(/\(([a-z0-9_.-]{3,})\)/gi)) {
      const id = m[1].toLowerCase();
      if (!SYSTEM_IDS.has(id)) ids.push(id);
    }
    const files = modFiles([...new Set(ids)], c.mods).filter((x) => !/nyx/i.test(x)).slice(0, 3);
    return { id: 'mod-conflict', title: 'Two mods do not work together', detail: h.line,
      explain: files.length ? `Fabric refused to start because of a mod conflict. The mods involved look like: ${files.join(', ')}.` : 'Fabric refused to start because some installed mods are incompatible with each other or with Minecraft 1.21.11.',
      fixes: [...files.map((file, i) => ({ id: 'disable-mod', run: 'main', args: { file }, label: `Turn off ${file.replace(/\.jar$/, '')}`, primary: i === 0 })), F.safeMods, F.mods] };
  },
  (c) => {
    const h = hit(/mixin (?:apply|prepare|transformation)[^\n]*failed|MixinTransformerError|InvalidInjectionException|InjectionError|MixinApplyError/i, c.full);
    if (!h) return null;
    const ids = [...c.full.matchAll(/([a-z0-9_-]{3,})\.mixins?\.json/gi)].map((m) => m[1]).filter((x) => !SYSTEM_IDS.has(x.toLowerCase()));
    const files = modFiles([...new Set(ids)], c.mods).slice(0, 3);
    const perf = files.some((x) => /sodium|lithium/i.test(x)) || /sodium|lithium/i.test(h.line);
    return { id: 'mixin-failure', title: 'A mod failed to patch the game', detail: h.line,
      explain: files.length ? `A mod could not attach itself to Minecraft, usually because it clashes with another mod. Suspect: ${files.join(', ')}.` : 'A mod could not attach itself to Minecraft, usually because it clashes with another mod or targets a different Minecraft version.',
      fixes: [...files.filter((x) => !/nyx/i.test(x)).map((file, i) => ({ id: 'disable-mod', run: 'main', args: { file }, label: `Turn off ${file.replace(/\.jar$/, '')}`, primary: i === 0 })),
        ...(perf ? [{ id: 'disable-perf-mods', run: 'main', label: 'Turn off Sodium and Lithium for this instance' }] : []), F.safeMods, F.openCrash] };
  },
  // crash inside our own mod -> a broken config is the most common reason
  (c) => {
    if (!c.crash || !/dev\.nyxcombat/.test(c.crash.text)) return null;
    return { id: 'nyx-mod-crash', title: 'NYX COMBAT crashed', detail: c.crash.description || '',
      explain: 'The crash happened inside NYX COMBAT. A broken settings file is a common cause, so resetting the mod\'s settings is the quickest thing to try. Please share the report if it happens again.',
      fixes: [{ id: 'reset-mod-config', run: 'main', label: 'Reset NYX COMBAT settings', primary: true, hint: 'Your old file is kept as nyxcombat.json.bak.' }, F.openCrash, { id: 'copy-report', run: 'ui', label: 'Copy report' }] };
  },
  // graphics
  (c) => {
    const h = hit(/GLFW error|pixel format not accepted|failed to create (?:the )?glfw window|WGL: |opengl (?:error|context)|no opengl|GL_INVALID|could not (?:create|initialize) (?:the )?window|EXCEPTION_ACCESS_VIOLATION/i, c.full) || (c.exitCode === -1073741819 || c.exitCode === 3221225477 ? { line: 'Exit code 0xC0000005 (access violation)' } : null);
    if (!h) return null;
    return { id: 'graphics', title: 'Graphics driver problem', detail: h.line,
      explain: 'The game could not use your graphics card. Update the graphics driver (NVIDIA, AMD or Intel). On a laptop, make sure Java runs on the dedicated GPU. Turning off Sodium can also help on very old GPUs.',
      fixes: [{ id: 'disable-perf-mods', run: 'main', label: 'Turn off Sodium and Lithium', primary: true }, F.openCrash, F.retry] };
  },
  // damaged files
  (c) => {
    const h = hit(/SHA-(?:1|512) mismatch|invalid or corrupt jarfile|zip (?:end header|file is empty)|could not find or load main class|ClassNotFoundException: net\.minecraft|Unexpected end of JSON|Unexpected token .* in JSON|NoClassDefFoundError: net\/minecraft|incomplete (?:download|file)/i, c.full);
    if (!h) return null;
    return { id: 'corrupt-files', title: 'A downloaded game file is damaged', detail: h.line,
      explain: 'A file was interrupted while downloading or was changed by another program (often an antivirus). Downloading the game files again fixes this.',
      fixes: [{ ...F.repair, primary: true }, F.retry] };
  },
  // disk / permissions
  (c) => {
    const h = hit(/ENOSPC|no space left on device|not enough space on the disk/i, c.msg + '\n' + c.full);
    if (!h) return null;
    return { id: 'disk-full', title: 'The disk is full', detail: h.line,
      explain: 'There is no free space left on the drive that holds the launcher data. Free up a few GB (Minecraft needs about 1 GB, more with many mods) and try again.',
      fixes: [{ ...F.openData, primary: true }, F.retry] };
  },
  (c) => {
    const h = hit(/EACCES|EPERM|EBUSY|access is denied|permission denied|being used by another process/i, c.msg);
    if (!h) return null;
    return { id: 'permission', title: 'Windows blocked a file', detail: h.line,
      explain: 'A file in the launcher folder is locked or protected, usually by an antivirus or because the game is still running in the background. Close other Minecraft windows, add the NYX folder to your antivirus exceptions and try again.',
      fixes: [{ ...F.openData, primary: true }, F.retry] };
  },
  // network
  (c) => {
    const h = hit(/ENOTFOUND|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|fetch failed|getaddrinfo|cannot reach|network (?:error|request failed)|socket hang up|UND_ERR|certificate|unable to verify the first/i, c.msg);
    if (!h) return null;
    const nyxSide = /nyx server|supabase|functions\/v1/i.test(c.msg);
    const cert = /certificate|unable to verify/i.test(h.line);
    return { id: nyxSide ? 'nyx-server-unreachable' : 'network', title: nyxSide ? 'Cannot reach the NYX server' : 'No connection to the download servers', detail: h.line,
      explain: cert ? 'The secure connection was rejected. Check that your PC date and time are correct and that no proxy or antivirus is intercepting HTTPS.'
        : nyxSide ? 'The launcher could not contact the NYX server. Check your internet connection and try again in a minute.'
          : 'The launcher could not download from Mojang or Modrinth. Check your internet connection, VPN or firewall, then try again.',
      fixes: [{ ...F.retry, primary: true }] };
  },
  (c) => {
    const h = hit(/HTTP (429|5\d\d)\b/i, c.msg);
    if (!h) return null;
    const limited = h.m[1] === '429';
    return { id: limited ? 'rate-limited' : 'server-down', title: limited ? 'Too many requests' : 'The server is having problems', detail: h.line,
      explain: limited ? 'The download server asked the launcher to slow down. Wait a minute and try again.' : 'The server answered with an error. This is not caused by your PC. Wait a few minutes and try again.',
      fixes: [{ ...F.retry, primary: true }] };
  },
  // account
  (c) => {
    const h = hit(/invalid session|failed to verify username|not authenticated|xsts|xbox|no minecraft profile|does not own minecraft|(?:access )?token[^\n]*(?:expired|invalid)|HTTP 401|sign in (?:again|first)|select a microsoft account/i, c.msg);
    if (!h) return null;
    const nyx = /nyx account|NYX/.test(c.msg) && !/minecraft profile|xbox|xsts/i.test(c.msg);
    return { id: nyx ? 'nyx-signed-out' : 'auth', title: nyx ? 'Sign in to your NYX account' : 'Sign in to Minecraft again', detail: h.line,
      explain: nyx ? 'Your NYX session expired or you are not signed in.' : 'Your Microsoft sign-in expired, or the account has no Minecraft Java Edition. Add the account again in Settings.',
      fixes: [{ ...(nyx ? F.nyx : F.settings), primary: true }, F.retry] };
  },
  // game exited with an error and we only know the crash report / exit code
  (c) => {
    if (!c.crash) return null;
    return { id: 'game-crash', title: 'Minecraft crashed', detail: c.crash.description || c.crash.name,
      explain: 'The game wrote a crash report. If you added mods recently, turning them off is the fastest way to find the one that causes it.',
      fixes: [{ ...F.safeMods, primary: true }, F.openCrash, { ...F.repair }, { id: 'copy-report', run: 'ui', label: 'Copy report' }] };
  },
  (c) => {
    if (c.exitCode == null || c.exitCode === 0) return null;
    return { id: 'game-exit', title: 'The game closed unexpectedly', detail: `Exit code ${c.exitCode}`,
      explain: 'Minecraft stopped without a crash report. The log from the game usually shows why.',
      fixes: [{ ...F.safeMods, primary: true }, F.openFolder, { id: 'copy-report', run: 'ui', label: 'Copy report' }] };
  },
];

/**
 * input: { message, code, exitCode, log: string[], crash: {...}|null, latest: string, mods: string[] (file names) }
 * Returns { id, title, explain, detail, known, fixes }.  Never throws.
 */
function diagnose(input = {}) {
  const msg = String(input.message || '');
  const log = Array.isArray(input.log) ? input.log.slice(-300).join('\n') : '';
  const crash = input.crash || null;
  const ctx = {
    msg,
    full: [msg, crash ? crash.text : '', input.latest || '', log].join('\n'),
    exitCode: typeof input.exitCode === 'number' ? input.exitCode : null,
    crash,
    mods: Array.isArray(input.mods) ? input.mods : [],
  };
  for (const rule of RULES) {
    try {
      const r = rule(ctx);
      if (r) return { ...r, detail: redact(r.detail || ''), known: true, fixes: dedupe(r.fixes) };
    } catch { /* a broken rule must never hide the error */ }
  }
  return {
    id: 'unknown', known: false, title: 'Something went wrong',
    detail: redact(msg).slice(0, 220),
    explain: 'The launcher could not tell exactly what is wrong. Re-downloading the game files fixes many unknown problems; otherwise copy the report and send it to the NYX team.',
    fixes: [{ ...F.retry, primary: true }, F.repair, { id: 'copy-report', run: 'ui', label: 'Copy report' }],
  };
}

function dedupe(list) {
  const seen = new Set();
  return (list || []).filter((x) => {
    const k = x.id + JSON.stringify(x.args || {});
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Plain-text report the user can paste into a chat/issue. Secrets are removed. */
function buildReport({ diagnosis, system = {}, instance = {}, mods = [], log = [] }) {
  const lines = [
    'NYX Launcher problem report',
    `Launcher: ${system.version || '?'}   OS: ${system.platform || '?'}   RAM: ${system.totalMemMB || '?'} MB`,
    `Instance: ${instance.name || '?'}   Minecraft: ${instance.mcVersion || '?'}   Game RAM: ${instance.ramMax || 'default'}`,
    `Diagnosis: ${diagnosis.id} - ${diagnosis.title}`,
    diagnosis.detail ? `Detail: ${diagnosis.detail}` : '',
    `Mods (${mods.length}): ${mods.join(', ') || 'none'}`,
    '', '--- last log lines ---', ...log.slice(-80),
  ];
  return redact(lines.filter((l) => l !== '').join('\n'));
}

module.exports = { diagnose, buildReport, redact, readCrash, readLatestLog, modFiles, RULES };
