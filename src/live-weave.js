import { createMfccBank } from './audio-analysis.js';

// Keep the full time and frequency windows. The 40 perceptual bands still
// supply colour, timbre and onset measurements, not the display resolution.
export const FFT_SIZE = 4096;
export const BANDS = 40;
export const STRIDE = BANDS + 1;
const unit = (v) => Math.max(0, Math.min(1, v));
const byte = (v) => Math.round(255 * unit(v));

// Fixed low-to-high columns, with more resolution for voices and low street
// sounds. Leave out DC and keep at least one bin in each band at 96 kHz too.
function bandEdges(binHz, bins) {
  const end = Math.max(BANDS + 1, Math.min(bins, Math.ceil(16000 / binHz)));
  const edges = new Uint16Array(BANDS + 1);
  const bend = 7;
  const scale = Math.log1p((end - 1) / bend);
  edges[0] = 1;
  for (let i = 1; i < BANDS; i++) {
    const edge = 1 + Math.round(bend * Math.expm1((scale * i) / BANDS));
    edges[i] = Math.min(end - BANDS + i, Math.max(edges[i - 1] + 1, edge));
  }
  edges[BANDS] = end;
  return edges;
}

// The two channels keep independent waveform and FFT windows while
// sharing the power scratch buffer and Mel filters.
export class MixMeter {
  constructor(context, output) {
    this.context = context;
    this.binHz = context.sampleRate / FFT_SIZE;
    this.power = new Float32Array(FFT_SIZE / 2 + 1);
    this.edges = bandEdges(this.binHz, FFT_SIZE / 2);
    this.mfcc = createMfccBank(context.sampleRate, FFT_SIZE);
    this.next = 0;
    this.tail = 0;
    this.lastRead = 0;
    this.sampleSpan = FFT_SIZE;
    this.dirty = false;

    // Tap the final, limited mix in parallel. Explicit stereo also mirrors
    // mono auditions. Neither analyser is routed back to the speakers.
    const stereo = context.createGain();
    stereo.channelCountMode = 'explicit';
    stereo.channelCount = 2;
    const split = context.createChannelSplitter(2);
    output.connect(stereo).connect(split);
    this.channels = [0, 1].map((index) => {
      const analyser = context.createAnalyser();
      analyser.fftSize = FFT_SIZE;
      analyser.smoothingTimeConstant = 0.36;
      split.connect(analyser, index);
      return {
        analyser,
        wave: new Float32Array(FFT_SIZE),
        db: new Float32Array(FFT_SIZE / 2),
        rms: 0, centroid: 0, change: 0, offset: index * STRIDE * 4
      };
    });
  }

  update(bytes, playing, lowPower = false) {
    const time = this.context.currentTime;
    const running = this.context.state === 'running';
    if (playing && running) this.tail = time + 0.14;
    if (!running || time >= this.tail) {
      if (!this.dirty) return false;
      bytes.fill(0);
      for (const ch of this.channels) {
        ch.wave.fill(0);
        ch.db.fill(-Infinity);
        ch.rms = ch.centroid = ch.change = 0;
      }
      this.dirty = false;
      this.next = 0;
      return true;
    }
    if (time < this.next) return false;
    const step = lowPower ? 1 / 12 : 1 / 20;
    // Only stamp newly arrived samples into history, even on slower frames.
    const elapsed = this.dirty ? time - this.lastRead : step;
    this.sampleSpan = Math.min(FFT_SIZE, Math.max(1, Math.round(this.context.sampleRate * elapsed)));
    this.lastRead = time;
    this.next = time + step;
    for (const ch of this.channels) this.read(ch, bytes);
    this.dirty = true;
    return true;
  }

  read(ch, bytes) {
    const { power, edges, binHz } = this;
    const { analyser, offset, wave, db } = ch;
    analyser.getFloatTimeDomainData(wave);
    let sum = 0;
    for (let i = 0; i < wave.length; i++) sum += wave[i] * wave[i];
    const rms = Math.sqrt(sum / wave.length);
    if (rms < 0.00008) {
      bytes.fill(0, offset, offset + STRIDE * 4);
      ch.rms = ch.centroid = ch.change = 0;
      db.fill(-Infinity);
      return;
    }
    analyser.getFloatFrequencyData(db);
    let total = 0,
      first = 0,
      second = 0,
      logSum = 0;
    const end = edges[BANDS];
    for (let k = 1; k < end; k++) {
      const logMag = Math.max(-160, db[k]) * (Math.LN10 / 20);
      const mag = Math.exp(logMag);
      power[k] = mag * mag;
      total += mag;
      first += k * mag;
      second += k * k * mag;
      logSum += logMag;
    }
    const meanBin = first / total;
    const spreadHz = binHz * Math.sqrt(Math.max(0, second / total - meanBin * meanBin));
    const flatness = (Math.exp(logSum / (end - 1)) * (end - 1)) / total;
    const centroid = Math.log1p(Math.max(0, meanBin - 1) / 7) / Math.log1p((end - 1) / 7);
    const level = unit((20 * Math.log10(rms) + 58) / 45);
    // The reference sketch uses a change proxy made from RMS and centroid.
    const change = unit(6 * Math.abs(rms - ch.rms) + 4 * Math.abs(centroid - ch.centroid));
    ch.change = change;
    ch.rms = rms;
    ch.centroid = centroid;
    const timbre = this.mfcc(power);
    for (let band = 0; band < BANDS; band++) {
      let sumPower = 0;
      for (let k = edges[band]; k < edges[band + 1]; k++) sumPower += power[k];
      const dbLevel = 10 * Math.log10(sumPower + 1e-16);
      const target = unit((dbLevel + 83) / 59);
      const i = offset + 4 * band;
      const prev = bytes[i] / 255;
      const value = prev + (target - prev) * (target > prev ? 0.78 : 0.36);
      bytes[i] = byte(value);
      bytes[i + 1] = Math.max(bytes[i], bytes[i + 1] - 7);
      bytes[i + 2] = byte(0.5 + timbre[1 + (band % (timbre.length - 1))] / 38);
      bytes[i + 3] = byte(change * value + 2 * Math.max(0, target - prev));
    }
    const m = offset + BANDS * 4;
    bytes[m] = byte(level);
    bytes[m + 1] = byte(centroid);
    bytes[m + 2] = byte(spreadHz / 4600);
    bytes[m + 3] = byte(Math.sqrt(flatness));
  }
}
