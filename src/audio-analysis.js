// Offline analysis helpers and a shared Mel filter bank. The live monitor
// uses createMfccBank with Web Audio spectra and skips the offline FFT.

export const MAX_AUDIO_SECONDS = 15;
const FRAME_SECONDS = 0.025;
const HOP_SECONDS = 0.01;
const MEL_FILTERS = 26;
const MFCC_COUNT = 13;
const ACTIVE_RMS = 1e-4;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);

function hzToMel(hz) {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel) {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

function buildMelFilters(sampleRate, fftSize) {
  const lower = 30;
  const upper = Math.max(lower + 100, Math.min(7600, sampleRate * 0.5));
  const melLo = hzToMel(lower);
  const melHi = hzToMel(upper);
  const points = new Float64Array(MEL_FILTERS + 2);
  for (let i = 0; i < points.length; i++) {
    points[i] = melToHz(melLo + ((melHi - melLo) * i) / (MEL_FILTERS + 1));
  }
  const binHz = sampleRate / fftSize;
  const nyquistBin = Math.floor(fftSize / 2);
  const filters = [];
  for (let m = 0; m < MEL_FILTERS; m++) {
    const left = points[m];
    const center = points[m + 1];
    const right = points[m + 2];
    const entries = [];
    const start = Math.max(1, Math.ceil(left / binHz));
    const end = Math.min(nyquistBin, Math.floor(right / binHz));
    for (let k = start; k <= end; k++) {
      const hz = k * binHz;
      let weight = 0;
      if (hz <= center) {
        weight = (hz - left) / Math.max(center - left, 1e-9);
      } else {
        weight = (right - hz) / Math.max(right - center, 1e-9);
      }
      weight = clamp01(weight);
      if (weight > 0) entries.push({ bin: k, weight });
    }
    filters.push(entries);
  }
  return { filters, binHz, nyquistBin };
}

function buildDctTable() {
  const table = new Float64Array(MFCC_COUNT * MEL_FILTERS);
  for (let k = 0; k < MFCC_COUNT; k++) {
    const scale = k === 0 ? Math.sqrt(1 / MEL_FILTERS) : Math.sqrt(2 / MEL_FILTERS);
    for (let n = 0; n < MEL_FILTERS; n++) {
      table[k * MEL_FILTERS + n] = scale * Math.cos((Math.PI * k * (n + 0.5)) / MEL_FILTERS);
    }
  }
  return table;
}

const DCT_TABLE = buildDctTable();

// The live stereo display and the offline sketch use the same 26 triangular
// filters and 13 coefficients. The returned array is reused on every call.
export function createMfccBank(sampleRate, fftSize, mel = buildMelFilters(sampleRate, fftSize)) {
  const melEnergy = new Float64Array(MEL_FILTERS);
  const mfcc = new Float64Array(MFCC_COUNT);
  return (power) => {
    for (let m = 0; m < MEL_FILTERS; m++) {
      let sum = 0;
      const entries = mel.filters[m];
      for (let e = 0; e < entries.length; e++) {
        sum += power[entries[e].bin] * entries[e].weight;
      }
      melEnergy[m] = Math.log(Math.max(sum, 1e-12));
    }
    for (let c = 0; c < MFCC_COUNT; c++) {
      let sum = 0;
      const offset = c * MEL_FILTERS;
      for (let m = 0; m < MEL_FILTERS; m++) {
        sum += melEnergy[m] * DCT_TABLE[offset + m];
      }
      mfcc[c] = sum;
    }
    return mfcc;
  };
}

function fftInPlace(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let tmp = re[i]; re[i] = re[j]; re[j] = tmp;
      tmp = im[i]; im[i] = im[j]; im[j] = tmp;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wLenRe = Math.cos(angle);
    const wLenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextRe;
      }
    }
  }
}

function classify(flatness, zcr, centroidHz, activeRatio) {
  if (activeRatio < 0.02) return 'silent';
  const noisy = flatness > 0.36 || zcr > 0.34;
  const voiceLike = zcr < 0.3 && centroidHz > 110 && centroidHz < 4600 && flatness < 0.34;
  if (noisy) return 'ambient';
  if (voiceLike) return 'voice';
  return 'mixed';
}

/**
 * Pure PCM analysis. `samples` is mono, in the range -1..1.
 * Returns aggregate features plus 13 mean MFCC coefficients.
 */
export function analyzeSamples(samples, sampleRate, options = {}) {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error('Audio sample rate is invalid');
  }
  if (!samples || samples.length === 0) {
    throw new Error('Audio contains no samples');
  }
  const maxDuration = options.maxDuration ?? MAX_AUDIO_SECONDS;
  const maxSamples = Math.max(1, Math.floor(maxDuration * sampleRate));
  const truncated = samples.length > maxSamples;
  const data = truncated ? samples.subarray(0, maxSamples) : samples;
  const duration = data.length / sampleRate;
  if (duration <= 0) throw new Error('Audio is empty');

  const frameLength = Math.max(32, Math.round(sampleRate * FRAME_SECONDS));
  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  let fftSize = 1;
  while (fftSize < frameLength) fftSize <<= 1;
  const half = fftSize >> 1;
  const window = new Float64Array(frameLength);
  for (let i = 0; i < frameLength; i++) {
    window[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / Math.max(1, frameLength - 1));
  }

  const mel = buildMelFilters(sampleRate, fftSize);
  const coefficients = createMfccBank(sampleRate, fftSize, mel);
  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);
  const magnitude = new Float64Array(half + 1);
  const power = new Float64Array(half + 1);
  const normalizedMag = new Float64Array(half + 1);
  let previousMag = null;
  const frameStats = [];

  const totalFrames = data.length >= frameLength
    ? 1 + Math.floor((data.length - frameLength) / hop)
    : 1;

  for (let frame = 0; frame < totalFrames; frame++) {
    const start = frame * hop;
    const available = Math.max(0, Math.min(frameLength, data.length - start));

    let mean = 0;
    for (let i = 0; i < available; i++) mean += data[start + i];
    mean /= Math.max(1, available);

    let sumSq = 0;
    let zeroCross = 0;
    let previous = 0;
    for (let i = 0; i < frameLength; i++) {
      const sample = i < available ? data[start + i] - mean : 0;
      sumSq += sample * sample;
      if (i > 0 && sample * previous < 0) zeroCross++;
      previous = sample;
    }
    const frameRms = Math.sqrt(sumSq / frameLength);
    const zcr = zeroCross / Math.max(1, frameLength - 1);

    real.fill(0);
    imag.fill(0);
    for (let i = 0; i < frameLength; i++) {
      const sample = i < available ? data[start + i] - mean : 0;
      real[i] = sample * window[i];
    }
    fftInPlace(real, imag);

    let magSum = 0;
    let powerSum = 0;
    let logPowerSum = 0;
    let flux = 0;
    for (let k = 1; k <= half; k++) {
      const m = Math.hypot(real[k], imag[k]);
      const p = m * m;
      magnitude[k] = m;
      power[k] = p;
      magSum += m;
      powerSum += p;
      logPowerSum += Math.log(p + 1e-12);
    }
    const centroidHz = powerSum > 0
      ? (() => {
          let weighted = 0;
          for (let k = 1; k <= half; k++) weighted += k * mel.binHz * power[k];
          return weighted / powerSum;
        })()
      : 0;
    let spreadSum = 0;
    if (powerSum > 0) {
      for (let k = 1; k <= half; k++) {
        const d = k * mel.binHz - centroidHz;
        spreadSum += d * d * power[k];
      }
    }
    const spreadHz = powerSum > 0 ? Math.sqrt(spreadSum / powerSum) : 0;
    const flatness = powerSum > 0
      ? Math.exp(logPowerSum / half) / (powerSum / half)
      : 0;

    let rolloffHz = 0;
    let cumulative = 0;
    const target = powerSum * 0.85;
    for (let k = 1; k <= half; k++) {
      cumulative += power[k];
      if (cumulative >= target) {
        rolloffHz = k * mel.binHz;
        break;
      }
    }

    if (previousMag === null) {
      previousMag = new Float64Array(half + 1);
    }
    const invMagSum = magSum > 0 ? 1 / magSum : 0;
    for (let k = 1; k <= half; k++) {
      normalizedMag[k] = magnitude[k] * invMagSum;
      const d = normalizedMag[k] - previousMag[k];
      if (d > 0) flux += d;
    }
    previousMag.set(normalizedMag);

    const mfcc = coefficients(power).slice();

    frameStats.push({
      rms: frameRms,
      zcr,
      centroidHz,
      spreadHz,
      flatness,
      rolloffHz,
      flux,
      mfcc
    });
  }

  const active = frameStats.filter((f) => f.rms > ACTIVE_RMS);
  const activeRatio = active.length / frameStats.length;
  const used = active.length > 0 ? active : frameStats;
  const avg = (pick) => {
    let sum = 0;
    for (const f of used) sum += pick(f);
    return sum / used.length;
  };
  let rmsMean = 0;
  for (const f of used) rmsMean += f.rms * f.rms;
  rmsMean = Math.sqrt(rmsMean / used.length);
  const rmsDb = 20 * Math.log10(Math.max(rmsMean, 1e-7));
  const loudness = clamp01((rmsDb + 46) / 34);
  const mfcc = new Array(MFCC_COUNT).fill(0);
  for (const f of used) {
    for (let c = 0; c < MFCC_COUNT; c++) mfcc[c] += f.mfcc[c] / used.length;
  }

  const result = {
    duration,
    sampleRate,
    frames: frameStats.length,
    activeFrames: active.length,
    activeRatio,
    truncated,
    rms: rmsMean,
    rmsDb,
    loudness,
    centroidHz: avg((f) => f.centroidHz),
    spreadHz: avg((f) => f.spreadHz),
    flatness: clamp01(avg((f) => f.flatness)),
    rolloffHz: avg((f) => f.rolloffHz),
    zcr: clamp01(avg((f) => f.zcr)),
    flux: avg((f) => f.flux),
    mfcc
  };
  if (options.weave) {
    // Sample the entire scene, including silences. Loud-only selection would
    // erase the pauses between a bus door closing and the next announcement.
    result.weave = Array.from({ length: 240 }, (_, i) => {
      const j = Math.round(i * (frameStats.length - 1) / 239);
      const f = frameStats[j];
      return {
        time: j * hop / sampleRate,
        rms: f.rms,
        spectralCentroid: f.centroidHz,
        spectralSpread: f.spreadHz,
        spectralFlatness: f.flatness,
        mfcc: Array.from(f.mfcc)
      };
    });
  }
  result.kind = classify(result.flatness, result.zcr, result.centroidHz, activeRatio);
  return result;
}
