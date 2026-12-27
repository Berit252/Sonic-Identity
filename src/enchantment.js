import { PRESETS } from './layers.js';
import { cubeDesign } from './block-tower.js';
import { CUBE_ATLAS, HORIZONTAL_ATLAS, VERTICAL_ATLAS, createBlockAtlas } from './block-textures.js';
import { paintEdition } from './tile-editor.js';

const layouts = [HORIZONTAL_ATLAS, CUBE_ATLAS, VERTICAL_ATLAS];
const cubes = new Map(PRESETS.map(preset => [preset.file, preset]));

export function matches(block, file) {
  return block.enchantment?.pending.includes(file) ?? false;
}

// Only a completed cube drop/tap calls this. A different sound can be mixed
// in between hits. Keep at most one unfinished hit per cube on each block.
export function enchant(block, file) {
  const preset = cubes.get(file);
  if (!preset) return;
  const { pending = [], design = null } = block.enchantment ?? {};
  if (design?.cube === file) return 'matched';
  if (!matches(block, file)) {
    block.enchantment = { pending: [...pending, file], design };
    return 'first';
  }
  block.enchantment = {
    pending: pending.filter(item => item !== file),
    design: cubeDesign(preset)
  };
  return 'transformed';
}

// Change only the ceramic surface. Keep the mesh, picks, slot, and recording
// attached to the same block. The player's custom model uses its own UVs.
export function showEnchantment(block, animate = false) {
  const design = block.enchantment?.design;
  if (!design) return;
  block.mesh.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (mesh.material.userData.echoSurface) {
      paintEdition(mesh.material, design);
    } else {
      const layout = layouts.find(l => l.id === mesh.userData.layout);
      if (!layout) return;
      const map = mesh.material.map;
      map.image = createBlockAtlas({ design, layout, seed: design.seed }).canvas;
      map.needsUpdate = true;
      mesh.userData.design = design;
    }
  });
  block.mesh.userData.design = design;
  block.state.uEnchant.value = animate ? .001 : 1;
}
