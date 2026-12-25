import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeSamples } from '../src/audio-analysis.js';
import {
  deriveAudioPaintPlan,
  makeWarmTintOffset,
  normalizeMfccVector,
  scorePaintUnit,
  warmTintForUnit
} from '../src/warm-paint.js';

function makeSine(freq, sampleRate, seconds, amplitude = 0.3) {
  const length = Math.floor(seconds * sampleRate);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    out[i] = amplitude * Math.sin(2 * Math.PI * freq * t);
  }
  return out;
}

function makeNoise(sampleRate, seconds, amplitude = 0.16) {
  const length = Math.floor(seconds * sampleRate);
  const out = new Float32Array(length);
  let state = 0x1234abcd;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    out[i] = amplitude * ((state / 4294967296) * 2 - 1);
  }
  return out;
}

test('PCM analysis extracts finite multi-feature data and 13 MFCCs', () => {
  const sr = 16000;
  const voice = analyzeSamples(makeSine(320, sr, 1.5, 0.34), sr);
  assert.equal(voice.mfcc.length, 13);
  assert.equal(voice.frames > 10, true);
  assert.ok(voice.sampleRate === sr);
  assert.ok(voice.duration > 1.49 && voice.duration < 1.51);
  assert.ok(Number.isFinite(voice.centroidHz));
  assert.ok(voice.centroidHz > 250 && voice.centroidHz < 420);
  assert.ok(voice.spreadHz > 0);
  assert.ok(voice.flatness < 0.2);
  assert.ok(voice.rmsDb < 0 && voice.rmsDb > -15);
  assert.ok(voice.loudness > 0.75 && voice.loudness <= 1);
  assert.equal(voice.kind, 'voice');
  for (const value of voice.mfcc) assert.ok(Number.isFinite(value));
});

test('spectral centroid and flatness separate bright noise from a low tone', () => {
  const sr = 16000;
  const low = analyzeSamples(makeSine(140, sr, 1.2, 0.3), sr);
  const bright = analyzeSamples(makeSine(2600, sr, 1.2, 0.25), sr);
  const noise = analyzeSamples(makeNoise(sr, 1.2, 0.16), sr);

  assert.ok(low.centroidHz < 250);
  assert.ok(bright.centroidHz > 2000);
  assert.ok(noise.centroidHz > bright.centroidHz);
  assert.ok(noise.flatness > bright.flatness * 4);
  assert.ok(noise.zcr > bright.zcr);
  assert.equal(noise.kind, 'ambient');

  const lowPlan = deriveAudioPaintPlan(low);
  const noisePlan = deriveAudioPaintPlan(noise);
  assert.ok(lowPlan.hue < noisePlan.hue);
  assert.ok(lowPlan.saturation > noisePlan.saturation);
  assert.ok(lowPlan.hue >= 6 && noisePlan.hue <= 52);
  assert.ok(lowPlan.faceCount >= 2 && lowPlan.faceCount <= 8);
});

test('analysis truncates at 15 seconds and tracks loudness', () => {
  const sr = 8000;
  const long = analyzeSamples(makeSine(440, sr, 16, 0.25), sr);
  assert.equal(long.truncated, true);
  assert.equal(Math.round(long.duration), 15);
  const quiet = analyzeSamples(makeSine(440, sr, 1, 0.04), sr);
  const loud = analyzeSamples(makeSine(440, sr, 1, 0.55), sr);
  assert.ok(quiet.loudness < loud.loudness);
});

test('warm plan follows centroid, flatness, duration and energy', () => {
  const base = {
    centroidHz: 900,
    spreadHz: 1200,
    flatness: 0.12,
    zcr: 0.08,
    flux: 0.08,
    loudness: 0.5,
    duration: 4,
    mfcc: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
  };
  const darkPlan = deriveAudioPaintPlan({ ...base, centroidHz: 200 });
  const brightPlan = deriveAudioPaintPlan({ ...base, centroidHz: 3200 });
  const noisyPlan = deriveAudioPaintPlan({ ...base, flatness: 0.8, zcr: 0.45 });
  const longPlan = deriveAudioPaintPlan({ ...base, duration: 15, loudness: 1 });
  const quietPlan = deriveAudioPaintPlan({ ...base, loudness: 0.2 });
  assert.ok(darkPlan.hue < brightPlan.hue);
  assert.ok(noisyPlan.saturation < brightPlan.saturation);
  assert.ok(longPlan.faceCount >= deriveAudioPaintPlan(base).faceCount);
  assert.ok(longPlan.faceCount <= 8);
  assert.ok(longPlan.boost > quietPlan.boost);
});

test('MFCC timbre fingerprints choose different faces and tints stay warm', () => {
  const mfcc = [3, -1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const planA = { ...deriveAudioPaintPlan({ centroidHz: 800, flatness: 0.15, loudness: 0.4, duration: 3, mfcc }) };
  planA.audioVector = normalizeMfccVector([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const planB = { ...planA, audioVector: normalizeMfccVector([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) };
  const units = [
    { kind: 'wall', signature: normalizeMfccVector([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { kind: 'wall', signature: normalizeMfccVector([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }
  ];
  assert.ok(scorePaintUnit(units[0], planA) > scorePaintUnit(units[1], planA));
  assert.ok(scorePaintUnit(units[1], planB) > scorePaintUnit(units[0], planB));
  assert.equal(normalizeMfccVector(mfcc).length, 13);
  assert.ok(Math.abs(normalizeMfccVector(mfcc).reduce((a, b) => a + b * b, 0) - 1) < 1e-9);

  const warm = makeWarmTintOffset(28, 0.8, 1.2);
  assert.ok(warm[0] > warm[2]);
  const factor = warm.map((v) => v + 1);
  const luma = factor[0] * 0.2126 + factor[1] * 0.7152 + factor[2] * 0.0722;
  assert.ok(Math.abs(luma - 1.2) < 1e-6);
  const tinted = warmTintForUnit(planA, units[0]);
  assert.ok(tinted[0] > tinted[2]);
});
