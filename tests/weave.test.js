import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONFIG,
  addChangeFeature,
  normalizeRecords,
  noise2,
  blendVisualRows,
  drawWeaveColumn,
  prepareAudioWeave,
  mapRange,
  monoCss
} from '../src/weave.js';
import { hsvToRgb } from '../src/neon.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = JSON.parse(fs.readFileSync(path.join(root, 'sound-weave-data.json'), 'utf8'));

test('reference sketch constants are preserved', () => {
  assert.equal(CONFIG.targetSamples, 240);
  assert.equal(CONFIG.rows, 20);
  assert.equal(CONFIG.firstDisplayHoldMs, 2800);
  assert.equal(CONFIG.seamColumns, 8);
  assert.equal(CONFIG.pixelScrollSpeed, 0.0045);
  // 1000 logical pixels at 4.5 px/s takes about 3m42s, exactly like the p5 sketch.
  const loopSeconds = CONFIG.textureWidth / (CONFIG.pixelScrollSpeed * 1000);
  assert.ok(Math.abs(loopSeconds - 222.22) < 0.05);
});

test('change proxy is |rms delta| + |centroid delta| with a zero first frame', () => {
  const rows = [
    { time: 0, rms: 0.1, spectralCentroid: 20 },
    { time: 1, rms: 0.16, spectralCentroid: 14 },
    { time: 2, rms: 0.13, spectralCentroid: 18 }
  ];
  addChangeFeature(rows);
  assert.equal(rows[0].spectralFlux, 0);
  assert.ok(Math.abs(rows[1].spectralFlux - (0.06 + 6)) < 1e-9);
  assert.ok(Math.abs(rows[2].spectralFlux - (0.03 + 4)) < 1e-9);
});

test('normalization maps every feature to 0..1 and keeps MFCC raw', () => {
  const rows = [
    { time: 0, rms: 0, spectralCentroid: 10, spectralSpread: 5, spectralFlatness: 3, spectralFlux: 0, mfcc: [1, 2] },
    { time: 1, rms: 0.5, spectralCentroid: 15, spectralSpread: 2, spectralFlatness: 6, spectralFlux: 4, mfcc: [3, 4] },
    { time: 2, rms: 1, spectralCentroid: 20, spectralSpread: 4, spectralFlatness: 3, spectralFlux: 2, mfcc: [5, 6] }
  ];
  const normalized = normalizeRecords(rows);
  assert.equal(normalized[0].rms, 0);
  assert.equal(normalized[2].rms, 1);
  assert.equal(normalized[0].spectralCentroid, 0);
  assert.equal(normalized[1].spectralCentroid, 0.5);
  assert.equal(normalized[1].spectralFlatness, 1);
  assert.equal(normalized[0].spectralFlatness, 0);
  assert.equal(normalized[0].spectralFlux, 0);
  assert.equal(normalized[1].spectralFlux, 1);
  assert.deepEqual(normalized[2].mfcc, [5, 6]);
});

test('seam blending interpolates toward the first column', () => {
  const from = { rms: 0, spectralCentroid: 0.2, spectralSpread: 0.4, spectralFlatness: 0.6, spectralFlux: 0.8, mfcc: [0, 10] };
  const to = { rms: 1, spectralCentroid: 0.4, spectralSpread: 0.5, spectralFlatness: 0.7, spectralFlux: 1, mfcc: [4, 20] };
  const blended = blendVisualRows(from, to, 0.5);
  assert.equal(blended.rms, 0.5);
  assert.equal(blended.spectralCentroid, 0.30000000000000004);
  assert.deepEqual(blended.mfcc, [2, 15]);
});

test('Perlin-like spark noise is deterministic and stays in 0..1', () => {
  const values = [];
  for (let x = 0; x < 20; x++) {
    for (let y = 0; y < 10; y++) {
      const value = noise2(x * 0.13, y * 0.21);
      assert.ok(value >= 0 && value <= 1);
      values.push(value);
    }
  }
  assert.equal(noise2(0.13 * 3, 0.21 * 5), noise2(0.39, 1.05));
  assert.ok(Math.max(...values) - Math.min(...values) > 0.2);
});

test('dataset holds 240 rows and re-normalizes cleanly', () => {
  assert.equal(raw.rawFeatures.length, 240);
  for (const frame of raw.rawFeatures) {
    assert.equal(frame.mfcc.length, 13);
    for (const key of ['rms', 'spectralCentroid', 'spectralSpread', 'spectralFlatness']) {
      assert.ok(Number.isFinite(frame[key]), `${key} must be finite`);
    }
  }
  const data = prepareAudioWeave(raw.rawFeatures);
  assert.equal(data.normalized.length, 240);
  assert.equal(data.rowProfile.length, CONFIG.rows);
  assert.equal(data.segments.length, 6);
  assert.deepEqual(data.normalized[17].mfcc, raw.rawFeatures[17].mfcc);
  for (const row of data.normalized) {
    for (const key of ['rms', 'spectralCentroid', 'spectralSpread', 'spectralFlatness', 'spectralFlux']) {
      assert.ok(row[key] >= 0 && row[key] <= 1, `${key} in unit interval`);
    }
  }
  const rms = data.normalized.map((row) => row.rms);
  assert.ok(Math.min(...rms) <= 1e-9);
  assert.ok(Math.max(...rms) >= 1 - 1e-9);
  assert.ok(data.rowProfile[0].mfcc > 0.95);
  assert.ok(data.rowProfile[2].mfcc > 0.5);
});

test('p5 hue mapping runs from magenta 322 to cyan 185', () => {
  assert.ok(Math.abs(mapRange(0, 0, 1, 322, 185) - 322) < 1e-9);
  assert.ok(Math.abs(mapRange(1, 0, 1, 322, 185) - 185) < 1e-9);
  const magenta = hsvToRgb(322, 82, 100);
  const cyan = hsvToRgb(185, 82, 100);
  assert.ok(magenta[0] > magenta[1] && magenta[2] > magenta[1]);
  assert.ok(cyan[2] > cyan[0] && cyan[1] > cyan[0]);
});

test('monoCss collapses every p5 colour into a neutral grey', () => {
  for (let h = 0; h <= 360; h += 15) {
    const css = monoCss(h, 90, 100, 0.8);
    const match = css.match(/^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/);
    assert.ok(match, 'mono format');
    assert.equal(match[1], match[2]);
    assert.equal(match[2], match[3]);
  }
});

test('drawWeaveColumn draws 20 energy-scaled cells and the MFCC accent rule', () => {
  const normalized = Array.from({ length: 240 }, () => ({
    rms: 0.5,
    spectralCentroid: 0.2,
    spectralSpread: 0.5,
    spectralFlatness: 0.1,
    spectralFlux: 0,
    mfcc: Array.from({ length: 13 }, () => 60)
  }));
  const fills = [];
  const strokes = [];
  const pg = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect(x, y, w, h) {
      fills.push({ style: this.fillStyle, x, y, w, h });
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      strokes.push(this.strokeStyle);
    }
  };
  drawWeaveColumn(pg, 0, 1000 / 240, 430 / 20, normalized);
  // 20 cells + one cyan accent on every even row because MFCC is fully clamped to 1
  assert.equal(fills.length, 30);
  for (const entry of fills) {
    const match = entry.style.match(/^rgba\((\d+),(\d+),(\d+),/);
    assert.ok(match, 'grey fill');
    assert.equal(match[1], match[2]);
    assert.equal(match[2], match[3]);
  }
  const accent = monoCss(185, 85, 100, 235 / 255);
  assert.equal(fills.filter((entry) => entry.style === accent).length, 10);
  const cellStyle = fills.find((entry) => entry.style !== accent).style;
  const expected = monoCss(mapRange(0.2, 0, 1, 322, 185), 82, mapRange(0.5, 0, 1, 58, 100), mapRange(0.1, 0, 1, 218, 255) / 255);
  assert.equal(cellStyle, expected);
  assert.equal(strokes.length, 1); // column divider every 4 columns
});

test('audio is controlled through the Web Audio engine', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.equal(/<audio/i.test(html), false);
  assert.equal(/AudioContext/.test(html), false);
});

test('the mic and refresh buttons are textless and there is no audio file input or drop handler', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const desk = fs.readFileSync(path.join(root, 'src/listening-desk.js'), 'utf8');
  for (const id of ['record', 'refresh']) {
    const button = html.match(new RegExp('<button id="' + id + '".*?</button>', 's'))?.[0];
    assert.ok(button);
    assert.match(button, /aria-label="[^"]+"/);
    assert.match(button, /<svg/);
    assert.equal(button.replace(/<[^>]*>/g, '').trim(), '');
  }
  assert.doesNotMatch(html, /audio-upload|audio-file|type="file"|<audio/i);
  assert.doesNotMatch(desk, /bindUploads|importTakes|dragover|dataTransfer|audio-upload/);
});
