import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyTileGlaze, BLOCK_HEIGHT, BLOCK_WIDTH } from './block-tower.js';
import { PLAYER_SLOT } from './recordings.js';

export const FINISHES = [
  ['01-nanchang-gold', 'Amber quatrefoil', 22],
  ['02-sinan-diamond', 'Vermilion diamond', 41],
  ['03-beijing-pink', 'Rose petals', 32],
  ['04-sinan-cross', 'Celadon cross', 29],
  ['05-huashan-blue', 'Blue rosette', 46],
  ['06-beijing-orange', 'Persimmon flower', 3],
  ['07-xiangyang-star', 'Golden star', 5],
  ['08-nanchang-teal', 'Peacock teal', 0]
];

// The front lane on the fourth course from the crown exposes the long face.
export { PLAYER_SLOT };
const base = import.meta.env?.BASE_URL ?? './';
const loader = new GLTFLoader();

export function cycle(index, step) {
  return THREE.MathUtils.euclideanModulo(index + step, FINISHES.length);
}

// Each Echo atlas has three panels. Keep its authored UVs, tangents and PBR
// maps intact and provide the glaze with independent coordinates on each face.
function inlayCoordinates(geometry) {
  const { uv } = geometry.attributes;
  const face = new THREE.BufferAttribute(new Float32Array(2 * uv.count), 2);
  for (let i = 0; i < uv.count; i++) {
    const x = uv.getX(i),
      y = uv.getY(i);
    if (y < 2 / 3) face.setXY(i, x, 1 - 1.5 * y);
    else face.setXY(i, x < 0.75 ? x / 0.75 : (x - 0.75) * 4, 3 * (1 - y));
  }
  geometry.setAttribute('faceUV', face);
}

export async function loadBox(index, tower) {
  const gltf = await loader.loadAsync(base + 'echo/' + FINISHES[index][0] + '.glb');
  const { tile, finish } = gltf.asset.extras;
  const source = tower.blocks[tile];
  const slot = tower.blocks[PLAYER_SLOT];
  const root = new THREE.Group();
  const bounds = new THREE.Box3().setFromObject(gltf.scene);
  const size = bounds.getSize(new THREE.Vector3());
  let surface;
  const fit = new THREE.Vector3(slot.length, BLOCK_HEIGHT, BLOCK_WIDTH).divide(size);
  // Keep a unit-scale control point for dragging and stacking. Only its child
  // adapts the real model in metres to the dimensions of the target opening.
  gltf.scene.position.copy(bounds.getCenter(new THREE.Vector3())).multiply(fit).negate();
  gltf.scene.scale.copy(fit);
  gltf.scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.userData.id = slot.id;
    mesh.castShadow = mesh.receiveShadow = true;
    const m = mesh.material;
    if (!m.userData.echoSurface) return;
    inlayCoordinates(mesh.geometry);
    surface = m;
    m.map.anisotropy = 4;
    m.emissiveMap = m.map;
    m.emissive.setScalar(0.16);
    applyTileGlaze(m, source.state, true);
  });
  root.add(gltf.scene);
  root.userData = { id: slot.id, design: source.mesh.userData.design, finish };
  // The floating preview uses the original proportions until it aligns.
  const previewScale = new THREE.Vector3(1, 1, 1).divide(fit).divideScalar(size.x);
  return { index, tile, root, previewScale, size, surface };
}

// All eight exports share the same geometry, UVs, rim and joint. Once
// the first box is on stage retain only the new finish's three textures.
export async function loadFinish(index, tower) {
  const { scene, asset } = await loader.loadAsync(base + 'echo/' + FINISHES[index][0] + '.glb');
  const { tile, finish } = asset.extras;
  const materials = new Set();
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    materials.add(mesh.material);
  });
  const surface = [...materials].find((m) => m.userData.echoSurface);
  for (const material of materials) material.dispose();
  const { map, normalMap, roughnessMap } = surface;
  map.anisotropy = 4;
  return {
    index,
    tile,
    finish,
    design: tower.blocks[tile].mesh.userData.design,
    map,
    normalMap,
    roughnessMap
  };
}

// Each GLB is an edition of one of the 54 stencils. Move the displaced
// stencil to that block, keeping every recording and slot where it was.
// The glaze uniforms travel with their corresponding material.
export function reserveSlot(tower, box) {
  const player = tower.blocks[PLAYER_SLOT];
  const source = tower.blocks[box.tile];
  const old = player.mesh;
  old.removeFromParent();
  old.geometry.dispose();
  source.mesh.material.map.dispose();
  source.mesh.material.dispose();
  source.mesh.material = old.material;
  source.mesh.userData.design = old.userData.design;
  [player.state, source.state] = [source.state, player.state];
  // The last finish may differ from the first GLB. Restore the normal
  // game shader with the selected pattern's own sound uniforms.
  applyTileGlaze(box.surface, player.state, true);
  box.surface.needsUpdate = true;
  player.mesh = box.root;
  return player;
}
