'use strict';
// Can this instance join this server? Pure logic (tested). The server entry comes from the NYX backend (name, address,
// Minecraft version, loader, required mods); the live facts (online, version the server reports) come from a real ping.

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const VERSION_RE = /\b1\.\d{1,2}(?:\.\d{1,2})?\b/g;

/** Versions named in a server's status ("Paper 1.21.11", "1.8-1.21.x", ...). Ranges and wildcards mean "unknown". */
function reportedVersions(name) {
  const s = String(name || '');
  if (!s || /1\.\d+(?:\.\d+)?\s*[-–]\s*1\.\d+|\.x\b|\bx\b/i.test(s)) return null; // a range / proxy: do not guess
  return s.match(VERSION_RE);
}

/**
 * server:   { name, address, version, loader, mods[] }
 * instance: { name, mcVersion }
 * mods:     [{ file, enabled }]  installed mods of the instance
 * ping:     result of servers.ping() or null when not measured yet
 * Returns { ok, problems: [{ code, text, blocking }] } - ok is false only when something blocks joining.
 */
function check(server, instance, mods, ping) {
  const problems = [];
  if (!server || !instance) return { ok: false, problems: [{ code: 'missing', text: 'Pick a server and an instance first.', blocking: true }] };
  if (instance.mcVersion !== server.version) {
    problems.push({ code: 'version', text: `${server.name} needs Minecraft ${server.version}, but "${instance.name}" is ${instance.mcVersion}.`, blocking: true });
  }
  if (!['fabric', 'vanilla'].includes(server.loader)) {
    problems.push({ code: 'loader', text: `NYX Launcher runs Fabric; this server asks for ${server.loader}.`, blocking: true });
  }
  const enabled = (mods || []).filter((m) => m.enabled).map((m) => norm(m.file));
  const missing = (server.mods || []).filter((slug) => !enabled.some((f) => f.includes(norm(slug))));
  if (missing.length) problems.push({ code: 'mods', missing, text: `Missing mods: ${missing.join(', ')}.`, blocking: true });
  if (ping) {
    if (!ping.online) {
      problems.push({ code: 'offline', text: `${server.name} did not answer (${ping.error || 'offline'}).`, blocking: true });
    } else {
      const v = reportedVersions(ping.version);
      if (v && !v.includes(instance.mcVersion)) {
        problems.push({ code: 'server_version', text: `The server reports ${ping.version}, which does not include Minecraft ${instance.mcVersion}.`, blocking: true });
      }
    }
  }
  return { ok: !problems.some((p) => p.blocking), problems };
}

module.exports = { check, reportedVersions, norm };
