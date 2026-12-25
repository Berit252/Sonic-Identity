import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { StackLayout, screenPoint, ROW_STEP, LANE_WIDTH, exchange } from '../src/stack-rules.js';
import { footprint, topAt } from '../src/placement-guides.js';
import { playbackAt } from '../src/field-audio.js';
import { mulberry32 } from '../src/block-textures.js';
import { SoundStack } from '../src/sound-stack.js';
import { ListeningDesk } from '../src/listening-desk.js';

function tower() {
  const blocks = Array.from({ length: 54 }, (_, id) => {
    const layer = Math.floor(id / 3),
      slot = id % 3;
    const rotation = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      (Math.PI / 2) * (layer % 2)
    );
    const position = new THREE.Vector3(0, -2.564 + ROW_STEP * layer, (slot - 1) * LANE_WIDTH).applyQuaternion(
      rotation
    );
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation);
    return { id, home: { id, layer, slot, position, rotation, axis }, recording: 'clip-' + id };
  });
  return new StackLayout(blocks);
}

function checkBoard(layout) {
  const blocks = layout.blocks;
  const slots = layout.rows.flat();
  const reservations = blocks.map((b) => b.slot).filter(Boolean);
  assert.equal(new Set(reservations).size, reservations.length);
  assert.ok(reservations.every((s) => slots.includes(s)));
  assert.equal(new Set(slots.map((s) => s.id)).size, slots.length);
  assert.equal(slots.length, layout.holes.length + blocks.filter((b) => !b.loose).length);
  for (const [i, row] of layout.rows.entries()) {
    assert.equal(row.length, 3);
    assert.equal(row[0].layer, layout.bottom + i);
    assert.ok(row.some((s) => !layout.holes.includes(s)));
  }
  for (const b of blocks) {
    assert.ok(b.loose || (b.slot && !layout.holes.includes(b.slot)));
    assert.equal(b.recording, 'clip-' + b.id);
  }
}

test('one crosswise course opens at a time and a cleared middle row lifts only what was below', () => {
  const layout = tower();
  const b = layout.blocks;
  const initial = b[0].home.position.clone();
  const untouched = b[22].slot;
  b[15].layers = ['previous', 'new'];
  assert.deepEqual(
    layout.targets.map((s) => s.layer),
    [18, 18, 18]
  );
  assert.ok(Math.abs(layout.targets[0].axis.dot(b[53].slot.axis)) < 0.01);
  layout.place(b[16], layout.targets[1]);
  assert.deepEqual(
    layout.targets.map((s) => s.slot),
    [0, 2]
  );
  layout.place(b[15], layout.targets[0]);
  assert.equal(layout.targets.length, 1);
  assert.equal(b[0].slot, b[0].home);
  layout.place(b[17], layout.targets[0]);
  assert.equal(layout.top, 18);
  assert.equal(layout.bottom, 1);
  assert.equal(b[0].slot.layer, 1);
  assert.deepEqual(b[0].slot.position, initial.clone().add(new THREE.Vector3(0, ROW_STEP, 0)));
  assert.deepEqual(b[0].home.position, initial);
  assert.equal(b[22].slot, untouched);
  assert.equal(layout.targets[0].layer, 19);
  assert.equal(layout.targets.length, 3);
  checkBoard(layout);
  layout.reset();
  assert.equal(layout.top, 17);
  assert.ok(b.every((block) => block.slot === block.home && !block.loose));
  assert.deepEqual(b[15].layers, ['previous', 'new']);
});

test('a placed block stays audible, then taps pull and retract it along its new slot', () => {
  const layout = tower();
  const b = layout.blocks[15];
  Object.assign(b, {
    mesh: new THREE.Object3D(), edges: { material: {} }, level: 0,
    state: { uPlay: { value: 0 }, uHit: { value: 0 }, uLevel: { value: 0 } }
  });
  const play = Object.assign(Object.create(SoundStack.prototype), {
    blocks: [b], layout, camera: new THREE.OrthographicCamera(), reduced: true,
    voices: [], audio: { voices: new Map(), start() {}, stop() {}, position() {} }
  });
  const gesture = (slot) => {
    const wasOn = b.active;
    play.activate(b);
    play.target = slot ? { slot } : null;
    play.drop({ b, wasOn, pulled: !!slot });
    play.target = null;
    play.update(1 / 60, 1);
    return b.mesh.position.clone().sub(b.slot.position);
  };
  const distance = gesture().length();
  assert.ok(distance > 0);
  assert.equal(gesture().length(), 0);
  for (const destination of [layout.targets[1], b.home]) {
    assert.equal(gesture(destination).length(), 0);
    assert.ok(b.active);
    // Clearing the last block on a course can lift the destination row.
    const slot = b.slot;
    assert.deepEqual(slot.axis, destination.axis);
    for (let i = 0; i < 2; i++) {
      const pull = gesture();
      assert.ok(pull.distanceTo(slot.axis.clone().multiplyScalar(distance)) < 1e-6);
      assert.ok(b.active);
      assert.equal(gesture().length(), 0);
      assert.equal(b.active, false);
      assert.equal(b.slot, slot);
    }
  }
});

test('the phone cue leaves a selected or playing block unlabelled and still guides drops', () => {
  const desk = Object.assign(Object.create(ListeningDesk.prototype), {
    play: {}, tiles: {}, cue: {}
  });
  desk.updateCue();
  assert.equal(desk.cue.textContent, 'Tap a block');
  for (const active of [true, false]) {
    desk.play.focus = { id: 10, active };
    desk.updateCue();
    assert.equal(desk.cue.textContent, '');
  }
  desk.play.drag = { pulled: true };
  desk.play.target = { top: true, slot: {} };
  desk.updateCue();
  assert.equal(desk.cue.textContent, 'Stack on top');
});

test('three floating bricks can clear a row and return without stale sockets', () => {
  const layout = tower();
  const free = layout.blocks.slice(9, 12);
  for (const b of free) layout.float(b, new THREE.Vector2(-1, 0.5));
  assert.equal(layout.bottom, 1);
  assert.equal(layout.top, 17);
  assert.ok(free.every((b) => !b.slot && b.loose));
  checkBoard(layout);
  exchange(free[2], layout.blocks[4]);
  checkBoard(layout);
  for (const b of layout.blocks) layout.putBack(b);
  assert.equal(layout.top, 18);
  assert.equal(layout.holes.length, 0);
  checkBoard(layout);
});

test('a loose reservation is lifted with its neighbours and can exchange with another brick', () => {
  const layout = tower();
  const b = layout.blocks;
  layout.float(b[0], new THREE.Vector2(0.7, 0));
  for (const block of b.slice(3, 6)) layout.place(block, layout.targets[0]);
  assert.equal(b[0].slot.layer, 1);
  const reservation = b[0].slot;
  const substitute = b[12].slot;
  layout.place(b[12], reservation);
  assert.equal(b[0].slot, substitute);
  layout.putBack(b[0]);
  assert.equal(b[0].slot, substitute);
  checkBoard(layout);
});

test('a thousand new storeys reuse the same bricks and keep a bounded board', () => {
  const layout = tower();
  for (let turn = 0; turn < 1000; turn++) {
    const lowest = layout.blocks.filter((b) => b.slot.layer === layout.bottom);
    for (const b of lowest) layout.place(b, layout.targets[0]);
    assert.equal(layout.top, 18 + turn);
    assert.equal(layout.rows.length, 18);
    assert.equal(layout.holes.length, 0);
  }
  checkBoard(layout);
});

test('swaps, free pulls, stacking and returns preserve every block across random moves', () => {
  const layout = tower(),
    rng = mulberry32(100);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];
  for (let i = 0; i < 1100; i++) {
    const b = pick(layout.blocks);
    const move = rng();
    if (move < 0.18 && layout.blocks.filter((piece) => piece.loose).length < 5)
      layout.float(b, new THREE.Vector2(-0.9, 0));
    else if (move < 0.33) exchange(b, pick(layout.blocks));
    else if (move < 0.45 && layout.holes.length) layout.place(b, pick(layout.holes));
    else if (move < 0.6 && layout.blocks.some((b) => b.loose))
      layout.putBack(pick(layout.blocks.filter((b) => b.loose)));
    else layout.place(b, pick(layout.targets));
    checkBoard(layout);
  }
});

test('dashed footprints agree with the actual drop target on wide and portrait screens', () => {
  const layout = tower();
  for (const [width, height] of [
    [1920, 810],
    [1280, 720],
    [390, 844]
  ]) {
    const h = height > width ? 19 : 11.9,
      w = (h * width) / height;
    const camera = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 120);
    const stage = { width, height, camera };
    for (const x of [20, 28, 34]) {
      camera.position.set(x, 21, 27);
      camera.lookAt(0, 2, 0);
      camera.updateMatrixWorld();
      for (const slot of layout.targets) {
        const poly = footprint(slot, stage);
        const point = new THREE.Vector2(
          (poly[0].x + poly[2].x) / width - 1,
          1 - (poly[0].y + poly[2].y) / height
        );
        assert.ok(poly.every((p) => p.x > 0 && p.y > 0 && p.x < width && p.y < height));
        assert.equal(topAt(layout, stage, point, height > width), slot);
      }
      assert.equal(topAt(layout, stage, new THREE.Vector2(-1, 0.9)), null);
    }
  }
});

test('free pulls reach both edges and stereo pan follows the entire screen width', () => {
  for (const x of [-1, -0.97, -0.8, -0.7, 0, 0.5, 0.8, 0.95, 1]) {
    const p = screenPoint(new THREE.Vector2(x, 0));
    assert.equal(p.x, x);
    assert.equal(playbackAt(p.x, p.y).pan, x);
  }
  assert.deepEqual(screenPoint(new THREE.Vector2(-1.7, 2)), new THREE.Vector2(-1, 1));
  assert.deepEqual(screenPoint(new THREE.Vector2(1.7, -2)), new THREE.Vector2(1, -1));
});
