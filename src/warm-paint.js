// Warm spectrum for recorded audio.
//
// The colour mapping is intentionally simple and explainable:
//   spectral centroid  -> hue      (low rumble = ember red, bright hiss = gold)
//   spectral flatness  -> saturation (harmonic/voice = vivid, noise = dusty rust)
//   RMS loudness       -> heat     (brightness boost and how many faces are hit)
//   spectral spread    -> hue range across the selected faces
//   spectral flux      -> per-face brightness / saturation flicker
//   MFCC means         -> timbre fingerprint used to pick which faces are hit
//   duration           -> face count, always capped per recording

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);
const LUMA = [0.2126, 0.7152, 0.0722];

export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function hslToRgb(hueDeg, saturation, lightness) {
  const h = (((hueDeg % 360) + 360) % 360) / 360;
  const s = clamp01(saturation);
  const l = clamp01(lightness);
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hueToRgb = (tRaw) => {
    let t = tRaw;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hueToRgb(h + 1 / 3), hueToRgb(h), hueToRgb(h - 1 / 3)];
}

/**
 * Build a luminance-normalised warm tint. The returned vector is multiplied
 * as (1 + offset) by the object shader, so the boost also controls how hot
 * (bright) a painted face becomes.
 */
export function makeWarmTintOffset(hueDeg, saturation, boost = 1.2, lightness = 0.55) {
  const srgb = hslToRgb(hueDeg, clamp01(saturation), clamp01(lightness));
  const linear = srgb.map(srgbToLinear);
  const luminance = linear[0] * LUMA[0] + linear[1] * LUMA[1] + linear[2] * LUMA[2];
  const scale = boost / Math.max(luminance, 1e-4);
  return [
    clamp(linear[0] * scale - 1, -0.98, 2.6),
    clamp(linear[1] * scale - 1, -0.98, 2.6),
    clamp(linear[2] * scale - 1, -0.98, 2.6)
  ];
}

export function normalizeMfccVector(mfcc) {
  const count = 13;
  const values = new Array(count).fill(0);
  for (let i = 0; i < count; i++) {
    const v = Number(mfcc?.[i]);
    values[i] = Number.isFinite(v) ? v : 0;
  }
  let mean = 0;
  for (const v of values) mean += v;
  mean /= count;
  let norm = 0;
  for (let i = 0; i < count; i++) {
    values[i] -= mean;
    norm += values[i] * values[i];
  }
  norm = Math.sqrt(norm) || 1;
  return values.map((v) => v / norm);
}

export function deriveAudioPaintPlan(features) {
  const centroid = Math.max(0, Number(features.centroidHz) || 0);
  const flatness = clamp01(Number(features.flatness) || 0);
  const zcr = clamp01((Number(features.zcr) || 0) / 0.5);
  const energy = clamp01(Number(features.loudness) || 0);
  const flux = clamp01((Number(features.flux) || 0) / 0.5);
  const spread = clamp01((Number(features.spreadHz) || 0) / 3500);
  const duration = clamp(Number(features.duration) || 0, 0, 15);
  const durationNorm = duration / 15;

  const brightness = clamp01(
    Math.log2((centroid + 60) / 400) / Math.log2(6000 / 400)
  );
  const hue = clamp(8 + 40 * brightness, 6, 52);
  const saturation = clamp(0.94 - 0.72 * flatness - 0.11 * zcr, 0.38, 0.96);
  const boost = clamp(1.08 + 0.34 * energy + 0.1 * flux, 1.04, 1.58);
  const faceCount = clamp(Math.round(1 + 4 * durationNorm + 2.5 * energy), 2, 8);
  const hueVariation = 2.5 + 9 * spread + 2.5 * flatness;
  const saturationVariation = 0.05 + 0.12 * flux + 0.05 * flatness;

  return {
    hue,
    saturation,
    brightness,
    energy,
    flux,
    flatness,
    spread,
    duration,
    boost,
    faceCount,
    hueVariation,
    saturationVariation,
    audioVector: normalizeMfccVector(features.mfcc),
    kind: features.kind || 'mixed',
    cssColor: `hsl(${hue.toFixed(1)} ${(saturation * 100).toFixed(0)}% ${(46 + 12 * energy).toFixed(0)}%)`
  };
}

/**
 * Similarity between a face's fixed 13-d "receptor" and the audio timbre.
 * Brighter sounds also lean toward glowing window pieces, darker sounds toward
 * wall/roof faces.
 */
export function scorePaintUnit(unit, plan) {
  const sig = unit.signature || [];
  let similarity = 0;
  for (let i = 0; i < 13; i++) similarity += (sig[i] || 0) * (plan.audioVector[i] || 0);
  const signedBrightness = plan.brightness - 0.5;
  let bias = 0;
  if (unit.kind === 'glow') bias = signedBrightness * 0.6;
  else if (unit.kind === 'wall') bias = -signedBrightness * 0.32;
  else if (unit.kind === 'dome') bias = signedBrightness * 0.08;
  const importance = clamp01(Math.sqrt(unit.area || 0) * 2.2);
  return similarity + bias + importance * 0.22;
}

/**
 * Per-face colour within a recording. The fixed receptor vector gives each face
 * a slightly different ember/orange/amber temperature and intensity.
 */
export function warmTintForUnit(plan, unit) {
  const sig = unit.signature || [];
  const j1 = clamp01(0.5 + 1.35 * (sig[0] || 0));
  const j2 = clamp01(0.5 + 1.35 * (sig[1] || 0));
  const j3 = clamp01(0.5 + 1.35 * (sig[2] || 0));
  const hue = clamp(plan.hue + (j1 * 2 - 1) * plan.hueVariation, 4, 58);
  const saturation = clamp(
    plan.saturation + (j2 * 2 - 1) * plan.saturationVariation,
    0.32,
    0.98
  );
  const kindBoost = unit.kind === 'glow' ? 1.06 : unit.kind === 'wall' ? 0.96 : 1;
  const boost = clamp(plan.boost * kindBoost * (0.9 + 0.2 * j3), 0.92, 1.68);
  return makeWarmTintOffset(hue, saturation, boost, 0.55);
}

export function mixWarmTints(a, b, amount = 0.5) {
  const t = clamp01(amount);
  return [
    a[0] * (1 - t) + b[0] * t,
    a[1] * (1 - t) + b[1] * t,
    a[2] * (1 - t) + b[2] * t
  ];
}
