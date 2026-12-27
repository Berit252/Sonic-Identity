import { MAX_AUDIO_SECONDS } from './audio-analysis.js';
import { MixMeter } from './live-weave.js';
import { original, mixGains } from './layers.js';

const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const BASE = import.meta.env?.BASE_URL ?? './';

// There is no clock quantisation or pitch control. Move between a full take,
// a syllable held in a loop, and the same tape running backwards.
export function playbackAt(x, y) {
  const pan = clamp(x, -1, 1);
  if (y < -0.34) return { pan, mode: 'reverse' };
  if (y > 0.34) {
    const periods = [0.62, 0.47, 0.34, 0.245, 0.17, 0.116, 0.082];
    const i = Math.min(periods.length - 1, Math.floor((y - 0.34) * 11));
    return { pan, mode: 'repeat', seconds: periods[i] };
  }
  return { pan, mode: 'straight' };
}

// Pick one continuous scene. A sustained sound and a transient both count,
// so a solitary microphone knock is less attractive than a full street.
export function chooseWindow(samples, rate, seconds = MAX_AUDIO_SECONDS) {
  const size = Math.min(samples.length, Math.round(seconds * rate));
  const hop = Math.max(1, Math.round(rate * 0.25));
  if (size === samples.length) return { start: 0, size };
  const frames = Math.max(1, Math.floor(size / hop));
  const scores = new Float64Array(frames);
  let total = 0,
    best = -1,
    start = 0,
    prev = 0;
  for (let j = 0; (j + 1) * hop <= samples.length; j++) {
    let sum = 0;
    for (let k = j * hop; k < (j + 1) * hop; k += 4) sum += samples[k] ** 2;
    const volume = Math.log1p(140 * Math.sqrt((sum * 4) / hop));
    const score = volume + 0.55 * Math.abs(volume - prev);
    total += score - scores[j % frames];
    scores[j % frames] = score;
    prev = volume;
    if (j + 1 >= frames && total > best) {
      start = Math.min(samples.length - size, (j + 1 - frames) * hop);
      best = total;
    }
  }
  return { start, size };
}

function softenEnds(pcm, rate) {
  const n = Math.min(Math.round(0.007 * rate), Math.floor(pcm.length / 5));
  for (let i = 0; i < n; i++) {
    pcm[i] *= i / n;
    pcm[pcm.length - i - 1] *= i / n;
  }
}

function prepareSource(ctx, voice, effect) {
  const original = voice.buffer;
  const sr = original.sampleRate;
  const data = original.getChannelData(0);
  if (effect.mode === 'straight') return original;
  if (effect.mode === 'reverse') {
    if (!voice.backwards) {
      voice.backwards = ctx.createBuffer(1, data.length, sr);
      voice.backwards.copyToChannel(data.slice().reverse(), 0);
    }
    return voice.backwards;
  }
  const count = Math.min(data.length, Math.round(sr * effect.seconds));
  const slice = ctx.createBuffer(1, count, sr);
  const pcm = slice.getChannelData(0);
  const i = Math.min(data.length - count, voice.anchor);
  pcm.set(data.subarray(i, i + count));
  softenEnds(pcm, sr);
  return slice;
}

function releaseSource(node, now) {
  if (!node) return;
  node.fader.gain.setTargetAtTime(0, now, 0.013);
  node.player.stop(now + 0.08);
}

export class FieldAudio {
  constructor(onError) {
    this.voices = new Map();
    this.cache = new Map();
    this.onError = onError;
  }

  unlock() {
    if (!this.ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      const ctx = (this.ctx = new Audio());
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 7;
      limiter.ratio.value = 10;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.18;
      this.master = ctx.createGain();
      this.master.gain.value = 0.86;
      this.master.connect(limiter).connect(ctx.destination);
      this.meter = new MixMeter(ctx, limiter);
      this.tower = ctx.createGain();
      this.tower.connect(this.master);
    }
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      this.ctx.resume().catch((error) => console.warn('Audio resume', error));
    }
  }

  quietTower(quiet) {
    if (this.tower) this.tower.gain.setTargetAtTime(quiet ? 0 : 1, this.ctx.currentTime, 0.012);
  }

  stopPreview() {
    if (!this.preview) return;
    this.preview.onended = null;
    this.preview.stop();
    this.preview.disconnect();
    this.preview = null;
    this.quietTower(false);
  }

  audition(buffer, onEnd) {
    this.stopPreview();
    this.quietTower(true);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    this.preview = source;
    source.onended = () => {
      if (this.preview !== source) return;
      source.disconnect();
      this.preview = null;
      this.quietTower(false);
      onEnd();
    };
    source.start();
  }

  async load(block) {
    if (block.local) return block.local;
    const name = block.recording;
    const key = block.takeId || block.file || name;
    if (!this.cache.has(key)) {
      let task;
      if (block.takeId) task = this.archive.recording(block.takeId, this.ctx);
      else if (block.file) task = this.preset(block).then(take => take.local);
      else task = fetch(BASE + 'field/' + name + '.mp3')
          .then((r) => {
            if (!r.ok) throw Error(name + ' ' + r.status);
            return r.arrayBuffer();
          })
          .then((bytes) => {
            const ctx = this.ctx || (this.decoder ??= new OfflineAudioContext(1,1,44100));
            return ctx.decodeAudioData(bytes);
          });
      this.cache.set(key, task.catch((error) => {
        this.cache.delete(key);
        throw error;
      }));
      if (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value);
    }
    return this.cache.get(key);
  }

  async preset(preset) {
    const response = await fetch(BASE + 'presets/' + preset.file);
    if (!response.ok) throw Error('Unable to load ' + preset.file);
    // Decoding can finish before the first gesture without starting an output device.
    this.decoder ??= new OfflineAudioContext(1, 1, 44100);
    const take = await this.decodeTake(response, this.decoder);
    return { ...take, file: preset.file, label: preset.label, color: preset.color };
  }

  async decodeTake(source, context = this.ctx) {
    const raw = await context.decodeAudioData(await source.arrayBuffer());
    const rate = raw.sampleRate;
    const { start, size } = chooseWindow(raw.getChannelData(0), rate);
    if (size < rate * 0.12) throw Error('Clip too short');
    const local = context.createBuffer(1, size, rate);
    const pcm = local.getChannelData(0);
    for (let c = 0; c < raw.numberOfChannels; c++) {
      const channel = raw.getChannelData(c);
      for (let i = 0; i < size; i++) pcm[i] += channel[start + i] / raw.numberOfChannels;
    }
    let power = 0;
    for (const x of pcm) power += x * x;
    const rms = Math.sqrt(power / size);
    if (rms < 0.00001) throw Error('Empty signal');
    const gain = Math.min(25, 0.105 / rms);
    for (let i = 0; i < pcm.length; i++) pcm[i] = 0.94 * Math.tanh((pcm[i] * gain) / 0.94);
    softenEnds(pcm, rate);
    return { local, start: start / rate };
  }

  async start(block, space = null) {
    this.stop(block, true);
    const ctx = this.ctx;
    const pan = space?.pan ?? 0;
    const voice = { effect: playbackAt(pan, 0), pan, gain: space?.gain ?? 1, space, block };
    this.voices.set(block, voice);
    try {
      const layers = block.layers ?? [original(block)];
      const gains = mixGains(layers.length);
      const buffers = await Promise.all(layers.map((layer) => this.load(layer)));
      if (this.voices.get(block) !== voice) return;
      voice.volume = ctx.createGain();
      voice.volume.gain.value = voice.gain;
      voice.analyser = ctx.createAnalyser();
      voice.analyser.fftSize = 1024;
      voice.pcm = new Float32Array(1024);
      if (space && ctx.createPanner) {
        const p = voice.panner = ctx.createPanner();
        // Listener-relative direction, with attenuation handled by the court.
        p.panningModel = 'HRTF';
        p.rolloffFactor = 0;
        p.positionX.value = voice.space.pan;
        p.positionY.value = voice.space.elevation;
        p.positionZ.value = voice.space.depth;
      } else {
        voice.panner = ctx.createStereoPanner();
        voice.panner.pan.value = voice.pan = voice.effect.pan;
      }
      voice.volume.connect(voice.analyser).connect(voice.panner).connect(this.tower);
      // Mix independent loops first. Every spatial effect acts on the pair as one.
      voice.tracks = buffers.map((buffer, i) => {
        const mix = ctx.createGain();
        mix.gain.value = gains[i];
        mix.connect(voice.volume);
        return { buffer, mix };
      });
      this.play(voice, voice.effect);
      if (!space) this.archive?.heard(block);
    } catch (error) {
      if (this.voices.get(block) === voice) this.onError(block, error);
    }
  }

  play(voice, effect) {
    const now = this.ctx.currentTime;
    for (const track of voice.tracks) this.playTrack(track, effect, now);
  }

  playTrack(voice, effect, now) {
    const ctx = this.ctx;
    const last = voice.source;
    const phase = last ? (now - last.at + last.offset) % last.player.buffer.duration : 0;
    // Capture the actual cursor when the listener first crosses the upper band.
    // Keep this onset while the length changes, so one word can be squeezed.
    if (effect.mode === 'repeat' && last?.mode !== 'repeat') {
      const cursor = last?.mode === 'reverse' ? voice.buffer.duration - phase : phase;
      voice.anchor = Math.floor(cursor * voice.buffer.sampleRate);
    }
    const player = ctx.createBufferSource(),
      fader = ctx.createGain();
    player.buffer = prepareSource(ctx, voice, effect);
    player.loop = true;
    player.connect(fader).connect(voice.mix);
    player.onended = () => {
      player.disconnect();
      fader.disconnect();
    };
    fader.gain.setValueAtTime(0, now);
    fader.gain.setTargetAtTime(1, now, 0.012);
    let offset = 0;
    if (last && effect.mode !== 'repeat') {
      const t =
        last.mode === 'repeat'
          ? voice.anchor / voice.buffer.sampleRate + phase
          : last.mode === 'reverse'
            ? voice.buffer.duration - phase
            : phase;
      offset = (effect.mode === 'reverse' ? voice.buffer.duration - t : t) % player.buffer.duration;
    }
    player.start(now, Math.max(0, offset));
    releaseSource(last, now);
    voice.source = { player, fader, mode: effect.mode, at: now, offset };
  }

  position(block, x, y, volume, space = null) {
    const voice = this.voices.get(block);
    if (!voice) return;
    const effect = playbackAt(x, y),
      old = voice.effect;
    voice.effect = effect;
    if (!voice.tracks) {
      voice.gain = volume;
      voice.space = space;
      return;
    }
    const now = this.ctx.currentTime;
    if (effect.mode !== old.mode || effect.seconds !== old.seconds) this.play(voice, effect);
    if (space && voice.panner.positionX) {
      if (!voice.counted && volume>.3) {
        this.archive?.heard(block);
        voice.counted = true;
      }
      if (Math.abs(space.pan - voice.space.pan) + Math.abs(space.depth - voice.space.depth) +
          Math.abs(space.elevation - voice.space.elevation) > .004) {
        voice.panner.positionX.setTargetAtTime(space.pan, now, .024);
        voice.panner.positionY.setTargetAtTime(space.elevation, now, .024);
        voice.panner.positionZ.setTargetAtTime(space.depth, now, .024);
        voice.space = space;
      }
    } else if (Math.abs(effect.pan - voice.pan) > 0.005) {
      voice.panner.pan.setTargetAtTime(effect.pan, now, 0.028);
      voice.pan = effect.pan;
    }
    if (Math.abs(voice.gain - volume) > 0.005) {
      voice.volume.gain.setTargetAtTime(volume, now, 0.024);
      voice.gain = volume;
    }
    voice.analyser.getFloatTimeDomainData(voice.pcm);
    let sum = 0;
    for (const n of voice.pcm) sum += n * n;
    const energy = Math.min(1, Math.sqrt(sum / voice.pcm.length) * 6.4);
    block.level += (energy - block.level) * (energy > block.level ? 0.67 : 0.16);
  }

  stop(block, immediate = false) {
    const voice = this.voices.get(block);
    if (!voice) return;
    this.voices.delete(block);
    block.level = 0;
    if (!voice.tracks) return;
    const now = this.ctx.currentTime;
    // Cut the old graph on replacement, including any crossfades in progress.
    if (immediate) voice.panner.disconnect();
    for (const track of voice.tracks) {
      if (immediate) track.source?.player.stop(now);
      else releaseSource(track.source, now);
    }
    setTimeout(() => {
      voice.volume.disconnect();
      voice.analyser.disconnect();
      voice.panner.disconnect();
    }, 180);
  }
}
