'use strict';
// Runs the party voice chat for the game. The game's lobby sends commands through the launcher bridge (join / leave / mute /
// deafen); this controller executes them with the WebRTC client in voice.js and reports the state back, so the in-game lobby
// can show who is speaking. The launcher shows a small pill while voice is on.
const VoiceCtl = (() => {
  let voice = null, timer = null, speaking = new Set(), partyOk = false;
  const call = (m, p, b) => window.api.social.call(m, p, b);

  function report() {
    const st = voice ? voice.state() : { joined: false, muted: false, deafened: false, peers: [] };
    window.api.voice.report({ ...st, speaking: [...speaking], party: partyOk }).catch(() => {});
    renderPill(st);
  }

  function renderPill(st) {
    const slot = document.getElementById('voice-slot');
    if (!slot) return;
    if (!st.joined) return slot.replaceChildren();
    const btn = (text, title, on, fn) => { const b = document.createElement('button'); b.className = 'voice-btn' + (on ? ' on' : ''); b.title = title; b.textContent = text; b.onclick = fn; return b; };
    const pill = document.createElement('div'); pill.className = 'voice-pill';
    const dot = document.createElement('span'); dot.className = 'vdot' + (speaking.size ? ' talk' : '');
    const label = document.createElement('span'); label.textContent = `Party voice · ${st.peers.filter((p) => p.state === 'connected').length + 1}`;
    pill.append(dot, label,
      btn(st.muted ? 'Unmute' : 'Mute', st.muted ? 'Unmute microphone' : 'Mute microphone', st.muted, () => command(st.muted ? 'unmute' : 'mute')),
      btn(st.deafened ? 'Undeafen' : 'Deafen', 'Stop hearing the party', st.deafened, () => command(st.deafened ? 'undeafen' : 'deafen')),
      btn('Leave', 'Leave voice', false, () => command('leave')));
    slot.replaceChildren(pill);
  }

  async function join() {
    if (voice) return;
    const s = await call('GET', '/social');
    if (!s.party) throw new Error('Join a party first, then start voice.');
    voice = new Voice({
      call, myId: s.me.id,
      onSpeaking: (id, on) => { if (on) speaking.add(id); else speaking.delete(id); report(); },
      onState: report,
    });
    try { await voice.join(s.party.members.map((m) => m.id)); } catch (e) { voice = null; throw e; }
    partyOk = true;
    timer = setInterval(track, 3000);
    report();
  }

  async function track() { // keeps the voice group equal to the party; leaves when the party is gone
    try {
      const s = await call('GET', '/social');
      if (!s.party) return leave();
      voice.setMembers(s.party.members.map((m) => m.id));
    } catch { /* network hiccup: try again next time */ }
  }

  async function leave() {
    clearInterval(timer); timer = null;
    if (voice) await voice.leave();
    voice = null; speaking.clear(); partyOk = false;
    report();
  }

  async function command(action) {
    try {
      if (action === 'join') await join();
      else if (action === 'leave') await leave();
      else if (voice) {
        if (action === 'mute' || action === 'unmute') voice.setMuted(action === 'mute');
        if (action === 'deafen' || action === 'undeafen') voice.setDeafened(action === 'deafen');
      }
    } catch (e) { if (typeof toast === 'function') toast(e.message || String(e), 'error'); }
    report();
  }

  return { init() { window.api.onVoiceCommand(command); report(); }, command, join, leave, get voice() { return voice; } };
})();
