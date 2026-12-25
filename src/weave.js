// CYBER WEAVE data mapping.
// This module follows the reference p5 sketch step for step:
//   raw rows -> visual change proxy -> per-feature min-max -> 20 x 240 weave.
// The 1000 x 430 logical matrix and its mapping constants are kept intact.

import { clamp, hsvCss, hsvToRgb } from './neon.js';

export const CONFIG = {
  targetSamples: 240,
  rows: 20,
  textureWidth: 1000,
  textureHeight: 430,
  pixelScrollSpeed: 0.0045, // logical px per ms, i.e. 4.5 px/s
  firstDisplayHoldMs: 2800,
  seamColumns: 8,
  resolutionScale: 2
};

const FEATURE_KEYS = ['rms', 'spectralCentroid', 'spectralSpread', 'spectralFlatness', 'spectralFlux'];

function mapRange(value, inMin, inMax, outMin, outMax) {
  if (inMax === inMin) return (outMin + outMax) * 0.5;
  return outMin + ((value - inMin) / (inMax - inMin)) * (outMax - outMin);
}

// Keep the p5 hue logic, then collapse the resulting colour into a lifted grey
// so the projected matrix reads as black / white / grey stipple.
export function monoCss(h, s, v, alpha = 1) {
  const [r, g, b] = hsvToRgb(h, s, v);
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const grey = Math.round(clamp(0.16 + 0.9 * Math.pow(lum, 1.02), 0, 1) * 255);
  return `rgba(${grey},${grey},${grey},${clamp(alpha)})`;
}

export function addChangeFeature(rows) {
  for (let i = 0; i < rows.length; i++) {
    if (i === 0) {
      rows[i].spectralFlux = 0;
      continue;
    }
    const previous = rows[i - 1];
    const current = rows[i];
    current.spectralFlux =
      Math.abs(current.rms - previous.rms) +
      Math.abs(current.spectralCentroid - previous.spectralCentroid);
  }
}

export function normalizeRecords(rows) {
  const ranges = {};
  for (const key of FEATURE_KEYS) {
    const values = rows.map((row) => row[key]);
    ranges[key] = [Math.min(...values), Math.max(...values)];
  }
  return rows.map((row) => {
    const visual = { time: row.time };
    for (const key of FEATURE_KEYS) {
      const [minValue, maxValue] = ranges[key];
      visual[key] = maxValue === minValue ? 0.5 : (row[key] - minValue) / (maxValue - minValue);
    }
    visual.mfcc = row.mfcc;
    return visual;
  });
}

export function blendVisualRows(from, to, amount) {
  const blended = { ...from };
  for (const key of FEATURE_KEYS) blended[key] = from[key] + (to[key] - from[key]) * amount;
  if (from.mfcc && to.mfcc) {
    blended.mfcc = from.mfcc.map((value, index) => value + ((to.mfcc[index] ?? value) - value) * amount);
  }
  return blended;
}

// ---------------------------------------------------------------------------
// deterministic Perlin noise (p5's noise() is Perlin noise as well)

function makePermutation(seed = 913407) {
  const perm = new Uint8Array(512);
  const source = Array.from({ length: 256 }, (_, i) => i);
  let state = seed >>> 0;
  for (let i = 255; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [source[i], source[j]] = [source[j], source[i]];
  }
  for (let i = 0; i < 512; i++) perm[i] = source[i & 255];
  return perm;
}

const PERM = makePermutation();

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function grad(hash, x, y) {
  switch (hash & 3) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    default: return -x - y;
  }
}

export function noise2(x, y) {
  const xi = Math.floor(x) & 255;
  const yi = Math.floor(y) & 255;
  const xf = x - Math.floor(x);
  const yf = y - Math.floor(y);
  const u = fade(xf);
  const v = fade(yf);
  const aa = PERM[PERM[xi] + yi];
  const ab = PERM[PERM[xi] + yi + 1];
  const ba = PERM[PERM[xi + 1] + yi];
  const bb = PERM[PERM[xi + 1] + yi + 1];
  const x1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
  const x2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
  return clamp(0.5 + 0.5 * (x1 + v * (x2 - x1)), 0, 1);
}

// ---------------------------------------------------------------------------
// p5 drawWeaveColumn port

export function drawWeaveColumn(pg, column, cellW, cellH, normalized, scale = 1) {
  const columns = normalized.length;
  const seamStart = Math.max(0, columns - CONFIG.seamColumns);
  let data = normalized[column];
  if (column >= seamStart && columns > 1) {
    const amount = (column - seamStart + 1) / (columns - seamStart);
    data = blendVisualRows(data, normalized[0], amount);
  }

  const energy = data.rms;
  // The mapping stays p5-linear; the ranges are lifted a little so the matrix
  // reads as a projected laser display rather than a recessed dark weave.
  const cellBrightness = mapRange(energy, 0, 1, 58, 100);
  const centroidHue = mapRange(data.spectralCentroid, 0, 1, 322, 185);
  const flatnessValue = data.spectralFlatness;
  const change = data.spectralFlux;
  const x = column * cellW;

  for (let row = 0; row < CONFIG.rows; row++) {
    const y = row * cellH;
    const mfccValue = data.mfcc && data.mfcc.length
      ? clamp((data.mfcc[row % data.mfcc.length] + 40) / 80, 0, 1)
      : 0.5;

    const alternating = (column + row) % 2 === 0;
    const hue = alternating
      ? centroidHue
      : (centroidHue + 38 + mfccValue * 28) % 360;
    const alpha = mapRange(flatnessValue, 0, 1, 218, 255) / 255;
    const heightScale = clamp(0.35 + energy * 0.62 + mfccValue * 0.18, 0.2, 1);
    const spreadWidth = mapRange(data.spectralSpread ?? 0.5, 0, 1, 0.6, 1);
    const cellWidth = Math.max(1.4, cellW * spreadWidth * 1.18 - 0.35);
    const cellX = x + (cellW - cellWidth) / 2;

    pg.fillStyle = monoCss(hue, 82, cellBrightness, alpha);
    pg.fillRect(
      cellX,
      y + (cellH * (1 - heightScale)) / 2,
      cellWidth,
      Math.max(1, cellH * heightScale - 0.5)
    );

    if (mfccValue > 0.5 && (column + row) % 2 === 0) {
      // signal accents: a sharper cyan than the paper-white of the sketch
      pg.fillStyle = monoCss(185, 85, 100, 235 / 255);
      pg.fillRect(x + 0.3, y + cellH * 0.42, Math.max(1, cellW - 0.6), 2);
    }

    if (change > 0.48 && noise2(column * 0.13, row * 0.21) > 0.88) {
      pg.fillStyle = monoCss((column + row) % 2 ? 185 : 322, 90, 100, 230 / 255);
      pg.fillRect(x + (row % 3) - 1, y + (column % 3) - 1, 2.5, 2.5);
    }
  }

  if (column % 4 === 0) {
    pg.strokeStyle = monoCss(185, 60, 70, 42 / 255);
    pg.lineWidth = 0.7;
    pg.beginPath();
    pg.moveTo(x, 0);
    pg.lineTo(x, CONFIG.textureHeight);
    pg.stroke();
  }
}

export function createWeaveCanvas(normalized, scale = CONFIG.resolutionScale) {
  const W = CONFIG.textureWidth;
  const H = CONFIG.textureHeight;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const pg = canvas.getContext('2d');
  pg.scale(scale, scale);
  pg.imageSmoothingEnabled = false;
  pg.fillStyle = '#020202';
  pg.fillRect(0, 0, W, H);

  const cellW = W / normalized.length;
  const cellH = H / CONFIG.rows;

  // matrix guides (same rhythm as the sketch: 32 px columns / 24 px rows)
  pg.strokeStyle = monoCss(185, 35, 22, 48 / 255);
  pg.lineWidth = 1;
  for (let x = 0; x <= W; x += 32) {
    pg.beginPath();
    pg.moveTo(x, 0);
    pg.lineTo(x, H);
    pg.stroke();
  }
  for (let y = 0; y <= H; y += 24) {
    pg.beginPath();
    pg.moveTo(0, y);
    pg.lineTo(W, y);
    pg.stroke();
  }

  for (let column = 0; column < normalized.length; column++) {
    drawWeaveColumn(pg, column, cellW, cellH, normalized, scale);
  }
  return canvas;
}

// ---------------------------------------------------------------------------
// dataset preparation + compact feature summaries for the 3D tower stage

export function prepareAudioWeave(rawFeatures) {
  const records = rawFeatures.map((frame) => ({
    time: frame.time,
    rms: Number(frame.rms) || 0,
    spectralCentroid: Number(frame.spectralCentroid) || 0,
    spectralSpread: Number(frame.spectralSpread) || 0,
    spectralFlatness: Number(frame.spectralFlatness) || 0,
    mfcc: Array.isArray(frame.mfcc) ? frame.mfcc.slice() : []
  }));
  addChangeFeature(records);
  const normalized = normalizeRecords(records);
  const segments = [];
  const segmentCount = 6;
  const segSize = Math.ceil(normalized.length / segmentCount);
  for (let s = 0; s < segmentCount; s++) {
    const rows = normalized.slice(s * segSize, (s + 1) * segSize);
    const mean = (key) => rows.reduce((sum, row) => sum + row[key], 0) / Math.max(1, rows.length);
    segments.push({
      rms: mean('rms'),
      centroid: mean('spectralCentroid'),
      spread: mean('spectralSpread'),
      flatness: mean('spectralFlatness'),
      flux: mean('spectralFlux')
    });
  }

  const rowProfile = [];
  for (let row = 0; row < CONFIG.rows; row++) {
    let sum = 0;
    let bright = 0;
    let hueSum = 0;
    for (const data of normalized) {
      const mfccValue = data.mfcc.length ? clamp((data.mfcc[row % data.mfcc.length] + 40) / 80, 0, 1) : 0.5;
      sum += mfccValue;
      bright += mapRange(data.rms, 0, 1, 30, 100) + mfccValue * 22;
      hueSum += mapRange(data.spectralCentroid, 0, 1, 322, 185);
    }
    rowProfile.push({
      mfcc: sum / normalized.length,
      brightness: bright / normalized.length,
      hue: hueSum / normalized.length
    });
  }

  const mean = (key) => normalized.reduce((sum, row) => sum + row[key], 0) / normalized.length;
  const stats = {
    rms: mean('rms'),
    centroid: mean('spectralCentroid'),
    spread: mean('spectralSpread'),
    flatness: mean('spectralFlatness'),
    flux: mean('spectralFlux'),
    spans: [normalized[0], normalized[normalized.length - 1]]
  };

  return { records, normalized, segments, rowProfile, stats };
}

// Hue (0-360) -> pure neon rgb triplet at full saturation.
export function hueToNeon(hue, saturation = 86, brightness = 100) {
  return hsvToRgb(hue, saturation, brightness).map((v) => Math.round(v));
}

export function hueToCss(hue, saturation = 86, brightness = 100, alpha = 1) {
  return hsvCss(hue, saturation, brightness, alpha);
}

export { mapRange, FEATURE_KEYS };
