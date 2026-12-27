import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PRESETS, presetDeck } from '../src/layers.js';
import { RECORDINGS } from '../src/recordings.js';
import { fieldDesign } from '../src/block-tower.js';
import { mulberry32 } from '../src/block-textures.js';
import { upgradeLibrary } from '../src/library-upgrade.js';
import { archiveSize, canStore, rotate } from '../src/rotation.js';

test('all 60 original cuts are distinct, long enough and non-overlapping',()=>{
  const files=new Map();
  let n=0;
  for(const [kind,expected] of [['field',RECORDINGS.map(name=>name+'.mp3')],['presets',PRESETS.map(p=>p.file)]]) {
    const dir=new URL('../public/'+kind+'/',import.meta.url);
    const credits=readFileSync(new URL('CREDITS.md',dir),'utf8');
    assert.deepEqual(readdirSync(dir).sort(),['CREDITS.md',...expected].sort());
    for(const file of expected) {
      const row=credits.split('\n').find(s=>s.includes('| '+file+' |'));
      const [, , ,source,owner,time]=row.split('|').map(s=>s.trim());
      const [from,len]=time.split(' + ').map(Number);
      assert.ok(len>=9);
      const own=kind==='field' || PRESETS.find(p=>p.file===file).original;
      if(!own) {
        assert.match(owner,/CC BY 4\.0|CC0 1\.0/);
        assert.match(source,/freesound\.org/);
        continue;
      }
      assert.equal(owner,'Project creator');
      const cuts=files.get(source)??[];
      for(const [a,b] of cuts) assert.ok(from>=b || from+len<=a,source);
      files.set(source,[...cuts,[from,from+len]]);
      n++;
    }
  }
  assert.equal(n,60);
  assert.equal(files.size,19);
  const designs=RECORDINGS.map((_,i)=>fieldDesign(i));
  assert.equal(new Set(designs.map(d=>d.palette[2])).size,54);
});

test('each visit can start with a different six, sharing archive space with two-track mixes',()=>{
  const initial=Array.from({length:8},(_,seed)=>presetDeck(mulberry32(seed))().map(p=>p.file).join(','));
  assert.equal(new Set(initial).size,initial.length);
  const pair={layers:PRESETS.slice(0,2)};
  const history=Array.from({length:37},()=>({...pair}));
  assert.equal(archiveSize(history),99);
  assert.equal(canStore(history,pair.layers),false);
  assert.throws(()=>rotate(history,pair),/full/);
  const one={layers:PRESETS.slice(0,1)};
  const full=rotate(history,one);
  assert.equal(archiveSize(full),100);
  assert.throws(()=>rotate(full,pair,one),/full/);
  assert.equal(archiveSize(rotate(full,pair,history[0])),100);
});

test('an earlier local profile keeps its microphone clips, history, artwork and block locations',()=>{
  const voice={takeId:'abc',label:'Voice'};
  const old={file:'05.mp3'},design={cube:'05.mp3',palette:['red']};
  const p={mixes:[[old],[voice,old]],enchantments:[{pending:['03.mp3'],design}],
    history:[{block:0,layers:[{recording:'rain-in-leaves'}]}],
    carrier:{blocks:[{id:0,recording:'taxi-cabin',slot:17,layers:[voice,old]}]}};
  upgradeLibrary(p);
  assert.equal(p.mixes[0],null);
  assert.equal(p.mixes[1][0],voice);
  assert.equal(p.mixes[1][1].recording,RECORDINGS[1]);
  assert.equal(p.history[0].layers[0].file,'cube-wet-leaves.mp3');
  assert.equal(p.carrier.blocks[0].slot,17);
  assert.equal(p.carrier.blocks[0].layers[0],voice);
  assert.equal(p.carrier.blocks[0].recording,RECORDINGS[0]);
  assert.equal(p.enchantments[0].pending[0],PRESETS[2].file);
  assert.equal(design.cube,PRESETS[4].file);
  const once=structuredClone(p);
  upgradeLibrary(p);
  assert.deepEqual(once,p);
});
