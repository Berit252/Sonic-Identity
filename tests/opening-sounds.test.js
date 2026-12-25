import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OpeningSounds } from '../src/opening-sounds.js';
import { insertionAt, insertionProgress } from '../src/opening.js';

test('the slide and contact each follow the animation once, even after a slow frame', () => {
  const events = [];
  const sounds = Object.assign(Object.create(OpeningSounds.prototype), {
    step: 0, play: (name) => events.push(name)
  });
  for (const t of [0, 0.2, 0.49]) sounds.follow(insertionAt(t).slide);
  assert.deepEqual(events, []);
  for (const t of [0.51, 0.64, 0.69]) sounds.follow(insertionAt(t).slide);
  assert.deepEqual(events, ['slide']);
  for (const t of [0.8, 0.95, 1]) sounds.follow(insertionAt(t).slide);
  assert.deepEqual(events, ['slide', 'seat']);
  sounds.step = 0;
  events.length = 0;
  sounds.follow(1);
  assert.deepEqual(events, ['seat']);
});

test('low frame rates preserve the slot, slide and impact without stretching every step', () => {
  for (const fps of [1, 3, 15, 60]) {
    let progress = 0;
    const positions = [];
    for (let i = 1; i <= 4 * fps && progress < 1; i++) {
      progress = insertionProgress(progress, i / fps);
      positions.push(insertionAt(progress));
    }
    assert.ok(positions.some((p) => p.rise === 1 && p.slide === 0));
    assert.ok(positions.some((p) => p.slide > 0 && p.slide < 0.995));
    assert.equal(progress, 1);
    if (fps >= 15) assert.equal(positions.length, Math.ceil(fps * 2.85));
  }
});

test('an older brush decode cannot play over a later selection', async () => {
  let finish;
  const old = new Promise((resolve) => { finish = resolve; });
  const sounds = Object.assign(Object.create(OpeningSounds.prototype), {
    ctx: {}, serial: 0, clips: { glaze: old, slide: null }
  });
  const first = sounds.play('glaze');
  await sounds.play('slide');
  finish({});
  await first;
  assert.equal(sounds.current, undefined);
});

test('selector cues are short PCM sounds with a clean tail and headroom', () => {
  for (const name of ['glaze', 'slide', 'seat']) {
    const data = readFileSync(new URL('../public/intro/' + name + '.wav', import.meta.url));
    const rate = data.readUInt32LE(24);
    assert.equal(data.readUInt16LE(20), 1);
    assert.equal(data.readUInt16LE(22), 1);
    assert.equal(data.readUInt16LE(34), 16);
    const start = data.indexOf('data') + 8;
    const duration = (data.length - start) / (rate * 2);
    assert.ok(duration > 0.4 && duration < 0.86);
    let peak = 0;
    for (let i = start; i < data.length; i += 2)
      peak = Math.max(peak, Math.abs(data.readInt16LE(i)));
    assert.ok(peak > 2000 && peak < 22000);
    assert.equal(data.readInt16LE(data.length - 2), 0);
  }
});
