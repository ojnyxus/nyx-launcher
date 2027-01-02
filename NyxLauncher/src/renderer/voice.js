'use strict';
// Party voice chat: WebRTC, one connection per party member (a mesh - fine for 2-8 people). Audio goes straight between the
// players; the NYX server only passes the small signalling messages (hello / offer / answer / ice / bye) and never sees audio.
// Who offers: the member with the smaller account id answers a "hello" with an offer, so two people never offer at once.
class Voice {
  /**
   * opts.call(method, path, body) -> Promise   gateway to the social API
   * opts.myId                                  my account id
   * opts.onSpeaking(id, bool) / opts.onState(state)   callbacks for the UI
   */
  constructor(opts) {
    this.o = opts;
    this.myId = opts.myId;
    this.peers = new Map();       // id -> { pc, audio, analyser, pending[], haveRemote }
    this.members = new Set();
    this.active = false; this.muted = false; this.deafened = false;
    this.stream = null; this.ctx = null; this.timer = null; this.meter = null;
    this.level = new Map();       // id -> smoothed level 0..1
    this.speaking = new Map();
  }

  get joined() { return this.active; }

  async join(memberIds) {
    if (this.active) return;
    const cfg = await this.o.call('GET', '/voice/config');
    this.iceServers = cfg.iceServers || [];
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (e) {
      throw new Error(e && e.name === 'NotAllowedError' ? 'Microphone access was denied.' : 'No microphone found.');
    }
    this.active = true;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this._watch('me', this.stream);
    this.applyMute();
    this.setMembers(memberIds);
    this.timer = setInterval(() => this._poll().catch(() => {}), 900);
    this.meter = setInterval(() => this._levels(), 120);
    this.o.onState && this.o.onState(this.state());
    for (const id of this.members) await this._signal(id, 'hello', {});
  }

  /** Called whenever the party changes: new members get a hello, people who left are disconnected. */
  setMembers(ids) {
    const next = new Set(ids.filter((id) => id !== this.myId));
    for (const id of [...this.peers.keys()]) if (!next.has(id)) this._close(id);
    const added = [...next].filter((id) => !this.members.has(id));
    this.members = next;
    if (this.active) for (const id of added) this._signal(id, 'hello', {}).catch(() => {});
  }

  _signal(to, kind, payload) { return this.o.call('POST', '/voice/signal', { to, kind, payload }); }

  async _poll() {
    if (!this.active) return;
    const { signals } = await this.o.call('POST', '/voice/poll', {});
    for (const s of signals) { try { await this._handle(s); } catch { /* one bad signal never stops the rest */ } }
  }

  _peer(id) {
    let p = this.peers.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    p = { pc, audio: null, pending: [], haveRemote: false, id };
    this.peers.set(id, p);
    for (const t of this.stream.getTracks()) pc.addTrack(t, this.stream);
    pc.onicecandidate = (e) => { if (e.candidate) this._signal(id, 'ice', { candidate: e.candidate.toJSON() }).catch(() => {}); };
    pc.ontrack = (e) => {
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (!p.audio) { p.audio = new Audio(); p.audio.autoplay = true; p.audio.srcObject = stream; p.audio.muted = this.deafened; p.audio.play().catch(() => {}); this._watch(id, stream); }
    };
    pc.onconnectionstatechange = () => {
      this.o.onState && this.o.onState(this.state());
      if (pc.connectionState === 'failed' && this.active && this.peers.get(id) === p) { this._close(id); setTimeout(() => { if (this.active && this.members.has(id)) this._signal(id, 'hello', {}).catch(() => {}); }, 1500); }
    };
    return p;
  }

  async _handle({ from, kind, payload }) {
    if (!this.members.has(from)) return; // only people in my party
    if (kind === 'hello') {
      const p = this._peer(from);
      if (this.myId < from && p.pc.signalingState === 'stable' && !p.pc.remoteDescription) await this._offer(from, p);
    } else if (kind === 'offer') {
      const p = this._peer(from);
      await p.pc.setRemoteDescription(payload); p.haveRemote = true;
      for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
      const answer = await p.pc.createAnswer(); await p.pc.setLocalDescription(answer);
      await this._signal(from, 'answer', { type: answer.type, sdp: answer.sdp });
    } else if (kind === 'answer') {
      const p = this.peers.get(from); if (!p) return;
      await p.pc.setRemoteDescription(payload); p.haveRemote = true;
      for (const c of p.pending.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
    } else if (kind === 'ice') {
      const p = this._peer(from);
      if (p.haveRemote) await p.pc.addIceCandidate(payload.candidate).catch(() => {}); else p.pending.push(payload.candidate);
    } else if (kind === 'bye') {
      this._close(from);
    }
  }

  async _offer(id, p) {
    const offer = await p.pc.createOffer(); await p.pc.setLocalDescription(offer);
    await this._signal(id, 'offer', { type: offer.type, sdp: offer.sdp });
  }

  _close(id) {
    const p = this.peers.get(id); if (!p) return;
    this.peers.delete(id);
    try { p.pc.close(); } catch { /* already closed */ }
    if (p.audio) { p.audio.srcObject = null; p.audio = null; }
    const w = this.watchers && this.watchers.get(id); if (w) { try { w.src.disconnect(); } catch { /* ignore */ } this.watchers.delete(id); }
    this.level.delete(id); this._setSpeaking(id, false);
    this.o.onState && this.o.onState(this.state());
  }

  /** Level meter for one audio stream (my microphone or a remote player). */
  _watch(id, stream) {
    this.watchers = this.watchers || new Map();
    const src = this.ctx.createMediaStreamSource(stream);
    const an = this.ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
    this.watchers.set(id, { src, an, buf: new Uint8Array(an.fftSize) });
  }

  _levels() {
    if (!this.watchers) return;
    for (const [id, w] of this.watchers) {
      w.an.getByteTimeDomainData(w.buf);
      let sum = 0; for (const b of w.buf) { const x = (b - 128) / 128; sum += x * x; }
      const rms = Math.sqrt(sum / w.buf.length);
      const prev = this.level.get(id) || 0; const lvl = prev * 0.6 + rms * 0.4;
      this.level.set(id, lvl);
      this._setSpeaking(id === 'me' ? this.myId : id, lvl > 0.02 && !(id === 'me' && this.muted));
    }
  }

  _setSpeaking(id, on) {
    if (this.speaking.get(id) === on) return;
    this.speaking.set(id, on); this.o.onSpeaking && this.o.onSpeaking(id, on);
  }

  applyMute() { if (this.stream) for (const t of this.stream.getAudioTracks()) t.enabled = !(this.muted || this.deafened); }
  setMuted(v) { this.muted = !!v; this.applyMute(); this.o.onState && this.o.onState(this.state()); }
  setDeafened(v) { // deafen = you hear nobody (and, as in most chat apps, nobody hears you)
    this.deafened = !!v; this.applyMute();
    for (const p of this.peers.values()) if (p.audio) p.audio.muted = this.deafened;
    this.o.onState && this.o.onState(this.state());
  }

  state() {
    return { joined: this.active, muted: this.muted, deafened: this.deafened,
      peers: [...this.peers.values()].map((p) => ({ id: p.id, state: p.pc.connectionState })) };
  }

  async leave() {
    if (!this.active) return;
    this.active = false;
    clearInterval(this.timer); clearInterval(this.meter);
    for (const id of [...this.peers.keys()]) { this._signal(id, 'bye', {}).catch(() => {}); this._close(id); }
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.ctx) await this.ctx.close().catch(() => {});
    this.ctx = null; this.watchers = new Map();
    for (const id of [...this.speaking.keys()]) this._setSpeaking(id, false);
    this.o.onState && this.o.onState(this.state());
  }
}
if (typeof module !== 'undefined') module.exports = Voice;
