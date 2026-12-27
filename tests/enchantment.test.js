import test from 'node:test';
import assert from 'node:assert/strict';
import { TowerArchive, snapshot } from '../src/archive.js';
import { cubeDesign, tileState } from '../src/block-tower.js';
import { enchant, matches, showEnchantment } from '../src/enchantment.js';
import { PRESETS } from '../src/layers.js';
import { ListeningDesk } from '../src/listening-desk.js';
import { CAPACITY } from '../src/rotation.js';
import { exchange } from '../src/stack-rules.js';
import { tileDesign } from '../src/tile-patterns.js';

const [a,b] = PRESETS;

test('each cube gives its own colored stencil to a matching long block', () => {
  const patterns = new Set(), palettes = new Set();
  for (const preset of PRESETS) {
    const block = {};
    assert.equal(enchant(block, preset.file), 'first');
    assert.equal(block.enchantment.design, null);
    assert.equal(enchant(block, preset.file), 'transformed');
    const {design} = block.enchantment;
    assert.deepEqual(design, cubeDesign(preset));
    assert.equal(design.palette[0], preset.color);
    assert.equal(design.family, tileDesign(preset.tile).family);
    assert.equal(design.version, tileDesign(preset.tile).version);
    patterns.add([design.family,design.version].join('/'));
    palettes.add(design.palette.join('/'));
  }
  assert.equal(patterns.size, PRESETS.length);
  assert.equal(palettes.size, PRESETS.length);
});

test('a hit belongs to a cube and a block, even after swapping their slots', () => {
  const x = {id:1, slot:{id:1}}, y = {id:2, slot:{id:2}};
  enchant(x,a.file);
  enchant(y,a.file);
  enchant(x,b.file);
  exchange(x,y);
  assert.equal(x.slot.id,2);
  assert.ok(matches(x,a.file) && matches(y,a.file) && matches(x,b.file));
  assert.ok(!matches(y,b.file));
  assert.equal(enchant(x,a.file),'transformed');
  assert.equal(enchant(x,a.file),'matched');
  assert.equal(y.enchantment.design,null);
  assert.equal(enchant(x,b.file),'transformed');
  assert.equal(x.enchantment.design.cube,b.file);
  assert.deepEqual(x.enchantment.pending,[]);
});

test('a blocked mix, a preview, and a recorded voice do not apply a cube', () => {
  const archive = new TowerArchive();
  archive.history = Array.from({length:CAPACITY-PRESETS.length},()=>({layers:[b]}));
  const block = {id:0,layers:[{takeId:'mic'},a]};
  const play = {blocks:[block], stage:{archive}, visit:{openArchive(){}}, install(){assert.fail('full archive')}};
  const desk = Object.assign(Object.create(ListeningDesk.prototype),{
    play, audio:{ctx:{currentTime:0},audition(){},stopPreview(){}}, notice(){}, refresh(){}
  });
  desk.preview({preset:a,take:a});
  assert.equal(block.enchantment,undefined);
  desk.attach(block,a);
  assert.equal(block.enchantment,undefined);
  assert.equal(enchant(block,undefined),undefined);
  assert.equal(enchant(block,'unknown.mp3'),undefined);
  assert.equal(block.enchantment,undefined);
});

test('opening swaps preserve unfinished and finished designs apart from saved assemblies', async () => {
  const archive = new TowerArchive();
  const blocks = archive.openingBlocks();
  const id = 5;
  enchant(blocks[id],a.file);
  await archive.write({blocks});
  const nextVisit = async () => {
    const board = {blocks:archive.openingBlocks()};
    await archive.write(board,false,{block:board.blocks[id],next:[a],arrival:true});
    const play = {blocks:blocks.map(({id,recording})=>({
      id,recording,state:tileState(),mesh:{userData:{design:tileDesign(id)},traverse(){}}
    })),stage:{},layout:{rows:[],restore(){}},setLayers(b,layers){b.layers=layers}};
    archive.restore(play);
    showEnchantment(play.blocks[id]);
    return play;
  };
  const play = await nextVisit();
  const target = play.blocks[id];
  assert.ok(matches(target,a.file));
  assert.equal(target.state.uEnchant.value,0);
  assert.equal(enchant(target,a.file),'transformed');
  showEnchantment(target,true);
  assert.ok(target.state.uEnchant.value>0 && target.state.uEnchant.value<1);
  await archive.write(play);
  const restored = await nextVisit();
  const current = restored.blocks[id];
  assert.equal(current.state.uEnchant.value,1);
  assert.deepEqual(current.mesh.userData.design,cubeDesign(a));
  const saved = snapshot(restored);
  enchant(current,b.file);
  enchant(current,b.file);
  showEnchantment(current);
  await archive.write(restored);
  assert.deepEqual(saved.blocks[id].design,cubeDesign(a));
  assert.deepEqual((await nextVisit()).blocks[id].mesh.userData.design,cubeDesign(b));
});
