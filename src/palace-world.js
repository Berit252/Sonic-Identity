import * as THREE from 'three';
import { masonry, islands, assembly } from './palace-plan.js';
import { mulberry32, createBlockAtlas } from './block-textures.js';
import { applyTileGlaze, tileState } from './block-tower.js';
import { PLAYER_SLOT, loadBox } from './echo-box.js';
import { paint } from './tile-editor.js';
import { tileDesign } from './tile-patterns.js';

const slate = 0x39434b, stone = 0x59636b, bronze = 0xaa7653;
const coral = 0xff542b, ivory = 0xffe5b8;
const sky = 0xe1ebed;
const matrix = new THREE.Matrix4();
const rgb = new THREE.Color();

// One draw per material for all of the cut stone, the metal and the lights.
function batch(scene, material, shadows = false, geometry = new THREE.BoxGeometry()) {
  const parts = [];
  return {
    add(x,y,z,w,h,d,color,angle=0,roll=0,rx=0) {
      parts.push([x,y,z,w,h,d,color,angle,roll,rx]);
    },
    finish() {
      const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
      parts.forEach(([x,y,z,w,h,d,color,angle,roll,rx], i) => {
        matrix.makeRotationFromEuler(new THREE.Euler(rx,angle,roll,'YZX')).scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
        mesh.setMatrixAt(i,matrix);
        mesh.setColorAt(i,rgb.setHex(color));
      });
      mesh.castShadow = mesh.receiveShadow = shadows;
      scene.add(mesh);
      parts.length = 0;
      return mesh;
    }
  };
}

function angles(p) {
  const standing=p.type==='upright'||p.type==='fin';
  return {rx: standing||p.type==='beam' ? Math.PI/2:0,
    ry:p.yaw+(p.type==='cross'||p.type==='fin'?Math.PI/2:0),
    rz:standing?Math.PI/2:0};
}

function sun(scene,x,y,z,r) {
  for (const [scale, width, color] of [[1,.031,coral],[1.07,.008,0xff8765],[.83,.009,ivory]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r*scale,width,6,80),new THREE.MeshBasicMaterial({color}));
    ring.position.set(x,y,z);
    scene.add(ring);
  }
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(r*3.2,r*3.2),new THREE.ShaderMaterial({
    depthWrite:false, transparent:true, side:THREE.DoubleSide,
    vertexShader:`varying vec2 tc; void main(){ tc=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader:`varying vec2 tc; void main(){
      float d=abs(length(tc-.5)-.3125);
      gl_FragColor=vec4(1.,.25,.095,.48*exp(-35.*d)+.13*exp(-11.*d));
    }`
  }));
  glow.position.set(x,y,z+.05);
  scene.add(glow);
}

export function architecture(scene, pillars, stage) {
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.FogExp2(sky, .036);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(78,32,20),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 dir;
      void main(){
        vec3 v=normalize(dir);
        float sun=max(0.,dot(v,normalize(vec3(-.45,.51,-.96))));
        vec3 col=mix(vec3(.89,.928,.936),vec3(.46,.58,.66),smoothstep(.02,1.,abs(v.y)));
        col+=vec3(.31,.245,.176)*(pow(sun,9.)+.58*pow(sun,105.));
        float grain=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
        gl_FragColor=vec4(col+(grain-.5)*.026,1.);
      }`
  }));
  dome.renderOrder=-10;
  scene.add(dome);
  scene.add(new THREE.HemisphereLight(0xf4fbff,0xc1c0ca,1.72));
  const key = new THREE.DirectionalLight(0xffecd3,2.03);
  key.position.set(-23,34,13);
  key.castShadow = true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-34,right:34,top:35,bottom:-35,near:.1,far:93});
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias=.028;
  key.shadow.bias=-.00022;
  key.shadow.autoUpdate=false;
  key.shadow.needsUpdate=true;
  scene.add(key);
  // The decorative stock uses the same box mesh and six UV islands as
  // the playable blocks. All structural elements consist of whole pieces.
  const random = mulberry32(901235);
  const steel = [0x26313b,0x303a44,0x455160,0x4f5965,0x303d49,0x3f4a56];
  const batches = [];
  for(const index of [2,8,19,30,37,47]){
    const block = stage.tower.blocks[index];
    const geometry = block.mesh.geometry.clone();
    geometry.scale(1/block.length,1/.47,1/.986);
    const material = new THREE.MeshLambertMaterial({map:block.mesh.material.map});
    material.onBeforeCompile = shader => {
      shader.vertexShader='varying vec2 panel; attribute vec2 faceUV;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\npanel=faceUV;');
      shader.fragmentShader='varying vec2 panel;\n'+shader.fragmentShader.replace(
        '#include <map_fragment>',`
          vec4 relief=texture2D(map,vMapUv);
          float enamel=dot(relief.rgb, vec3(.2126,.7152,.0722));
          vec2 edge=min(panel,1.-panel)/max(fwidth(panel),vec2(.0001));
          float line=min(edge.x,edge.y);
          diffuseColor.rgb *= (.68+.53*enamel)*mix(.28,1.,smoothstep(.15,.86,line));
        `);
    };
    batches.push(batch(scene,material,true,geometry));
  }
  const back = batch(scene,new THREE.MeshLambertMaterial());
  const trace = batch(scene,new THREE.MeshBasicMaterial());
  const lights = batch(scene,new THREE.MeshBasicMaterial());
  const chimes = batch(scene,new THREE.MeshLambertMaterial());
  const threads = batch(scene,new THREE.MeshBasicMaterial({transparent:true,opacity:.31,depthWrite:false}));
  for (const p of masonry) {
    const {x,y,z,yaw,width,height,depth}=p;
    if (p.voice!=null) continue;
    const b=batches[Math.floor(random()*batches.length)];
    const color=steel[Math.floor(random()*steel.length)];
    const {rx,ry,rz}=angles(p);
    b.add(x,y,z,2.963*p.unit,.478*p.unit,.972*p.unit,color,ry,rz,rx);
    if (random()<.083) {
      const up=height>width, dx=up ? width*.36:0, dz=depth*.5;
      trace.add(x+Math.cos(yaw)*dx+Math.sin(yaw)*dz,y+(up?0:height*.36),
        z+Math.cos(yaw)*dz-Math.sin(yaw)*dx,up?.024:width*.95,up?height*.94:.023,.012,coral,yaw);
    }
  }
  // Enamel traces pick up the output of the individual recording. They
  // sit on the block rather than on an architectural frame around it.
  for(const {x,y,z,width,height,depth,yaw} of pillars) {
    const c=Math.cos(yaw), s=Math.sin(yaw);
    for(const sign of [-1,1]){
      const dz=sign*depth*.498;
      lights.add(x+dz*s,y-height*.43,z+dz*c,width*.91,.025,.016,bronze,yaw);
      const dx=sign*width*.498;
      lights.add(x+dx*c,y-height*.43,z-dx*s,.017,.025,depth*.94,bronze,yaw);
    }
  }
  const beacon=pillars.find(p=>p.island===2 && p.voice===3);
  const hx=beacon.x-1.05, hz=beacon.z+2.6;
  sun(scene,hx,beacon.y-2.25,hz,1.68);
  trace.add(hx,beacon.y-6.68,hz,.042,5.45,.04,coral);
  // The skyline shares the same grammar as the reachable islands.
  for(let i=0;i<30;i++){
    const a=i*2.4, radius=48+random()*17;
    const landmark=[Math.cos(a)*radius,random()*17-7,Math.sin(a)*radius,a,1+random()*1.4];
    for(const p of assembly(landmark,i+12)) {
      back.add(p.x,p.y,p.z,p.width*.982,p.height*.983,p.depth*.978,steel[i%6],p.yaw);
    }
  }
  // A few distant fragments drift high above and far beneath the islands.
  for(let i=0;i<303;i++) {
    const x=random()*94-47,z=random()*94-47;
    const y=i%2 ? 24.8+random()*11 : -13-random()*8;
    const k=.18+random()**2*1.43;
    chimes.add(x,y,z,3*k,.5*k,k,steel[i%6],random()*3,(random()-.5)*.68);
  }
  for(const [i,[x,y,z,a,k]] of islands.entries()){
    // Skewed needles and hanging micro-blocks echo the thin verticals
    // above the reference skyline without forming repeated arches.
    for(let j=0;j<6+i%5;j++) {
      const dx=-3.2+random()*5.5,dz=-2.3+random()*2.4;
      const u=x+(dx*Math.cos(a)+dz*Math.sin(a))*k;
      const v=z+(dz*Math.cos(a)-dx*Math.sin(a))*k;
      const h=4+random()**2*13;
      threads.add(u,y+h/2,v,.028,h,.028,slate);
      if (j%3) trace.add(u,y+h,v,.044,.24,.044,j%2?coral:0xffffff);
    }
    const base=5.3+random()*2;
    for(let j=0;j<14;j++){
      const u=x+(random()-.5)*11, v=z+(random()-.5)*7;
      const top=y+base+random()**2*6;
      const scale=.08+random()*.17;
      chimes.add(u,top,v,3*scale,.5*scale,scale,j%5?stone:bronze,a,(random()-.5)*.21);
      threads.add(u,top+1.97,v,.012,3.94,.012,slate);
    }
  }
  for(const b of [...batches,back,trace,threads]) b.finish();
  return {chimes:chimes.finish(),lights:lights.finish(),dome};
}

// Reuse the tower geometry and textures, with independent uniforms so a
// previous save can be visited after changing the studio palette or mix.
export async function mountTiles(scene, stage, pillars, saved, owned) {
  const tower = stage.tower;
  const identical = JSON.stringify(stage.finish) === JSON.stringify(saved.finish);
  const surfaces = new Map();
  const key = design => [design.family,design.version,...design.palette].join('/');
  for (const b of tower.blocks) {
    if (b.mesh.isMesh) surfaces.set(key(b.mesh.userData.design), b.mesh.material.map);
  }
  for (const p of pillars) {
    const source = tower.blocks[p.id];
    const state = p.state = tileState();
    if (p.layers) {
      state.uLayered.value = 1;
      state.uSplit.value = Number(p.layers.length===2);
      state.uPriorTint.value = p.layers[0].recording ? 0 : 1;
      state.uPrevious.value.set(p.layers[0].color);
      state.uNewest.value.set(p.layers.at(-1).color);
    }
    let root;
    if (p.id===PLAYER_SLOT && saved.finish) {
      if (identical) {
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
        paint(box.surface,tileDesign(saved.finish.tile),saved.finish.colors);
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
        const atlas = createBlockAtlas({id:p.id,seed:p.id,design:p.design});
        map = new THREE.CanvasTexture(atlas.canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        owned.add(map);
      }
      const material = applyTileGlaze(new THREE.MeshStandardMaterial({map,roughness:.53,metalness:.09}),state);
      const geometry = source.mesh.geometry || tower.blocks[0].mesh.geometry;
      root = new THREE.Mesh(geometry,material);
    }
    const {rx,ry,rz}=angles(p);
    root.rotation.set(rx,ry,rz,'YZX');
    root.scale.set(2.975/source.length,.486/.47,.983/.986).multiplyScalar(p.unit);
    root.position.set(p.x,p.y,p.z);
    root.traverse(m => { if(m.isMesh) m.castShadow = m.receiveShadow = true; });
    root.userData.palaceTile = true;
    scene.add(root);
  }
}
