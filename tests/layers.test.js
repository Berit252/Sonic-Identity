import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { floatingPlaces } from '../src/listening-tiles.js';
import { mulberry32 } from '../src/block-textures.js';
import { FieldAudio } from '../src/field-audio.js';
import { PRESETS, VISIBLE_TILES, presetDeck, VOICE_COLOR, nextLayers, mixGains } from '../src/layers.js';
import { Microphone } from '../src/microphone.js';

test('only the latest two sources and colors survive any sequence of additions', () => {
  const block = { recording: 'garden' };
  const takes = [...PRESETS, { color: VOICE_COLOR, label: 'Voice' }, { color: VOICE_COLOR, label: 'Voice' }];
  for (let i = 0; i < takes.length; i++) {
    const take = { ...takes[i], local: { id: i } };
    const pair = nextLayers(block, take);
    assert.equal(pair.length, 2);
    if (i === 0) assert.equal(pair[0].recording, 'garden');
    else {
      assert.equal(pair[0], block.layers[1]);
      assert.equal(pair[0].local.id, i - 1);
      assert.ok(pair.every((layer) => !layer.recording));
    }
    assert.equal(pair[1].local, take.local);
    assert.notEqual(pair[0].color, pair[1].color);
    block.layers = pair;
  }
  assert.deepEqual(mixGains(1), [1]);
  assert.deepEqual(mixGains(2), [0.2, 0.8]);
  assert.throws(() => mixGains(3), RangeError);
});

test('the original pigment survives the first mix and repeated takes stay in the same hue', () => {
  const palette = ['#3a1211', '#ffffff', '#d69b37'];
  const block = { recording: 'shout', mesh: { userData: { design: { palette } } } };
  const voice = { label: 'Voice', color: VOICE_COLOR, local: {} };
  block.layers = nextLayers(block, voice);
  assert.equal(block.layers[0].color, palette[2]);
  assert.equal(block.layers[1].color, voice.color);
  const [old, fresh] = nextLayers(block, voice);
  assert.equal(old.color, voice.color);
  assert.notEqual(fresh.color, old.color);
  for (const i of [1, 3, 5]) {
    const a = parseInt(old.color.slice(i, i + 2), 16);
    const b = parseInt(fresh.color.slice(i, i + 2), 16);
    assert.ok(Math.abs(b - 0.74 * a) <= 0.5);
  }
});

test('all archived cubes have unique audio, patterns, colors and credits', () => {
  const base = new URL('../public/presets/', import.meta.url);
  const credits = readFileSync(new URL('CREDITS.md', base), 'utf8');
  assert.equal(PRESETS.length, 25);
  assert.equal(PRESETS.filter(p=>p.original).length, 6);
  for (const key of ['file', 'tile', 'color', 'label']) {
    assert.equal(new Set(PRESETS.map((p) => p[key])).size, PRESETS.length);
  }
  const hashes = new Set();
  for (const p of PRESETS) {
    const bytes = readFileSync(new URL(p.file, base));
    assert.ok(bytes.length > 0);
    hashes.add(createHash('sha256').update(bytes).digest('hex'));
    assert.ok(credits.includes('| ' + p.label + ' | ' + p.file + ' |'));
  }
  assert.equal(hashes.size, PRESETS.length);
});

test('refresh changes all six sounds and visits the whole collection before cycling', () => {
  assert.equal(VISIBLE_TILES, 6);
  for (let seed = 0; seed < 12; seed++) {
    const draw = presetDeck(mulberry32(seed));
    let previous = [];
    const cycle = [];
    for (let round = 0; round < 40; round++) {
      const group = draw();
      assert.equal(group.length, VISIBLE_TILES);
      assert.equal(new Set([...previous, ...group]).size, previous.length + group.length);
      previous = group;
      cycle.push(...group);
      if (cycle.length >= PRESETS.length) {
        assert.deepEqual(new Set(cycle.splice(0, PRESETS.length)), new Set(PRESETS));
      }
    }
  }
});

test('the six tiles have separate hit areas in landscape and portrait', () => {
  for (const screen of [
    [1280, 720, false, 234, 488],
    [820, 655, false, 212, 432],
    [390, 844, true, 145, 746],
    [320, 568, true, 106, 491]
  ]) {
    const [width, height] = screen;
    const places = floatingPlaces(...screen);
    assert.equal(places.length, VISIBLE_TILES);
    const radius = (p) => Math.max(22, p.size * 0.525) + p.size * (screen[2] ? 0.1 : 0.17);
    for (const [i, p] of places.entries()) {
      assert.ok(Math.min(p.x, p.y, width - p.x, height - p.y) >= radius(p));
      for (const q of places.slice(i + 1)) {
        assert.ok(Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y)) > radius(p) + radius(q));
      }
    }
  }
});

// Minimal audio graph records connections, scheduling and disconnections.
function engine() {
  const param = () => ({
    value: 1,
    setValueAtTime() {},
    setTargetAtTime(value) {
      this.value = value;
    }
  });
  const node = () => ({
    gain: param(),
    pan: param(),
    connect(target) {
      this.target = target;
      return target;
    },
    disconnect() {
      this.disconnected = true;
    },
    getFloatTimeDomainData() {},
    start(time) {
      this.at = time;
    },
    stop(time) {
      this.stopped = time;
    }
  });
  const createBuffer = (_, size, sampleRate) => ({
    duration: size / sampleRate,
    sampleRate,
    getChannelData() {
      return new Float32Array(size);
    },
    copyToChannel() {}
  });
  const audio = new FieldAudio((b, error) => {
    throw error;
  });
  audio.ctx = {
    currentTime: 0.15,
    createGain: node,
    createBufferSource: node,
    createAnalyser: node,
    createStereoPanner: node,
    createBuffer
  };
  audio.master = node();
  audio.tower = node();
  return audio;
}

test('unequal loops share a clock, gain ratio and panner through every time effect', async () => {
  const audio = engine();
  const layer = (size) => ({ local: audio.ctx.createBuffer(1, size, 8000) });
  const b = { layers: [layer(48000), layer(80000)], level: 0 };
  await audio.start(b);
  const old = audio.voices.get(b);
  const [a, c] = old.tracks;
  const initial = old.tracks.map(t => t.source.player);
  for (const y of [0, 0.35, 0.8, 1, -0.7, 0]) {
    audio.ctx.currentTime += 0.2;
    audio.position(b, 0.4, y, 0.56);
    for (const [i, track] of old.tracks.entries()) {
      if (y > 0) assert.equal(track.source.player, initial[i]);
      assert.equal(track.source.player.buffer.duration, track.buffer.duration);
      assert.equal(track.source.mode, y < 0 ? 'reverse' : 'straight');
    }
    assert.equal(a.source.player.at, c.source.player.at);
    assert.equal(a.mix.gain.value, 0.2);
    assert.equal(c.mix.gain.value, 0.8);
    assert.equal(a.mix.target, old.volume);
    assert.equal(c.mix.target, old.volume);
    assert.ok(old.tracks.every((t) => t.source.player.loop));
  }
  b.layers = [b.layers[1], layer(55000)];
  await audio.start(b);
  assert.equal(old.panner.disconnected, true);
  for (const t of old.tracks) assert.equal(t.source.player.stopped, audio.ctx.currentTime);
  assert.equal(audio.voices.size, 1);
  assert.deepEqual(
    audio.voices.get(b).tracks.map((t) => t.buffer),
    b.layers.map((l) => l.local)
  );
  audio.stop(b, true);
});

test('both tracks pan together from full left to full right without changing the mix', async () => {
  const audio = engine();
  const layers = [1, 2].map((i) => ({ local: audio.ctx.createBuffer(1, 8000 * i, 8000) }));
  const block = { layers, level: 0 };
  await audio.start(block);
  const voice = audio.voices.get(block);
  for (const x of [-1, -0.94, -0.8, 0, 0.8, 0.94, 1]) {
    audio.position(block, x, 0, 1);
    assert.equal(voice.panner.pan.value, x);
    assert.deepEqual(
      voice.tracks.map((t) => t.mix.gain.value),
      [0.2, 0.8]
    );
  }
  audio.stop(block, true);
});

test('a stale load cannot resurrect a dropped recording', async () => {
  const audio = engine();
  let finish;
  audio.load = (l) =>
    l.local ??
    new Promise((resolve) => {
      finish = resolve;
    });
  const b = { recording: 'street' };
  const earlier = audio.start(b);
  b.layers = [
    { local: audio.ctx.createBuffer(1, 24000, 8000) },
    { local: audio.ctx.createBuffer(1, 16000, 8000) }
  ];
  await audio.start(b);
  const current = audio.voices.get(b);
  finish(audio.ctx.createBuffer(1, 12000, 8000));
  await earlier;
  assert.equal(audio.voices.get(b), current);
  assert.equal(current.tracks.length, 2);
  audio.stop(b);
});

test('cancelling a pending microphone request stops a late stream before encoding', async (t) => {
  const mic = new Microphone();
  let grant,
    closed = 0;
  mic.getStream = () =>
    new Promise((resolve) => {
      grant = resolve;
    });
  const before = globalThis.window;
  globalThis.window = {
    MediaRecorder: class {
      constructor() {
        assert.fail('unexpected capture');
      }
    }
  };
  t.after(() => {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  });
  const task = mic.capture(() => assert.fail('unexpected start'));
  mic.stop(true);
  grant({
    getTracks: () => [
      {
        stop() {
          closed++;
        }
      }
    ]
  });
  assert.equal(await task, null);
  assert.equal(closed, 1);
});
