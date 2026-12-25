import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticate, currentListener, rememberPattern } from '../src/account.js';
import { phoneLayout, phoneSamples, limitY, soundY } from '../src/mobile-layout.js';
import { playbackAt } from '../src/field-audio.js';
import { VISIBLE_TILES } from '../src/layers.js';
import { tileDesign } from '../src/tile-patterns.js';
import { FINISHES } from '../src/echo-box.js';
import { colorSlots, paintedDesign } from '../src/tile-editor.js';

test('local profiles check the password, expire and retain a separate pattern per listener', async (t) => {
  const storage = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, text) => storage.set(key, text)
    }
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const pass = 'test-only-password';
  assert.equal(currentListener(), null);
  assert.match(await authenticate('a', pass, true), /2–24/);
  assert.match(await authenticate('Echo', 'short', true), /8 characters/);
  assert.match(await authenticate('Echo', pass, false), /No such account/);
  assert.equal(await authenticate(' Echo ', pass, true), '');
  const first = currentListener();
  assert.equal(first.name, 'Echo');
  assert.ok(!Array.from(storage.values()).join('').includes(pass));
  assert.match(await authenticate('echo', pass, true), /taken/);
  rememberPattern(5, ['#0099cc', null, '#aabbcc']);
  storage.delete('sonic.session.v1');
  assert.equal(currentListener(), null);
  assert.match(await authenticate('echo', 'not-the-pass', false), /Incorrect/);
  assert.equal(currentListener(), null);
  assert.equal(await authenticate('Echo2', pass, true), '');
  assert.notEqual(currentListener().digest, first.digest);
  assert.equal(currentListener().pattern, undefined);
  rememberPattern(3);
  assert.equal(await authenticate('ECHO', pass, false), '');
  assert.equal(currentListener().pattern, 5);
  assert.deepEqual(currentListener().colors, ['#0099cc', null, '#aabbcc']);
  storage.set('sonic.session.v1', JSON.stringify({ name: 'Echo', until: Date.now() - 1 }));
  assert.equal(currentListener(), null);
});

test('each editable region changes independently without changing the original Shanghai stencil', () => {
  for (const [, , id] of FINISHES) {
    const source = tileDesign(id);
    const slots = colorSlots(source);
    assert.ok(slots.length >= 3 && slots.length <= 5);
    for (const { slot, index } of slots) {
      const colors = [];
      colors[slot] = '#1a8cd4';
      const result = paintedDesign(source, colors);
      assert.deepEqual(result.palette, source.palette.with(index, '#1a8cd4'));
      assert.deepEqual(source, tileDesign(id));
      assert.deepEqual(paintedDesign(source, []), source);
    }
  }
});

test('portrait samples leave space for the controls and have separate finger targets', () => {
  for (const [width, height, top, bottom] of [
    [320, 568, 88, 65], [375, 667, 99, 68], [390, 844, 146, 102],
    [430, 932, 158, 102], [768, 1024, 136, 88]
  ]) {
    const layout = phoneLayout(width, top, height - bottom);
    const samples = phoneSamples(width, layout);
    assert.equal(samples.length, VISIBLE_TILES);
    const radius = Math.max(22, layout.pitch * 0.455) + samples[0].size * 0.037;
    assert.ok(samples[0].x >= radius);
    assert.ok(samples.at(-1).x + radius <= width);
    assert.ok(layout.pitch > 2 * radius);
    assert.ok(layout.y - radius > layout.bottom);
    assert.ok(layout.y + radius < height - bottom);
    assert.ok(layout.top >= top && layout.height > height / 2);
  }
});

test('a parked block stays within reach and both extremes of the sound range still work', () => {
  const h = 844;
  const layout = phoneLayout(390, 146, 742);
  const high = limitY(1, h, layout), low = limitY(-1, h, layout);
  assert.ok((1 - high) * h / 2 > layout.top);
  assert.ok((1 - low) * h / 2 < layout.bottom);
  const sound = (p) => playbackAt(0, soundY(p, h, layout));
  assert.equal(sound(high).mode, 'repeat');
  assert.equal(sound(high).seconds, playbackAt(0, 1).seconds);
  assert.equal(sound((high + low) / 2).mode, 'straight');
  assert.equal(sound(low).mode, 'reverse');
  assert.equal(limitY(0.8, h, null), 0.8);
  assert.equal(soundY(-0.5, h, null), -0.5);
});
