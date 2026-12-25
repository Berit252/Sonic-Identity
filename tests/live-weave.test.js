import test from 'node:test';
import assert from 'node:assert/strict';
import { BANDS, STRIDE, MixMeter } from '../src/live-weave.js';
import { scopeSize, ScopeMotion } from '../src/scope.js';
import { COLUMNS, SLICES, FREQUENCIES, SignalRaster } from '../src/signal-raster.js';
import { floatingPlaces } from '../src/listening-tiles.js';

// Provide the same time and frequency arrays a stereo Web Audio tap returns.
// Each side can carry an independent tone, broadband signal or silence.
function mix(sampleRate = 48000) {
  const node = () => ({
    outputs: [],
    connect(target, channel = 0) {
      this.outputs[channel] = target;
      return target;
    }
  });
  const ctx = {
    sampleRate,
    state: 'running',
    currentTime: 1,
    createGain: node,
    createChannelSplitter: node,
    createAnalyser: () => ({
      ...node(),
      amplitude: 0.08,
      bin: 8,
      reads: 0,
      getFloatTimeDomainData(data) {
        this.reads++;
        data.fill(this.amplitude);
      },
      getFloatFrequencyData(data) {
        data.fill(this.bin === null ? -65 : -Infinity);
        if (this.bin !== null) data[this.bin] = -30;
      }
    })
  };
  const output = node();
  const meter = new MixMeter(ctx, output);
  const [left, right] = output.outputs[0].outputs[0].outputs;
  const bytes = new Uint8Array(STRIDE * 2 * 4);
  const row = (ear) => bytes.subarray(ear * STRIDE * 4, (ear + 1) * STRIDE * 4);
  return { ctx, meter, left, right, bytes, row };
}

function loudest(row) {
  let best = 0;
  for (let i = 1; i < BANDS; i++) if (row[i * 4] > row[best * 4]) best = i;
  return best;
}

test('two parallel analysis channels detect independent peaks without a second speaker path', () => {
  for (const rate of [44100, 48000, 96000]) {
    const { meter, left, right, bytes, row } = mix(rate);
    assert.equal(left.outputs.length + right.outputs.length, 0);
    right.bin = 160;
    right.amplitude = 0.02;
    assert.ok(meter.update(bytes, true));
    assert.ok(loudest(row(0)) < loudest(row(1)));
    const meta = 4 * BANDS;
    assert.ok(row(0)[meta] > row(1)[meta]);
    assert.ok(row(0)[meta + 1] < row(1)[meta + 1]);
    assert.notEqual(row(0)[2], row(1)[2]);
  }
});

test('identical sounds mirror each other, a fully panned sound leaves one side dark', () => {
  const { meter, ctx, left, bytes, row } = mix();
  meter.update(bytes, true);
  assert.deepEqual(row(0), row(1));
  left.amplitude = 0;
  ctx.currentTime += 0.06;
  meter.update(bytes, true);
  assert.ok(row(0).every((v) => v === 0));
  assert.ok(row(1)[4 * loudest(row(1))] > 0);
});

test('a broadband signal has more spread and flatness than a single peak', () => {
  const { meter, right, bytes, row } = mix();
  right.bin = null;
  meter.update(bytes, true);
  assert.ok(row(1).at(-2) > row(0).at(-2));
  assert.ok(row(1).at(-1) > row(0).at(-1));
});

test('idle frames skip audio reads and texture uploads, including after a stop or suspension', () => {
  const { meter, ctx, left, bytes } = mix();
  assert.equal(meter.update(bytes, false), false);
  assert.equal(left.reads, 0);
  assert.equal(meter.update(bytes, true), true);
  ctx.currentTime += 0.04;
  assert.equal(meter.update(bytes, true), false);
  assert.equal(left.reads, 1);
  ctx.currentTime += 0.02;
  assert.equal(meter.update(bytes, true), true);
  ctx.currentTime += 0.18;
  assert.equal(meter.update(bytes, false), true);
  assert.ok(bytes.every((v) => v === 0));
  assert.equal(meter.update(bytes, false), false);
  assert.equal(left.reads, 2);
  assert.equal(meter.update(bytes, true, true), true);
  ctx.currentTime += 0.07;
  assert.equal(meter.update(bytes, true, true), false);
  ctx.currentTime += 0.02;
  assert.equal(meter.update(bytes, true, true), true);
  ctx.state = 'suspended';
  assert.equal(meter.update(bytes, true), true);
  assert.ok(bytes.every((v) => v === 0));
  assert.equal(meter.update(bytes, true), false);
  assert.equal(left.reads, 4);
});

test('the scope is centred behind the tower and portrait presets clear the loops', () => {
  for (const [w, h] of [[1280, 720], [2560, 1080], [390, 844], [703, 899], [320, 568]]) {
    const portrait = w <= h;
    const size = scopeSize(w, h, portrait);
    assert.ok(size.width < w && size.width > Math.min(w * 0.5, h));
    assert.ok(size.height > h * 0.1 && size.height <= h * 0.31);
    if (portrait) {
      for (const p of floatingPlaces(w, h, true, 115, h - 90)) {
        assert.ok(Math.abs(p.y - h / 2) - p.size * 0.62 > size.height / 2);
      }
    }
  }
});

test('full stereo windows preserve both polarities, spectral peaks and fixed history', () => {
  const { ctx, meter, left, right } = mix();
  const raster = new SignalRaster();
  const { lines, features, spectra } = raster;
  left.getFloatTimeDomainData = (data) => {
    data.fill(0.04);
    data[0] = -0.9;
    data[4095] = 0.9;
  };
  right.bin = 366;
  function sample() {
    assert.ok(meter.update(features, true));
    raster.capture(meter);
  }
  sample();
  assert.equal(meter.channels[0].wave.length, 4096);
  assert.equal(meter.channels[1].db.length, 2048);
  assert.equal(meter.sampleSpan, 2400);
  assert.equal(COLUMNS, 2048);
  assert.ok(lines[1] > lines[0]);
  assert.ok(lines[(COLUMNS / 2 - 1) * 4] > lines[0]);
  assert.equal(lines[4 * COLUMNS + 1], 255);
  assert.equal(lines[4 * COLUMNS + COLUMNS * 2 - 4], 255);
  assert.ok(FREQUENCIES > BANDS * 4);
  assert.ok(raster.edges.every((v, i, a) => i === 0 || v > a[i-1]));
  const row = (bin, ear) => (2 * (raster.edges.findIndex(k => k > bin) - 1) + ear) * SLICES;
  const first = row(left.bin, 0);
  const second = row(right.bin, 1);
  assert.ok(spectra[first] > 0 && spectra[second] > 0);
  assert.equal(spectra[row(left.bin, 1)], 0);

  ctx.currentTime += 0.06;
  left.bin = 112;
  right.amplitude = 0;
  sample();
  assert.equal(meter.sampleSpan, 2880);
  assert.ok(spectra[first] > 0 && spectra[first + 2] > 0);
  assert.equal(spectra[first + 1], 0);
  assert.ok(spectra[row(left.bin, 0) + 1] > 0);
  assert.equal(spectra[second], 0);
  assert.ok(lines.subarray(COLUMNS * 2, COLUMNS * 4).every(v => v === 0));
  assert.ok(lines.subarray(COLUMNS * 6).every(v => v === 0));

  for (let i = 0; i < SLICES; i++) {
    ctx.currentTime += 0.09;
    sample();
  }
  assert.equal(meter.sampleSpan, 4096);
  assert.equal(spectra[first], 0);
  ctx.currentTime += 0.2;
  assert.ok(meter.update(features, false));
  raster.capture(meter);
  assert.equal(raster.cursor, 0);
  assert.ok(lines.every(v => v === 0) && spectra.every(v => v === 0));
});

test('the red sweep follows the waveform and settles to a fixed rest on silence', () => {
  const { ctx, meter, left, right, bytes } = mix();
  const sweep = new ScopeMotion();
  sweep.advance(1 / 60);
  const rest = sweep.points.slice();
  assert.equal(sweep.advance(1 / 60), false);
  right.amplitude = 0;
  meter.update(bytes, true);
  sweep.sample(meter.channels, bytes, false);
  sweep.advance(1 / 60);
  const first = sweep.points.slice();
  assert.notDeepEqual(first, rest);
  assert.ok(sweep.light > 0 && first.every(Number.isFinite));
  for (let i = 0; i < sweep.target.length; i += 2) {
    if (sweep.rest[i] > 0) {
      assert.equal(sweep.target[i], sweep.rest[i]);
      assert.equal(sweep.target[i+1], sweep.rest[i+1]);
    }
  }
  const firstTarget = sweep.target.slice();
  ctx.currentTime += 0.06;
  left.amplitude *= -1;
  meter.update(bytes, true);
  sweep.sample(meter.channels, bytes, false);
  assert.notDeepEqual(sweep.target, firstTarget);
  sweep.advance(1 / 60);
  assert.notDeepEqual(sweep.points, first);
  sweep.sample(meter.channels, bytes, true);
  sweep.advance(1 / 60, true);
  assert.deepEqual(sweep.points, rest);
  assert.ok(sweep.light > 0);
  ctx.currentTime += 0.2;
  meter.update(bytes, false);
  sweep.sample(meter.channels, bytes, false);
  for (let i = 0; i < 50; i++) sweep.advance(1 / 60);
  assert.ok(sweep.light < 0.001);
  assert.equal(sweep.advance(1 / 60), false);
  assert.deepEqual(sweep.points, rest);
});
