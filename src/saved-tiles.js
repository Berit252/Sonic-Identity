import * as THREE from 'three';
import { createBlockAtlas } from './block-textures.js';
import { applyTileGlaze, tileState } from './block-tower.js';
import { PLAYER_SLOT, loadBox } from './echo-box.js';
import { paint, paintEdition } from './tile-editor.js';
import { tileDesign } from './tile-patterns.js';

// Reuse the tower geometry and textures, with independent uniforms so a
// previous save can be visited after changing the studio palette or mix.
export async function restoreTiles(stage, pillars, saved, owned) {
  const tower = stage.tower;
  const identical = JSON.stringify(stage.finish) === JSON.stringify(saved.finish);
  const surfaces = new Map();
  const key = design => [design.family,design.version,design.cube,...design.palette].join('/');
  for (const b of tower.blocks) {
    if (b.mesh.isMesh) surfaces.set(key(b.mesh.userData.design), b.mesh.material.map);
  }
  for (const p of pillars) {
    const source = tower.blocks[p.id];
    const state = p.state = tileState();
    if (p.design.cube) state.uEnchant.value = 1;
    if (p.layers) {
      state.uLayered.value = 1;
      state.uSplit.value = Number(p.layers.length===2);
      state.uPriorTint.value = p.layers[0].recording ? 0 : 1;
      state.uPrevious.value.set(p.layers[0].color);
      state.uNewest.value.set(p.layers.at(-1).color);
    }
    let root;
    if (p.id===PLAYER_SLOT && saved.finish) {
      if (identical && key(source.mesh.userData.design) === key(p.design)) {
        root = source.mesh.clone(true);
        for (const child of [...root.children]) if (child.isLineSegments) child.removeFromParent();
        root.traverse(m => {
          if (!m.isMesh) return;
          const mat = m.material = m.material.clone();
          if (mat.userData.echoSurface) applyTileGlaze(mat,state,true);
        });
      } else {
        const box = await loadBox(saved.finish.index,tower);
        root = box.root;
        if (p.design.cube) paintEdition(box.surface,p.design);
        else paint(box.surface,tileDesign(saved.finish.tile),saved.finish.colors);
        box.surface.emissiveMap = box.surface.map;
        applyTileGlaze(box.surface,state,true);
        root.traverse(m => {
          if (!m.isMesh) return;
          owned.add(m.geometry);
          for (const value of Object.values(m.material)) if (value?.isTexture) owned.add(value);
        });
      }
    } else {
      let map = surfaces.get(key(p.design));
      if (!map) {
        const atlas = createBlockAtlas({id:p.id,seed:p.design.seed ?? p.id,design:p.design});
        map = new THREE.CanvasTexture(atlas.canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
        owned.add(map);
      }
      const material = applyTileGlaze(new THREE.MeshStandardMaterial({map,roughness:.53,metalness:.09}),state);
      const geometry = source.mesh.geometry || tower.blocks[0].mesh.geometry;
      root = new THREE.Mesh(geometry,material);
    }
    root.userData.design = p.design;
    root.traverse(m => {
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      owned.add(m.material);
    });
    p.mesh=root;
  }
}
