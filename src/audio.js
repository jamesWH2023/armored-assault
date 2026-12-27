/**
 * iPhone Safari-safe Web Audio API manager using the original CC0 synthesized weapon SFX.
 * Unlocks AudioContext cleanly on the first user tap/touchstart.
 */
const SOUND_LIST = [
  'tank_120mm_shot',
  'autocannon_burst',
  'ricochet_ping',
  'impact_armor_penetration',
  'impact_ground_he',
  'building_hit_collapse',
  'ramming_gate_collapse',
  'battlefield_ambience',
];

export class SoundManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.buffers = new Map();
    this.rawBuffers = new Map();
    this.muted = false;
    this.ambienceNode = null;
    this.ambienceGain = null;
    this.unlocked = false;
    this.preloadPromise = this._preloadRaw();
  }

  async _preloadRaw() {
    await Promise.all(
      SOUND_LIST.map(async (key) => {
        try {
          const res = await fetch(`./assets/audio/${key}.mp3`);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          this.rawBuffers.set(key, arr);
        } catch {
          // Ignore individual audio fetch failures
        }
      }),
    );
  }

  async unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      try {
        await Promise.race([
          this.ctx.resume(),
          new Promise((r) => setTimeout(r, 350)),
        ]);
      } catch {
        return;
      }
    }
    if (!this.unlocked) {
      // Play a 1-sample silent buffer to satisfy strict iOS Safari audio unlock
      try {
        const silent = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // Ignore
      }
      this.unlocked = true;
      await this.preloadPromise;
      await this._decodeAll();
    }
  }

  async _decodeAll() {
    if (!this.ctx) return;
    await Promise.all(
      Array.from(this.rawBuffers.entries()).map(async ([key, arr]) => {
        if (this.buffers.has(key)) return;
        try {
          const decoded = await this.ctx.decodeAudioData(arr.slice(0));
          this.buffers.set(key, decoded);
        } catch {
          // Ignore decode errors
        }
      }),
    );
  }

  startAmbience() {
    if (!this.ctx || !this.unlocked || this.ambienceNode) return;
    const buf = this.buffers.get('battlefield_ambience');
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.22;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(0);
    this.ambienceNode = src;
    this.ambienceGain = gain;
  }

  stopAmbience() {
    if (this.ambienceNode) {
      try {
        this.ambienceNode.stop();
      } catch {
        // Ignore
      }
      this.ambienceNode = null;
      this.ambienceGain = null;
    }
  }

  setEngineIntensity(speedRatio) {
    if (!this.ambienceNode || !this.ctx || !this.ambienceGain) return;
    const r = Math.min(1, Math.max(0, speedRatio));
    this.ambienceNode.playbackRate.setTargetAtTime(0.94 + r * 0.24, this.ctx.currentTime, 0.15);
    this.ambienceGain.gain.setTargetAtTime(0.18 + r * 0.14, this.ctx.currentTime, 0.15);
  }

  play(key, { volume = 1.0, rate = 1.0, distance = 0 } = {}) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const buf = this.buffers.get(key);
    if (!buf) return;

    const atten = distance > 0 ? Math.max(0.08, 1 / (1 + distance * 0.014)) : 1.0;
    const finalVol = Math.min(1.2, volume * atten);
    if (finalVol < 0.03) return;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const gain = this.ctx.createGain();
    gain.gain.value = finalVol;
    src.connect(gain);
    gain.connect(this.masterGain);
    src.start(0);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Procedural stereo Doppler jet-engine flyby roar (zero extra audio files needed!).
   */
  playJetFlyby() {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const dur = 4.2;

    // White-noise jet turbine source
    const bufLen = Math.floor(this.ctx.sampleRate * dur);
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

    const src = this.ctx.createBufferSource();
    src.buffer = noiseBuf;

    // Bandpass filter sweeping down for realistic Doppler jet pass!
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(980, now);
    bp.frequency.exponentialRampToValueAtTime(620, now + 1.6);
    bp.frequency.exponentialRampToValueAtTime(165, now + dur);

    // Low turbine rumble layer
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + dur);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.55, now + 1.55);
    gain.gain.linearRampToValueAtTime(0.42, now + 2.3);
    gain.gain.exponentialRampToValueAtTime(0.008, now + dur);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.01, now);
    oscGain.gain.linearRampToValueAtTime(0.14, now + 1.55);
    oscGain.gain.exponentialRampToValueAtTime(0.005, now + dur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);

    osc.connect(lp);
    lp.connect(oscGain);
    oscGain.connect(this.masterGain);

    src.start(now);
    osc.start(now);
    src.stop(now + dur);
    osc.stop(now + dur);
  }

  /**
   * Classic descending falling-bomb whistle right before impact!
   */
  playBombWhistle(delaySec = 0) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delaySec;
    const dur = 0.72;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180 + Math.random() * 140, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + dur);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.002, now);
    gain.gain.linearRampToValueAtTime(0.11, now + dur * 0.65);
    gain.gain.exponentialRampToValueAtTime(0.002, now + dur);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur);
  }
}
