import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { PreviewGlow } from '../src/preview-glow.js';
import { BLOCK_HEIGHT, BLOCK_WIDTH, LAYERS } from '../src/block-tower.js';
import { cycle, FINISHES, PLAYER_SLOT, loadBox, loadFinish, reserveSlot } from '../src/echo-box.js';
import { FinishWipe } from '../src/finish-wipe.js';
import { insertionAt, previewWidth } from '../src/opening.js';
import { RECORDINGS } from '../src/recordings.js';
import { tileDesign } from '../src/tile-patterns.js';
import { StackLayout } from '../src/stack-rules.js';

function tower() {
  const group = new THREE.Group();
  const blocks = RECORDINGS.map((recording, id) => {
    const layer = Math.floor(id / 3),
      slot = id % 3;
    const position = new THREE.Vector3(0, layer * 0.5, slot - 1);
    const axis = new THREE.Vector3(1, 0, 0);
    const home = { id, layer, slot, axis, position };
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ map: new THREE.Texture() })
    );
    mesh.userData.design = tileDesign(id);
    group.add(mesh);
    return { id, recording, home, mesh, state: { uPlay: { value: 0 } }, length: 3.24 };
  });
  return { group, blocks };
}

test('the eight patterns wrap and the enlarged tile fits the editor viewport', () => {
  assert.equal(FINISHES.length, 8);
  assert.equal(cycle(0, -1), 7);
  assert.equal(cycle(7, 1), 0);
  for (let i = 0; i < 8; i++) assert.equal(cycle(cycle(i, 1), -1), i);
  for (const [w, h] of [
    [320, 568],
    [390, 844],
    [812, 375],
    [1280, 720],
    [2560, 1080]
  ]) {
    const span = previewWidth(w, h);
    assert.ok(span * 1.06 < w);
    assert.ok(span <= w * 0.82 && span <= h * 0.81);
    if (w < h) assert.ok(span > w * 0.75);
  }
});

test('the upper gap is still empty after alignment and the camera returns after insertion', () => {
  const pose = insertionAt(0.43);
  assert.deepEqual(pose, { align: 1, rise: 1, slide: 0, pullBack: 0, projection: 0 });
  let last = insertionAt(0);
  for (let i = 1; i <= 100; i++) {
    const step = insertionAt(i / 100);
    for (const key in step) assert.ok(step[key] >= last[key] && step[key] <= 1);
    if (step.slide > 0) assert.equal(step.rise * step.align, 1);
    if (step.projection > 0) assert.equal(step.slide, 1);
    last = step;
  }
  assert.deepEqual(last, { align: 1, rise: 1, slide: 1, pullBack: 1, projection: 1 });
});

test('selection light fades before the tower and restores normal and low-power bloom', () => {
  for (const skip of [false, true]) {
    const bloom = new UnrealBloomPass(new THREE.Vector2(32, 32), 0.043, 0.22, 1.06);
    const uPearl = { value: 0 };
    const stage = { bloomPass: bloom, gradePass: { uniforms: { uPearl } }, lowPower: false };
    const settings = () => [
      bloom.strength,
      bloom.radius,
      bloom.threshold,
      bloom.highPassUniforms.smoothWidth.value,
      ...bloom.bloomTintColors.map((color) => color.toArray())
    ];
    const original = settings();
    const glow = new PreviewGlow(stage);
    glow.update(0);
    assert.equal(uPearl.value, 1);
    assert.ok(bloom.strength > original[0]);
    assert.ok(bloom.threshold > 0.45);
    for (const tint of bloom.bloomTintColors) assert.ok(tint.x === tint.y && tint.y === tint.z);
    if (skip) {
      stage.lowPower = true;
      bloom.enabled = false;
      glow.update(0);
      assert.equal(bloom.enabled, true);
    } else {
      glow.update(0.09);
      assert.ok(uPearl.value > 0 && uPearl.value < 1);
    }
    glow.update(skip ? 1 : 0.18);
    assert.equal(uPearl.value, 0);
    assert.equal(bloom.enabled, !stage.lowPower);
    assert.deepEqual(settings(), original);
    bloom.dispose();
  }
});

function useLocalModels(t) {
  // Use the actual parser. Node lacks the browser bitmap decoder, so keep
  // the fetched image blobs and test their payloads instead of rasterizing.
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async (blob) => ({ blob });
  t.after(() => {
    delete globalThis.self;
    delete globalThis.createImageBitmap;
  });
  t.mock.method(GLTFLoader.prototype, 'loadAsync', function (url) {
    const data = readFileSync(new URL('../public/' + url, import.meta.url));
    return this.parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.length), '');
  });
}

test('all eight real GLBs fit one slot and retain their own maps, hit targets and sound uniforms', async (t) => {
  useLocalModels(t);
  const maps = [new Set(), new Set(), new Set()];
  const patterns = new Set();
  for (const [index, [slug]] of FINISHES.entries()) {
    const stage = tower();
    const box = await loadBox(index, stage);
    const { root, tile } = box;
    assert.equal(FINISHES[index][2], tile);
    assert.equal(slug.slice(3), root.userData.finish);
    patterns.add(tile);
    assert.notEqual(tile, PLAYER_SLOT);
    const size = () => new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
    const original = size().multiply(box.previewScale);
    assert.ok(original.distanceTo(new THREE.Vector3(1, 50.45 / 240, 81 / 240)) < 1e-6);
    const player = reserveSlot(stage, box);
    assert.ok(size().distanceTo(new THREE.Vector3(player.length, BLOCK_HEIGHT, BLOCK_WIDTH)) < 1e-6);
    assert.equal(stage.group.children.length, 53);
    assert.equal(player.home.layer, LAYERS - 4);
    assert.equal(player.home.slot, 2);
    assert.deepEqual(player.mesh.userData.design, tileDesign(tile));

    const faces = [];
    root.traverse((part) => {
      if (!part.isMesh) return;
      assert.equal(part.userData.id, player.id);
      if (part.material.userData.echoSurface) faces.push(part);
    });
    assert.equal(faces.length, 2);
    for (const face of faces) {
      assert.equal(face.geometry.attributes.faceUV.count, face.geometry.attributes.uv.count);
      const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' };
      face.material.onBeforeCompile(shader);
      assert.equal(shader.uniforms.uPlay, player.state.uPlay);
    }
    const m = faces[0].material;
    assert.equal(m.aoMap, m.roughnessMap);
    assert.equal(m.aoMap, m.metalnessMap);
    for (const [i, map] of [m.map, m.normalMap, m.roughnessMap].entries()) {
      const bytes = new Uint8Array(await map.image.blob.arrayBuffer());
      maps[i].add(createHash('sha256').update(bytes).digest('hex'));
    }

    stage.group.add(root);
    const layout = new StackLayout(stage.blocks);
    assert.equal(layout.holes.length, 0);
    assert.equal(stage.group.children.length, 54);
    assert.equal(new Set(stage.blocks.map((b) => JSON.stringify(b.mesh.userData.design))).size, 54);
    assert.deepEqual(
      stage.blocks.map((b) => b.recording),
      RECORDINGS
    );
    layout.place(player, layout.targets[0]);
    assert.equal(player.slot.layer, LAYERS);
    layout.reset();
    assert.equal(player.slot, player.home);
    assert.equal(player.mesh, root);
  }
  assert.equal(patterns.size, 8);
  for (const map of maps) assert.equal(map.size, 8);
});

test('painting keeps the same body, lid and transforms through all eight finishes', async (t) => {
  useLocalModels(t);
  const stage = tower();
  const box = await loadBox(0, stage);
  const pearl = { value: 1 };
  const wipe = new FinishWipe(box, pearl);
  const { root, surface } = box;
  root.position.set(2, 4, -1);
  root.rotation.set(0.32, -0.47, 0.012);
  root.scale.setScalar(1.72);
  root.updateMatrixWorld();
  const pose = root.matrixWorld.clone();
  const faces = [];
  root.traverse((obj) => {
    if (obj.material?.userData.echoSurface) faces.push([obj, obj.geometry]);
  });
  assert.equal(faces.length, 2);
  const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
  surface.onBeforeCompile(shader);
  assert.equal(shader.uniforms.uPearl, pearl);
  assert.match(shader.fragmentShader, /enamelNormal/);
  assert.match(shader.fragmentShader, /mix\(lit, gold, trim\)/);
  assert.match(shader.fragmentShader, /tileNormal.xyz/);
  assert.match(shader.fragmentShader, /tileORM.r /);
  for (const index of [1, 2, 3, 4, 5, 6, 7, 0, 4]) {
    const next = await loadFinish(index, stage);
    const lastMap = surface.map;
    let releases = 0;
    for (const tex of [lastMap, surface.normalMap, surface.roughnessMap])
      tex.addEventListener('dispose', () => releases++);
    wipe.start(next);
    assert.equal(shader.uniforms.uColorTo.value, next.map);
    for (let n = 0; n < 4; n++) assert.equal(wipe.advance(0.105), false);
    assert.ok(Math.abs(shader.uniforms.uCoat.value - 0.5) < 1e-6);
    assert.equal(surface.map, lastMap);
    assert.equal(releases, 0);
    for (let n = 0; n < 5; n++) wipe.advance(0.105);
    assert.equal(releases, 3);
    assert.equal(wipe.target, null);
    assert.equal(surface.map, next.map);
    assert.equal(surface.normalMap, next.normalMap);
    assert.equal(surface.roughnessMap, next.roughnessMap);
    assert.equal(surface.aoMap, surface.metalnessMap);
    assert.equal(box.root, root);
    assert.equal(box.index, index);
    assert.equal(root.userData.finish, next.finish);
    root.updateMatrixWorld();
    assert.deepEqual(root.matrixWorld, pose);
    for (const [part, geometry] of faces) {
      assert.equal(part.material, surface);
      assert.equal(part.geometry, geometry);
    }
  }
  const player = reserveSlot(stage, box);
  const game = { ...THREE.ShaderLib.standard, uniforms: {} };
  surface.onBeforeCompile(game);
  assert.equal(game.uniforms.uPlay, player.state.uPlay);
  assert.equal(game.uniforms.uCoat, undefined);
  assert.equal(game.uniforms.uPearl, undefined);
  assert.doesNotMatch(game.fragmentShader, /enamelNormal|vec3 gold/);
  assert.equal(player.mesh.userData.finish, 'huashan-blue');
  assert.equal(new Set(stage.blocks.map((b) => JSON.stringify(b.mesh.userData.design))).size, 54);
});
