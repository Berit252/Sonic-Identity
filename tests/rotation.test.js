import test from 'node:test';
import assert from 'node:assert/strict';
import { TowerArchive } from '../src/archive.js';
import { RECORDINGS } from '../src/recordings.js';
import { PRESETS } from '../src/layers.js';
import { CAPACITY, archiveSize, candidates, incoming, pastSound, rotate, sources,
  sourceKey, titleOf, unusedTakes, displacedVoice } from '../src/rotation.js';

const voice = { takeId:'voice-1', color:'#ff83bb', label:'Voice' };
const makePlay = () => ({
  blocks: RECORDINGS.map((recording,id)=>({id, recording})),
  audio: {cache:new Map()},
  stopVoice() {},
  setLayers(block, layers) {block.layers=layers;}
});

test('the opening picker commits one swap before the tower exists and a later restore only reads it', async()=>{
  const archive=new TowerArchive();
  const previous=[voice,PRESETS[3]];
  archive.mixes=RECORDINGS.map((_,i)=>i===7 ? previous : null);
  const cover={blocks:archive.openingBlocks()};
  assert.equal(cover.blocks.length,54);
  assert.equal(cover.blocks[3].recording,RECORDINGS[3]);
  assert.deepEqual(cover.blocks[7].layers,previous);
  await archive.write(cover,false,{block:cover.blocks[7],next:[{...PRESETS[0],local:{}}],arrival:true});
  assert.equal(archive.history.length,1);
  assert.deepEqual(archive.history[0].layers.map(sourceKey),previous.map(sourceKey));
  assert.equal(cover.blocks[7].layers[0].file,PRESETS[0].file);
  const game=makePlay();
  game.layout={restore(){}};
  archive.restore(game);
  assert.equal(game.blocks[7].layers[0].file,PRESETS[0].file);
  assert.ok(!('local' in game.blocks[7].layers[0]));
  assert.equal(archive.round,1);
  assert.equal(archive.history.length,1);
});

test('opening a saved profile reads its current mix and preserves both saved views',()=>{
  const archive=new TowerArchive();
  archive.saved={blocks:RECORDINGS.map(()=>({layers:[PRESETS[0]]}))};
  archive.carrier={blocks:RECORDINGS.map(()=>({layers:[voice]}))};
  assert.equal(archive.openingBlocks()[1].layers[0].takeId,voice.takeId);
  archive.mixes=RECORDINGS.map(()=>null);
  assert.equal(archive.openingBlocks()[1].layers,null);
  assert.equal(archive.saved.blocks[1].layers[0].file,PRESETS[0].file);
  assert.equal(archive.carrier.blocks[1].layers[0].takeId,voice.takeId);
  assert.equal(archive.history.length,0);
});

test('recommendations protect the chosen block, edited sounds, and voices', () => {
  const {blocks}=makePlay();
  const player=44;
  blocks[0].layers=[voice];
  blocks[1].layers=PRESETS.slice(0,2);
  blocks[2].layers=[PRESETS[3]];
  const order=candidates(blocks,[],{},player);
  assert.equal(order.length,53);
  assert.ok(!order.includes(blocks[player]));
  assert.deepEqual(order.slice(-3).map(b=>b.id),[2,1,0]);
  assert.equal(blocks[0].id,0);
});

test('longest silence wins, with fewer plays as a tie break and three recent blocks deferred',()=>{
  const blocks=makePlay().blocks.slice(0,6);
  const recent=[2,4,0,3].map(block=>({block}));
  const activity={1:{last:50,plays:1},3:{last:42,plays:5},5:{last:42,plays:2}};
  assert.deepEqual(candidates(blocks,recent,activity,44).slice(0,3).map(b=>b.id),[5,3,1]);
});

test('city suggestions prefer sounds absent from both the tower and archive and rotate recent picks',()=>{
  const {blocks}=makePlay();
  const backup=pastSound(blocks[0]);
  const personal=PRESETS.filter(p=>p.original);
  assert.deepEqual(incoming(blocks,[],[]),personal);
  blocks[0].layers=[PRESETS[0]];
  const queue=incoming(blocks,[PRESETS[1].file],[backup]).map(sourceKey);
  assert.equal(queue[0],personal[2].file);
  assert.equal(queue.at(-1),blocks[0].recording);
  assert.ok(!queue.includes(PRESETS[0].file));
  assert.ok(!queue.includes(blocks[1].recording));
});

test('one visit backs up a complete mix without runtime audio, swapping restores it in place',async()=>{
  const a=new TowerArchive(), play=makePlay(), block=play.blocks[13];
  block.layers=[voice,{...PRESETS[0],local:{}}];
  const prior=sources(block);
  await a.write(play,false,{block,next:[PRESETS[1]],arrival:true});
  assert.equal(a.round,1);
  assert.equal(a.history.length,1);
  assert.deepEqual(a.history[0].layers,prior);
  assert.equal(titleOf(prior),'Voice + Window birds');
  assert.ok(!('local' in prior[1]));
  assert.deepEqual(block.layers,[PRESETS[1]]);
  assert.equal(play.blocks.filter(b=>b.layers).length,1);
  const remove=a.history[0];
  await a.write(play,false,{block,next:remove.layers,remove});
  assert.equal(a.round,1);
  assert.equal(a.history.length,1);
  assert.deepEqual(block.layers,prior);
  assert.equal(a.history[0].layers[0].file,PRESETS[1].file);
  assert.equal(play.blocks.length,54);
});

test('full archive requires a specific selection and rejects stale or premature clearing',async()=>{
  const a=new TowerArchive(),play=makePlay();
  const add=block=>a.write(play,false,{block,next:[PRESETS[block.id%PRESETS.length]],arrival:true});
  assert.equal(CAPACITY,100);
  assert.equal(archiveSize(a.history),PRESETS.length);
  const slots=CAPACITY-PRESETS.length;
  await add(play.blocks[0]);
  await assert.rejects(a.write(play,false,{remove:a.history[0]}),/changed/);
  for(let i=1;i<slots;i++) await add(play.blocks[i%50]);
  assert.equal(archiveSize(a.history),100);
  const before=structuredClone(a.history);
  await assert.rejects(add(play.blocks[51]),/full/);
  await assert.rejects(a.write(play,false,{remove:before[2]}),/changed/);
  assert.deepEqual(a.history,before);
  assert.equal(play.blocks[51].layers,undefined);
  assert.equal(a.round,slots);
  const remove=a.history[4];
  await a.write(play,false,{remove});
  assert.equal(archiveSize(a.history),99);
  assert.ok(!a.history.includes(remove));
  await add(play.blocks[51]);
  assert.equal(archiveSize(a.history),100);
  assert.equal(a.round,slots+1);
  const swap=a.history[0];
  assert.equal(archiveSize(rotate(a.history,pastSound(play.blocks[swap.block]),swap)),100);
});

test('only clearing the last reference can delete the samples of a personal recording',()=>{
  const entry={layers:[voice,voice]};
  assert.deepEqual(unusedTakes(entry,[null,[voice]],[],null),[]);
  assert.deepEqual(unusedTakes(entry,[],[entry],null),[]);
  assert.deepEqual(unusedTakes(entry,[],[],{blocks:[{},entry]}),[]);
  assert.deepEqual(unusedTakes(entry,[],[],null),[voice.takeId]);
  assert.deepEqual(unusedTakes(null,[],[],null),[]);
});

test('rolling 20/80 mixes archive the last active copy of a voice as it falls out',()=>{
  const {blocks}=makePlay(), b=blocks[0];
  b.layers=[voice,PRESETS[2]];
  const backup=displacedVoice(b,blocks,[]);
  assert.equal(backup.layers[0].takeId,voice.takeId);
  assert.equal(displacedVoice(b,blocks,[backup]),null);
  blocks[1].layers=[voice];
  assert.equal(displacedVoice(b,blocks,[]),null);
  b.layers=[PRESETS[1],voice];
  assert.equal(displacedVoice(b,blocks,[]),null);
});
