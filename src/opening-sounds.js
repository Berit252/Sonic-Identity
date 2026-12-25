// These one-shots belong to the selector. Keep them out of the tower's
// recording layers and analyser, and release the player after the last tap.
const base = (import.meta.env?.BASE_URL ?? './') + 'intro/';

export class OpeningSounds {
  constructor() {
    this.step = 0;
    this.serial = 0;
    this.clips = {};
    for (const name of ['glaze', 'slide', 'seat']) {
      this.clips[name] = fetch(base + name + '.wav', { priority: 'low' })
        .then((r) => r.ok ? r.arrayBuffer() : null)
        .catch(() => null);
    }
  }

  // Call synchronously on the first key or button, before awaiting a finish.
  unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!this.ctx) {
        const ctx = (this.ctx = new Audio({ latencyHint: 'interactive' }));
        for (const name of Object.keys(this.clips)) {
          this.clips[name] = this.clips[name]
            .then((bytes) => bytes && ctx.decodeAudioData(bytes))
            .catch(() => null);
        }
      }
      if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    } catch {
      // Sound output may be unavailable. Keep the visual interaction active.
    }
  }

  async play(name, volume = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const ticket = ++this.serial;
    const buffer = await this.clips[name];
    if (this.serial !== ticket) return;
    if (!buffer || ctx.state === 'closed') {
      if (name === 'seat') this.close();
      return;
    }
    const now = ctx.currentTime;
    if (this.current) {
      this.current.gain.setTargetAtTime(0, now, 0.008);
      this.current.source.stop(now + 0.045);
    }
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = buffer;
    level.gain.value = volume;
    source.connect(level);
    if (name === 'glaze' && ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(0.58, now);
      pan.pan.linearRampToValueAtTime(-0.58, now + buffer.duration);
      level.connect(pan).connect(ctx.destination);
    } else level.connect(ctx.destination);
    this.current = { source, gain: level.gain };
    source.onended = () => {
      source.disconnect();
      level.disconnect();
      if (this.current?.source === source) this.current = null;
      if (name === 'seat') this.close();
    };
    source.start();
  }

  // Use the actual slot travel, including slow frames and reduced motion.
  follow(slide) {
    if (this.step === 2) return;
    if (slide >= 0.995) {
      this.step = 2;
      this.play('seat');
    } else if (this.step === 0 && slide > 0) {
      this.step = 1;
      this.play('slide');
    }
  }

  close() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.clips = {};
  }
}
