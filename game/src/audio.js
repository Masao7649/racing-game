// audio.js — synthesised WebAudio sound: no audio files.
// An engine hum (a sawtooth whose pitch follows speed, through a low-pass
// filter) and a filtered noise loop for tyre skids. Everything starts on the
// first user gesture; nothing is created before then, so headless screenshots
// and the title screen stay silent.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let skidGain = null;
  let masterGain = null;
  let muted = false;

  /** Create the graph. Call from a user gesture (Enter / click). */
  function ensure() {
    if (ctx) return;
    if (typeof window === 'undefined' || !window.AudioContext) return;
    try {
      ctx = new window.AudioContext();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : 1;
      masterGain.connect(ctx.destination);

      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 60;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(masterGain);
      engineOsc.start();

      // Looping white noise for skids, band-passed to a hiss.
      const noiseLength = ctx.sampleRate;
      const noiseBuffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < noiseLength; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;
      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1100;
      skidFilter.Q.value = 0.8;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      noise.connect(skidFilter);
      skidFilter.connect(skidGain);
      skidGain.connect(masterGain);
      noise.start();
    } catch {
      ctx = null;
    }
  }

  /** Per-frame sound update: speedRatio 0..1, drifting flag, racing flag. */
  function update(speedRatio, drifting, active) {
    if (!ctx || !engineOsc || !engineGain || !skidGain) return;
    const t = ctx.currentTime;
    engineOsc.frequency.setTargetAtTime(55 + speedRatio * 190, t, 0.08);
    engineGain.gain.setTargetAtTime(active ? 0.045 + speedRatio * 0.05 : 0, t, 0.1);
    skidGain.gain.setTargetAtTime(drifting && active ? 0.05 : 0, t, 0.05);
  }

  function setMuted(value) {
    muted = value;
    if (masterGain && ctx) masterGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02);
  }

  function isMuted() {
    return muted;
  }

  return { ensure, update, setMuted, isMuted };
}
