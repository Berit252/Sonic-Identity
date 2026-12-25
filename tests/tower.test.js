import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CUBE_ATLAS,
  HORIZONTAL_ATLAS,
  VERTICAL_ATLAS,
  faceSeedFor
} from '../src/block-textures.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FACE_KEYS = ['pz', 'nz', 'py', 'ny', 'px', 'nx'];

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test('tower atlases expose six bounded, non-overlapping faces', () => {
  const expectedRoles = {
    horizontal: { pz: 'long', nz: 'long', py: 'top', ny: 'top', px: 'end', nx: 'end' },
    vertical: { pz: 'tall', nz: 'tall', px: 'tall', nx: 'tall', py: 'top', ny: 'top' },
    cube: { pz: 'detail', nz: 'detail', px: 'detail', nx: 'detail', py: 'top', ny: 'top' }
  };
  for (const layout of [HORIZONTAL_ATLAS, VERTICAL_ATLAS, CUBE_ATLAS]) {
    assert.ok(layout.width >= 256 && layout.height >= 256);
    assert.equal(layout.width & (layout.width - 1), 0, 'atlas width is power of two');
    assert.equal(layout.height & (layout.height - 1), 0, 'atlas height is power of two');
    assert.deepEqual(Object.keys(layout.regions).sort(), [...FACE_KEYS].sort());
    for (const key of FACE_KEYS) {
      const region = layout.regions[key];
      assert.ok(region.w > 0 && region.h > 0, `${layout.id}/${key} has area`);
      assert.ok(region.x >= 0 && region.y >= 0);
      assert.ok(region.x + region.w <= layout.width);
      assert.ok(region.y + region.h <= layout.height);
      assert.equal(region.role, expectedRoles[layout.id][key]);
    }
    for (let i = 0; i < FACE_KEYS.length; i++) {
      for (let j = i + 1; j < FACE_KEYS.length; j++) {
        assert.equal(
          overlaps(layout.regions[FACE_KEYS[i]], layout.regions[FACE_KEYS[j]]),
          false,
          `${layout.id} regions must not overlap`
        );
      }
    }
  }
});

test('each block and each face gets its own deterministic drawing seed', () => {
  const blocks = [1, 2027, 987654321];
  for (const seed of blocks) {
    const faces = FACE_KEYS.map((_, index) => faceSeedFor(seed, index));
    assert.equal(new Set(faces).size, FACE_KEYS.length);
    for (let i = 0; i < FACE_KEYS.length; i++) {
      assert.equal(faceSeedFor(seed, i), faces[i]);
    }
  }
  const all = [];
  for (const seed of blocks) {
    for (let i = 0; i < FACE_KEYS.length; i++) all.push(faceSeedFor(seed, i));
  }
  assert.equal(new Set(all).size, all.length);
});

test('block texture source paints no fonts or readable text', () => {
  const source = fs.readFileSync(path.join(root, 'src/block-textures.js'), 'utf8');
  assert.equal(/fillText|strokeText|measureText/.test(source), false);
  assert.equal(/\bfont\s*=/.test(source), false);
  assert.equal(/[\u4e00-\u9fff]/.test(source), false);
});

test('tower builder keeps every block as its own mesh', () => {
  const source = fs.readFileSync(path.join(root, 'src/block-tower.js'), 'utf8');
  assert.equal(/InstancedMesh/.test(source), false);
  assert.match(source, /new THREE\.Mesh\(geometry, material\)/);
  assert.match(source, /new THREE\.CanvasTexture\(atlas\.canvas\)/);
});
