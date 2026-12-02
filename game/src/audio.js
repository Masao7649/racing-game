// audio.js — synthesised engine hum and skid, no audio files.
//
// Two detuned sawtooth oscillators through a low-pass filter make the engine;
// pitch and filter follow speed. A looped noise buffer through a band-pass
// filter makes tyre scrub while drifting. Everything starts on the first user
// gesture (browsers block audio before that) and M toggles mute.

export function makeAudio() {
  return {
    ctx: null,
    engine: null,
    engineGain: null,
    skidGain: null,
    muted: false,
    started: false,

    start() {
      if (this.started) return;
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        // Engine: two saws, one an octave up, into a low-pass.
        this.engineGain = this.ctx.createGain();
        this.engineGain.gain.value = 0.0;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 700;
        filter.Q.value = 2;
        this.engineFilter = filter;
        this.engine = this.ctx.createOscillator();
        this.engine.type = 'sawtooth';
        this.engine.frequency.value = 70;
        const osc2 = this.ctx.createOscillator();
        osc2.type = 'sawtooth';
        osc2.frequency.value = 140;
        this.engine2 = osc2;
        const g2 = this.ctx.createGain();
        g2.gain.value = 0.4;
        this.engine.connect(filter);
        osc2.connect(g2);
        g2.connect(filter);
        filter.connect(this.engineGain);
        this.engineGain.connect(this.ctx.destination);
        this.engine.start();
        osc2.start();
        // Skid: white noise through a band-pass.
        const len = this.ctx.sampleRate * 1;
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
        const noise = this.ctx.createBufferSource();
        noise.buffer = buf;
        noise.loop = true;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 900;
        bp.Q.value = 1.2;
        this.skidGain = this.ctx.createGain();
        this.skidGain.gain.value = 0;
        noise.connect(bp);
        bp.connect(this.skidGain);
        this.skidGain.connect(this.ctx.destination);
        noise.start();
        this.started = true;
      } catch {
        // No audio on this browser: the game plays silent.
        this.ctx = null;
      }
    },

    /** Call every frame with the player car's speed and drift state. */
    update(speed, drifting, racing) {
      if (!this.ctx || this.muted) {
        if (this.engineGain) this.engineGain.gain.value = 0;
        if (this.skidGain) this.skidGain.gain.value = 0;
        return;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      const t = this.ctx.currentTime;
      const norm = Math.min(1, Math.abs(speed) / 210);
      const vol = racing ? 0.05 + norm * 0.06 : 0.0;
      this.engineGain.gain.setTargetAtTime(vol, t, 0.08);
      const freq = 55 + norm * 165;
      this.engine.frequency.setTargetAtTime(freq, t, 0.08);
      this.engine2.frequency.setTargetAtTime(freq * 2.02, t, 0.08);
      this.engineFilter.frequency.setTargetAtTime(500 + norm * 1800, t, 0.1);
      this.skidGain.gain.setTargetAtTime(drifting && racing ? 0.12 : 0, t, 0.05);
    },

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    },
  };
}
