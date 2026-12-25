import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { StackLayout, ROW_STEP } from '../src/stack-rules.js';
import { snapshot, restoreBoard } from '../src/archive.js';
import { palacePlan, spatial, clearAt, fly, masonry, bounds, start, HEARING } from '../src/palace-plan.js';
import { PLAYER_SLOT } from '../src/echo-box.js';
import { tileDesign } from '../src/tile-patterns.js';
import { nextLayers, PRESETS } from '../src/layers.js';

function tower() {
  const blocks = Array.from({length:54},(_,id)=>{
    const layer=Math.floor(id/3), slot=id%3;
    const rotation=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),layer%2*Math.PI/2);
    const axis=new THREE.Vector3(1,0,0).applyQuaternion(rotation);
    const position=new THREE.Vector3(0,layer*ROW_STEP,slot-1).applyQuaternion(rotation);
    const mesh=new THREE.Object3D();
    mesh.userData.design=tileDesign(id);
    return {id,recording:'clip-'+id,home:{layer,slot,id,axis,rotation,position},mesh};
  });
  return {layout:new StackLayout(blocks),blocks,stage:{finish:{index:1,colors:['#142536']}}};
}

test('archive keeps 54 designs, pigments and source IDs, without audio nodes or playback buffers',()=>{
  const play=tower(), b=play.blocks[8];
  const voice={label:'Voice',color:'#ff7799',takeId:'first-take',local:()=>{}};
  b.layers=nextLayers(b,voice);
  b.layers=nextLayers(b,{...PRESETS[3],local:()=>{}});
  const save=structuredClone(snapshot(play));
  assert.equal(save.blocks.length,54);
  assert.equal(save.blocks[8].layers[0].takeId,'first-take');
  assert.equal(save.blocks[8].layers[1].file,PRESETS[3].file);
  assert.ok(save.blocks[8].layers.every(l=>!('local' in l)));
  assert.deepEqual(save.blocks.map(b=>b.design),play.blocks.map(b=>b.mesh.userData.design));
  b.mesh.userData.design.palette[0]='#111111';
  assert.notEqual(save.blocks[8].design.palette[0],'#111111');
  assert.deepEqual(save.finish.colors,['#142536']);
  const plan=palacePlan(save,PLAYER_SLOT);
  assert.equal(plan[0].id,PLAYER_SLOT);
  assert.equal(plan[1].id,8);
  assert.equal(new Set(plan.map(b=>b.id)).size,54);
});

test('a saved raised course, holes and loose reservations survive reloading and more stacking',()=>{
  const play=tower();
  const {layout,blocks}=play;
  for (const b of blocks.slice(9,12)) layout.place(b,layout.targets[0]);
  layout.float(blocks[7],new THREE.Vector2(.43,-.25));
  layout.place(blocks[20],layout.targets[0]);
  const save=structuredClone(snapshot(play));
  const restored=tower();
  restoreBoard(restored.layout,save);
  assert.deepEqual(snapshot(restored).rows,save.rows);
  assert.deepEqual(snapshot(restored).blocks,save.blocks);
  assert.equal(restored.layout.bottom,1);
  restored.layout.putBack(restored.blocks[7]);
  restored.layout.place(restored.blocks[0],restored.layout.targets[0]);
  assert.equal(new Set(restored.blocks.map(b=>b.slot)).size,54);
  restored.layout.reset();
  assert.ok(restored.blocks.every(b=>b.slot===b.home));
});

test('flight starts silent and each nearby source pans in three dimensions',()=>{
  const parts=palacePlan(snapshot(tower()),PLAYER_SLOT);
  assert.ok(parts.every(p=>!spatial(start,p)));
  const at={...start,z:20};
  const audible=parts.map(p=>spatial(at,p)).filter(Boolean);
  assert.ok(audible.length>1 && audible.some(p=>p.pan<0) && audible.some(p=>p.pan>0));
  assert.ok(audible.every(p=>p.gain>0 && p.gain<=1));
  const b={x:0,y:6,z:0};
  const ear={x:0,y:5,z:0,pitch:0,yaw:0};
  assert.equal(spatial(ear,b).elevation,1);
  ear.y=7;
  assert.equal(spatial(ear,b).elevation,-1);
  ear.y=6;
  ear.x=-2;
  const close=spatial(ear,b);
  assert.equal(close.pan,1);
  ear.yaw=Math.PI;
  assert.equal(spatial(ear,b).pan,-1);
  ear.yaw=Math.PI/2;
  assert.ok(spatial(ear,b).depth<-.99);
  ear.pitch=Math.PI/2;
  assert.ok(spatial(ear,b).elevation<-.99);
  ear.x=-HEARING+.01;
  assert.ok(spatial(ear,b).gain<.001);
  ear.x=-HEARING;
  assert.equal(spatial(ear,b),null);
});

test('flight hovers and slides along the ceiling, floor, sides and individual solids',()=>{
  assert.ok(clearAt(start.x,start.y,start.z));
  const at={...start,yaw:0};
  fly(at,0,0,0,1);
  assert.deepEqual(at,{...start,yaw:0});
  fly(at,0,0,1,10);
  assert.ok(at.y<=bounds.y[1] && at.y>bounds.y[1]-.15);
  fly(at,0,1,0,5);
  fly(at,1,0,0,10);
  assert.ok(at.x<=bounds.x[1] && at.x>bounds.x[1]-.15);
  fly(at,-1,0,0,4.8);
  fly(at,0,1,0,10);
  assert.ok(at.z>=bounds.z[0] && at.z<bounds.z[0]+.15);
  fly(at,0,0,-1,10);
  assert.ok(at.y>=bounds.y[0] && at.y<bounds.y[0]+.15);
  const target=palacePlan(snapshot(tower()),PLAYER_SLOT)[0];
  const above={x:target.x,z:target.z,y:22,yaw:0};
  fly(above,0,0,-1,6);
  assert.ok(above.y>target.y+target.height/2 && clearAt(above.x,above.y,above.z));
  assert.ok(masonry.every(b=>!clearAt(b.x,b.y,b.z)));
});

test('solid bars in each floating structure meet without intersections',()=>{
  for(const [i,a] of masonry.entries()){
    const c=Math.cos(a.yaw),s=Math.sin(a.yaw);
    for(let j=0;j<i;j++){
      const b=masonry[j];
      if (a.island!==b.island || Math.abs(a.y-b.y)>=(a.height+b.height)/2-.001) continue;
      const dx=a.x-b.x,dz=a.z-b.z;
      assert.ok(Math.abs(dx*c-dz*s)>=(a.width+b.width)/2-.001 ||
        Math.abs(dz*c+dx*s)>=(a.depth+b.depth)/2-.001,'overlap at '+i+' and '+j);
    }
  }
});

test('each assembly uses both standing and horizontal blocks and exposes its six recordings to open air',()=>{
  const parts=palacePlan(snapshot(tower()),PLAYER_SLOT);
  for(let i=0;i<9;i++){
    const island=parts.filter(p=>p.island===i);
    assert.equal(island.length,6);
    assert.ok(island.some(p=>p.height>p.width*2));
    assert.ok(island.some(p=>p.width>p.height*2));
    for(const b of island){
      const accessible=[...Array(32)].some((_,n)=>{
        const a=n*Math.PI/8;
        const x=b.x+Math.sin(a)*1.8,z=b.z+Math.cos(a)*1.8,y=b.y+(n<16?.96:0);
        for(let t=y;t<=22;t+=.25) if(!clearAt(x,t,z)) return false;
        return true;
      });
      assert.ok(accessible,'inaccessible block '+b.id);
    }
  }
});
