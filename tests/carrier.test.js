import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { docks, carrierPlan, framing } from '../src/carrier-plan.js';
import { TowerArchive } from '../src/archive.js';
import { unusedTakes } from '../src/rotation.js';

const blocks=()=>Array.from({length:54},(_,id)=>({id,slot:id}));

test('the carrier uses every original once and respects live course order including lifted and loose blocks',()=>{
  const saved={blocks:blocks()};
  [saved.blocks[5].slot,saved.blocks[41].slot]=[41,5];
  saved.blocks[0].slot=55;
  saved.blocks[1].slot=null;
  saved.blocks[1].loose=[.5,0];
  saved.blocks[4].loose=[.2,.6];
  const before=structuredClone(saved);
  const parts=carrierPlan(saved);
  assert.deepEqual(saved,before);
  assert.deepEqual(parts.slice(-2).map(p=>p.id),[0,1]);
  assert.equal(new Set(parts.map(p=>p.id)).size,54);
  assert.deepEqual(parts.map(p=>p.id),saved.blocks.slice().sort((a,b)=>
    (a.slot??Infinity)-(b.slot??Infinity)).map(b=>b.id));
  for(let i=1;i<parts.length;i++) assert.ok(parts[i].position.y>parts[i-1].position.y);
  assert.deepEqual(carrierPlan(saved),parts);
});

test('all 54 full-length beams share a single connected lattice without solid intersections',()=>{
  const parts=carrierPlan({blocks:blocks()});
  const boxes=parts.map(({position,rotation})=>new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(),new THREE.Vector3(3.38,.47,.986)
  ).applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rotation)).translate(position));
  const contacts=[];
  for(const [i,a] of boxes.entries()) {
    for(const [j,b] of boxes.entries()) {
      if(i>=j) continue;
      assert.ok(!a.intersectsBox(b),'intersection '+i+' and '+j);
      const gap=['x','y','z'].map(k=>Math.max(a.min[k]-b.max[k],b.min[k]-a.max[k])).sort((a,b)=>b-a);
      if(gap[0]<.16 && gap[1]<-.18) contacts.push([i,j]);
    }
  }
  const seen=new Set([0]);
  for(const _ of boxes) for(const [i,j] of contacts) if(seen.has(i)||seen.has(j)) {
    seen.add(i);seen.add(j);
  }
  assert.equal(seen.size,54);
  const long=boxes.map(box=>box.getSize(new THREE.Vector3()));
  for(const dir of ['x','y','z']) assert.ok(long.filter(size=>size[dir]>3).length>=10);
  const envelope=boxes.reduce((a,b)=>a.union(b),new THREE.Box3()).getSize(new THREE.Vector3());
  assert.ok(envelope.y>2.5*Math.max(envelope.x,envelope.z));
});

test('the finished assembly fits portrait and landscape at every orbit angle',()=>{
  for(const aspect of [320/680,390/844,844/390,1,16/9]) {
    for(let n=0;n<24;n++) {
      const rotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(.8*Math.sin(n),n*Math.PI/12,0,'YXZ'));
      const right=new THREE.Vector3(1,0,0).applyQuaternion(rotation);
      const up=new THREE.Vector3(0,1,0).applyQuaternion(rotation);
      const f=framing({right,up},aspect);
      for(const {position,w,h,d} of docks) {
        for(const [dir,extent,offset] of [[right,f.height*aspect,f.x],[up,f.height,f.y]]) {
          const radius=(Math.abs(dir.x)*w+Math.abs(dir.y)*h+Math.abs(dir.z)*d)*.2475;
          assert.ok(Math.abs(position.dot(dir)-offset)+radius<.44*extent);
        }
      }
    }
  }
});

test('carrier and palace saves protect independent recordings, without mutating edited tower sounds',async()=>{
  const a=new TowerArchive();
  const original={takeId:'old'},current={takeId:'current'};
  a.saved={blocks:[{layers:[original]}]};
  const palace=a.saved;
  const play={blocks:blocks().map(({id})=>({id,slot:{id},mesh:{userData:{design:{}}}})),
    layout:{rows:[]},stage:{finish:{tile:5}}};
  play.blocks[21].layers=[current];
  const carrier=await a.write(play,false,{assemble:true});
  play.blocks[21].layers=null;
  await a.write(play);
  assert.equal(a.saved,palace);
  assert.equal(a.carrier,carrier);
  assert.equal(carrier.blocks[21].layers[0].takeId,'current');
  assert.deepEqual(unusedTakes({layers:[original,current]},[],[],a.saved,a.carrier),[]);
  assert.equal(a.mixes[21],null);
});
