'use strict';
// Decides WHAT Discord shows. Pure function of the launcher's state, so it is easy to test.
const DOWNLOAD_URL = 'https://nyxlauncher.gt.tc/download.html';
const LARGE = 'nyx_logo';          // Rich Presence art asset key (upload assets/icon_512.png under this name in the Discord Developer Portal)

const clip = (s, n = 60) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

/**
 * in: { enabled, game: null | { phase: 'preparing'|'running', since(ms), instanceName, mcVersion }, party: null | { size, max },
 *       activity (what the game reports, e.g. a server name), view (launcher page), nyxName }
 * out: a Discord activity object, or null to clear the presence
 */
function build(i) {
  if (!i || i.enabled === false) return null;
  const base = { assets: { large_image: LARGE, large_text: 'NYX COMBAT' }, buttons: [{ label: 'Get NYX Launcher', url: DOWNLOAD_URL }] };
  const party = i.party && i.party.size > 0 ? { size: [Math.min(i.party.size, i.party.max || i.party.size), i.party.max || i.party.size] } : null;
  if (i.game && i.game.phase === 'preparing') {
    return { ...base, details: clip('Launching Minecraft ' + (i.game.mcVersion || '')), state: clip(i.game.instanceName || 'NYX COMBAT'), timestamps: { start: i.game.since } };
  }
  if (i.game && i.game.phase === 'running') {
    const act = clip(i.activity);
    const where = act && act !== 'Singleplayer' ? 'Playing on ' + act : act === 'Singleplayer' ? 'Singleplayer' : 'In game';
    return { ...base, details: clip(where), state: clip(party ? 'In a party' : (i.game.instanceName || 'NYX COMBAT') + ' - Minecraft ' + (i.game.mcVersion || '')), timestamps: { start: i.game.since }, ...(party ? { party } : {}) };
  }
  const views = { home: 'On the home screen', instances: 'Managing instances', mods: 'Browsing mods', servers: 'Picking a server', nyx: 'Checking the NYX account', settings: 'Tweaking settings', event: 'Looking at the Winter Event' };
  return { ...base, details: 'In NYX Launcher', state: views[i.view] || 'Getting ready to play', ...(party ? { party } : {}) };
}

module.exports = { build, DOWNLOAD_URL, LARGE };
