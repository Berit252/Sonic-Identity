import { BANDS, STRIDE, FFT_SIZE } from './live-weave.js';

export const COLUMNS = 2048;
export const SLICES = 64;
export const FREQUENCIES = 192;
const SIDE = COLUMNS / 2;
const SPAN = SIDE / SLICES;
const clamp = (v) => Math.max(0, Math.min(1, v));
const amplitude = (v) => Math.round((255 * v) / (0.245 + v));

// Compare positive and negative peaks to a slow per-channel RMS. Loud,
// sustained street noise should still leave room for discrete impacts.
const crest = (v, level) =>
  Math.min(255, Math.round(amplitude(v) * (0.37 + 1.1 * clamp((v / level - 1.85) * 0.38))));

// Two fixed traces share one short texture. One row resolves the peaks in
// the current PCM window, the other stores the last 64 windows in place.
// A second, single-channel texture records the actual spectral slices.
export class SignalRaster {
  constructor() {
    this.lines = new Uint8Array(COLUMNS * 2 * 4);
    this.spectra = new Uint8Array(2 * SLICES * FREQUENCIES);
    this.features = new Uint8Array(2 * STRIDE * 4);
    this.edges = new Uint16Array(FREQUENCIES + 1);
    this.primed = [false, false];
    this.cursor = 0;
    this.floor = new Float32Array(2);
  }

  prepare(binHz) {
    if (binHz === this.binHz) return;
    this.binHz = binHz;
    // Compress higher frequencies, retaining one bin per row in the bass.
    const top = Math.min(FFT_SIZE / 2, Math.max(FREQUENCIES + 1, Math.ceil(16500 / binHz)));
    const bend = 37;
    this.edges[0] = 1;
    for (let i = 1; i < FREQUENCIES; i++) {
      const k = 1 + Math.round(bend * Math.expm1((Math.log1p((top - 1) / bend) * i) / FREQUENCIES));
      this.edges[i] = Math.min(top - FREQUENCIES + i, Math.max(this.edges[i - 1] + 1, k));
    }
    this.edges[FREQUENCIES] = top;
  }

  capture(meter) {
    this.prepare(meter.binHz);
    for (let side = 0; side < 2; side++) {
      const ch = meter.channels[side];
      if (!ch.rms) {
        if (this.primed[side]) this.clear(side);
        continue;
      }
      // Offset the write positions so a centred mono recording reads
      // as one continuous field rather than a pair of repeated images.
      const slot = (this.cursor + side * Math.floor(SLICES * 0.37)) % SLICES;
      this.writePeaks(ch, side, meter.sampleSpan, slot);
      this.writeSpectrum(ch, side, slot);
      this.primed[side] = true;
    }
    this.cursor = (this.cursor + 1) % SLICES;
    if (!this.primed[0] && !this.primed[1]) this.cursor = 0;
  }

  clear(side) {
    for (let row = 0; row < 2; row++) {
      const from = 4 * (row * COLUMNS + side * SIDE);
      this.lines.fill(0, from, from + 4 * SIDE);
    }
    for (let f = 0; f < FREQUENCIES; f++) {
      const from = (2 * f + side) * SLICES;
      this.spectra.fill(0, from, from + SLICES);
    }
    this.primed[side] = false;
  }

  writePeaks(ch, side, hop, slot) {
    const { lines, features } = this;
    const { wave, db, offset } = ch;
    const start = side * SIDE * 4;
    const stride = FFT_SIZE / SIDE;
    let local = 0;
    for (let i = 0; i < SIDE; i++) {
      let hi = 0,
        lo = 0,
        energy = 0;
      for (let j = i * stride; j < (i + 1) * stride; j++) {
        hi = Math.max(hi, wave[j]);
        lo = Math.max(lo, -wave[j]);
        energy += wave[j] * wave[j];
      }
      const p = start + i * 4;
      local += (energy / stride - local) * 0.13;
      const mag = Math.max(db[i * 2], db[i * 2 + 1]);
      lines[p] = Math.round(0.59 * amplitude(hi) + 0.41 * lines[p]);
      lines[p + 1] = Math.round(0.59 * amplitude(lo) + 0.41 * lines[p + 1]);
      lines[p + 2] = Math.round(0.52 * amplitude(Math.sqrt(local)) + 0.48 * lines[p + 2]);
      lines[p + 3] = Math.round(255 * clamp((mag + 95) / 66));
    }
    // Seed the full trace with the first actual window. Sliding peaks
    // capture short attacks without copying FFT energy into the onset row.
    const initial = !this.primed[side];
    const count = initial ? SIDE : SPAN;
    const previous = initial ? ch.rms : this.floor[side];
    this.floor[side] = previous + (ch.rms - previous) * 0.16;
    const level = this.floor[side] + 0.008;
    for (let i = 0; i < count; i++) {
      let hi = 0,
        lo = 0,
        energy = 0;
      const first = initial
        ? Math.max(0, i * stride - 16)
        : FFT_SIZE - hop + Math.floor((hop * i) / SPAN);
      const end = initial
        ? Math.min(FFT_SIZE, i * stride + 16)
        : FFT_SIZE - hop + Math.floor((hop * (i + 1)) / SPAN);
      for (let j = first; j < end; j++) {
        hi = Math.max(hi, wave[j]);
        lo = Math.max(lo, -wave[j]);
        energy += wave[j] * wave[j];
      }
      const p = 4 * COLUMNS + start + 4 * (initial ? i : slot * SPAN + i);
      const rms = Math.sqrt(energy / Math.max(1, end - first));
      lines[p] = crest(hi, level);
      lines[p + 1] = crest(lo, level);
      lines[p + 2] = amplitude(rms);
      const band = Math.floor((i * BANDS) / count);
      lines[p + 3] = features[offset + 4 * band + 3];
    }
  }

  writeSpectrum(ch, side, slot) {
    const { spectra, edges, features } = this;
    const { offset, db } = ch;
    for (let f = 0; f < FREQUENCIES; f++) {
      let peak = -160;
      for (let k = edges[f]; k < edges[f + 1]; k++) peak = Math.max(peak, db[k]);
      const band = Math.floor((f * BANDS) / FREQUENCIES);
      const p = offset + 4 * band;
      const texture = 0.82 + (0.18 * features[p + 2]) / 255;
      const value = Math.round(255 * texture * clamp((peak + 95) / 65));
      const from = (2 * f + side) * SLICES;
      if (!this.primed[side]) spectra.fill(value, from, from + SLICES);
      else spectra[from + slot] = value;
    }
  }
}
