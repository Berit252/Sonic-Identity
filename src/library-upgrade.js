import { PRESETS, ORIGINAL_COLOR } from './layers.js';
import { RECORDINGS } from './recordings.js';

// The initial edition used 01.mp3 through 20.mp3. The first twenty
// stencils still have their original colors and indices.
const byNumber = file => /^\d\d\.mp3$/.test(file) ? PRESETS[parseInt(file, 10)-1] : null;
const retained = new Map([
  ['amusement-ride',24], ['chongming-underfoot',8], ['drops-on-mic',9],
  ['garden-calls',13], ['guzhong-birdsong',7],
  ['huinan-crossing',14], ['island-rain',15], ['nanjing-road-beeps',17],
  ['race-pass',19], ['rain-and-birds',20], ['rain-in-leaves',21],
  ['square-engines',22], ['wet-pavement',23]
].map(([name,index]) => [name, PRESETS[index]]));

function updateLayers(layers, id, live = false) {
  if (!layers) return layers;
  // Leave the player's microphone takes and their IDs intact. Retired demo
  // sounds in the live tower give way to this block's new field recording.
  if (live && !layers.some(layer => layer.takeId)) return null;
  return layers.map(layer => {
    if (layer.takeId) return layer;
    const cube = layer.file === '04.mp3' ? PRESETS[10] : layer.file ? byNumber(layer.file) : retained.get(layer.recording);
    if (!live && cube && (!layer.file || ['03.mp3','04.mp3','12.mp3','13.mp3','17.mp3','19.mp3'].includes(layer.file))) {
      const {file,label,color} = cube;
      return {file,label,color};
    }
    return {recording:RECORDINGS[id], label:'Original', color:ORIGINAL_COLOR};
  });
}

export function upgradeLibrary(project) {
  if (project.collection) return;
  for (const scene of [project.saved, project.carrier]) {
    for (const block of scene?.blocks ?? []) {
      block.recording = RECORDINGS[block.id];
      block.layers = updateLayers(block.layers, block.id);
    }
  }
  const mixes = project.mixes ?? (project.carrier ?? project.saved)?.blocks.map(b=>b.layers);
  project.mixes = mixes?.map((layers,id) => updateLayers(layers,id,true));
  for (const entry of project.history ?? []) entry.layers = updateLayers(entry.layers,entry.block);
  const key = file => byNumber(file)?.file ?? file;
  for (const state of project.enchantments ?? []) {
    if (!state) continue;
    state.pending = state.pending.map(key);
    if (state.design) state.design.cube = key(state.design.cube);
  }
  project.recent = [];
  project.collection = 1;
}
