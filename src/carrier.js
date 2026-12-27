import * as THREE from 'three';
import { carrierPlan, framing } from './carrier-plan.js';
import { restoreTiles } from './saved-tiles.js';

const {clamp,lerp,smoothstep}=THREE.MathUtils;
const get=id=>document.getElementById(id);
const pos=new THREE.Vector3(), target=new THREE.Vector3(), view=new THREE.Quaternion();
const worldUp=new THREE.Vector3(0,1,0), origin=new THREE.Vector3(), axis=new THREE.Vector3();
const rotationMatrix=new THREE.Matrix4();
const defaultYaw=.64, defaultPitch=.48;
const ease=(t,a,b)=>smoothstep(t,a,b);

// This is a pose of the existing tower. Slot ownership, rows, materials and
// sound assignments stay unchanged while the meshes are in motion.
export class Carrier {
  constructor(play,saved) {
    this.play=play;
    this.stage=play.stage;
    this.audio=play.audio;
    this.saved=saved;
    this.owned=new Set();
    this.pointers=new Map();
    this.events=new AbortController();
    this.panel=get('carrier');
    this.angle=defaultYaw;
    this.pitch=defaultPitch;
    this.zoom=1;
    this.pan=0;
    this.panX=0;
    this.t=0;
    this.velocity=0;
  }

  async enter(revisit) {
    const {stage,play}=this;
    const plan=carrierPlan(this.saved);
    let models=play.blocks;
    if(revisit) {
      // An older save can have a different finish or mix. Reuse its exact
      // geometry and palette without writing anything into the live blocks.
      models=this.saved.blocks.map(b=>({...b,level:0}));
      try {
        await restoreTiles(stage,models,this.saved,this.owned);
      } catch(error) {
        for(const asset of this.owned) asset.dispose();
        throw error;
      }
    }
    this.parts=plan.map(dock=>{
      const live=play.blocks[dock.id], b=models[dock.id];
      const start=live.mesh.position.clone();
      const orientation=live.mesh.quaternion.clone();
      const scale=live.mesh.scale.x;
      if(revisit) {
        live.mesh.visible=false;
        b.mesh.position.copy(start);
        b.mesh.quaternion.copy(orientation);
        stage.tower.group.add(b.mesh);
      }
      if(live.roof) live.roof.visible=false;
      const angle=2.4*dock.index;
      const radial=new THREE.Vector3(dock.position.x,0,dock.position.z);
      if(radial.length()<.75) radial.set(Math.cos(angle),0,Math.sin(angle));
      radial.normalize().multiplyScalar(1.6+.41*(dock.index%3));
      return {dock,live,b,start,orientation,scale,radial,
        tint:b.state.uPlay.value, edge:b.edges?.material.opacity};
    });
    this.hits=[];
    this.parts.forEach(({b})=>b.mesh.traverse(m=>{if(m.isMesh) this.hits.push(m);}));
    this.models=models;
    for(const tile of play.controls.tiles.items) tile.mesh.visible=false;
    stage.carrier=this;
    stage.lastNow=0;
    document.body.classList.add('exploring');
    stage.canvas.setAttribute('aria-hidden','true');
    this.panel.hidden=false;
    get('carrier-tip').textContent='';
    this.bind();
    get('carrier-back').focus({preventScroll:true});
  }

  hint(text) {
    const tip=get('carrier-tip');
    clearTimeout(this.timer);
    tip.textContent=text;
    tip.classList.remove('fade');
    this.timer=setTimeout(()=>tip.classList.add('fade'),3900);
  }

  bind() {
    const surface=get('turn');
    const on=(el,event,handler)=>el.addEventListener(event,handler,{signal:this.events.signal});
    const fit=()=>{
      this.zoom=1;this.pan=0;this.panX=0;this.velocity=0;
      this.angle=defaultYaw;this.pitch=defaultPitch;
      get('carrier-fit').hidden=true;
    };
    on(get('carrier-back'),'click',()=>this.back());
    on(get('carrier-fit'),'click',fit);
    on(get('carrier-replay'),'click',()=>{
      if(this.leaving || this.t<1) return;
      this.stop();
      fit();
      this.replaying=true;
    });
    const pair=()=>{
      const [a,b]=this.pointers.values();
      return {span:Math.max(4,Math.hypot(a.x-b.x,a.y-b.y)),x:(a.x+b.x)/2,y:(a.y+b.y)/2};
    };
    const zoomBy=rate=>{
      this.zoom=clamp(this.zoom*rate,1,3.4);
      const limit=(1-1/this.zoom)*10;
      this.pan=clamp(this.pan,-limit,limit);
      this.panX=clamp(this.panX,-limit*.43,limit*.43);
      get('carrier-fit').hidden=this.zoom<=1.01;
    };
    on(surface,'pointerdown',e=>{
      if(this.leaving || this.t<1 || e.button!==0 || this.pointers.size>=2) return;
      surface.setPointerCapture(e.pointerId);
      this.velocity=0;
      this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,at:e.timeStamp,travel:0});
      if(this.pointers.size>1) for(const p of this.pointers.values()) p.travel=100;
    });
    on(surface,'pointermove',e=>{
      const p=this.pointers.get(e.pointerId);
      if(!p) return;
      const dx=e.clientX-p.x,dy=e.clientY-p.y;
      const before=this.pointers.size===2 ? pair() : null;
      const elapsed=Math.max(8,e.timeStamp-p.at);
      p.x=e.clientX;p.y=e.clientY;p.at=e.timeStamp;
      p.travel+=Math.hypot(dx,dy);
      if(before) {
        const after=pair();
        const pixel=this.stage.camera.top*2/(this.stage.camera.zoom*this.stage.height);
        this.pan+=(after.y-before.y)*pixel;
        this.panX-=(after.x-before.x)*pixel;
        zoomBy(after.span/before.span);
      } else if(p.travel>6) {
        const yaw=dx*4.2/Math.min(this.stage.width,740);
        this.angle-=yaw;
        this.pitch=clamp(this.pitch+dy*2.4/this.stage.height,-.81,.89);
        this.velocity=clamp(-yaw*1000/elapsed,-2.8,2.8);
      }
    });
    on(surface,'pointerup',e=>{
      const p=this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if(!p || this.leaving) return;
      if(e.timeStamp-p.at>70) this.velocity=0;
      if(p.travel<=6) this.listen(e);
    });
    for(const event of ['pointercancel','lostpointercapture']) {
      on(surface,event,e=>this.pointers.delete(e.pointerId));
    }
    on(surface,'wheel',e=>{
      e.preventDefault();
      if(!this.leaving && this.t===1) zoomBy(Math.exp(-e.deltaY*.001));
    });
    on(window,'keydown',e=>{
      if(e.key==='Escape') this.back();
      if(e.key==='ArrowRight') this.angle-=.13;
      if(e.key==='ArrowLeft') this.angle+=.13;
      if(e.key==='ArrowUp') this.pitch=Math.min(.89,this.pitch+.08);
      if(e.key==='ArrowDown') this.pitch=Math.max(-.81,this.pitch-.08);
    });
    on(document,'visibilitychange',()=>{
      if(document.hidden) {this.pointers.clear();this.stop();}
    });
  }

  listen(e) {
    const point=this.play.point(e), ray=this.play.ray;
    const {camera,width,height}=this.stage;
    for(const [x,y] of [[0,0],[0,6],[0,-6],[6,0],[-6,0]]) {
      ray.setFromCamera(new THREE.Vector2(point.x+2*x/width,point.y+2*y/height),camera);
      const hit=ray.intersectObjects(this.hits,false).find(h=>h.object.visible && h.object.parent.visible);
      if(!hit) continue;
      let root=hit.object;
      while(root.parent!==this.stage.tower.group) root=root.parent;
      const b=this.parts.find(part=>part.b.mesh===root)?.b;
      if(!b) return;
      const voices=this.audio.voices;
      this.audio.unlock();
      if(voices.has(b)) this.audio.stop(b);
      else {
        if(voices.size>=5) this.audio.stop(voices.keys().next().value);
        this.audio.start(b);
      }
      return;
    }
  }

  stop() {
    for(const b of this.models) this.audio.stop(b,true);
  }

  back() {
    if(this.leaving) return;
    this.stop();
    this.pointers.clear();
    this.leaving=true;
    this.velocity=0;
    this.replaying=false;
    get('carrier-tip').classList.add('fade');
  }

  update(now) {
    const {stage}=this;
    const dt=this.last ? Math.min(.24,(now-this.last)/1000) : 0;
    this.last=now;
    const rewind=this.leaving || this.replaying;
    this.t=stage.reduced ? (this.leaving?0:1) : clamp(this.t+dt*(rewind?-1/1.55:1/3.15),0,1);
    const t=this.t;
    if(this.leaving && t===0) return this.dispose();
    if(this.replaying && t===0) this.replaying=false;
    if(t===1 && !this.ready) {
      this.ready=true;
      this.hint('Drag to turn · Tap to listen');
    }
    get('carrier-replay').hidden=t<1 || stage.reduced;
    if(!this.pointers.size && !stage.reduced) {
      this.angle+=this.velocity*dt;
      this.velocity*=Math.exp(-4.6*dt);
    }
    const blend=ease(t,0,.92);
    const center=2.02+stage.climb;
    const reveal=ease(t,.22,.94);
    const yaw=this.angle+.39*(1-blend);
    const basis=stage.computeBasis(yaw,this.pitch);
    const {camera}=stage;
    const frame=framing(basis,stage.width/stage.height);
    target.set(0,center,0).addScaledVector(basis.right,frame.x+this.panX).addScaledVector(basis.up,frame.y+this.pan);
    rotationMatrix.lookAt(basis.dir,origin,worldUp);
    view.setFromRotationMatrix(rotationMatrix);
    camera.quaternion.slerp(view,blend);
    axis.set(0,0,1).applyQuaternion(camera.quaternion);
    camera.position.copy(stage.aim).lerp(target,blend).addScaledVector(axis,42);
    const space=lerp(2*camera.top/camera.zoom,frame.height/this.zoom,blend);
    camera.zoom=2*camera.top/(space+2.9*Math.sin(t*Math.PI));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    stage.gradePass.uniforms.uExtraDepth.value+=blend*14;
    stage.gradePass.uniforms.uCarrier.value=blend;

    // Centres rise together. Each beam slides clear, rolls and docks in a
    // wave from the lower exhausts to the nose, exposing its tile pigment.
    const rise=ease(t,.04,.81);
    for(const {dock,b,start,scale,orientation,radial,tint,edge} of this.parts) {
      const {mesh,state}=b;
      const delay=dock.index*.0038;
      const local=t-delay;
      const lock=ease(local,.32,.785);
      const out=ease(t,.035+delay*.22,.33)*(1-lock);
      const turn=ease(local,.14,.57);
      const slot=ease(local,.19,.752);
      pos.copy(start).lerp(dock.position,slot).addScaledVector(radial,out);
      pos.y=lerp(start.y,center+dock.position.y,rise);
      mesh.position.copy(pos);
      mesh.quaternion.copy(orientation).slerp(dock.rotation,turn);
      mesh.scale.setScalar(lerp(scale,1,ease(t,0,.28)));
      const active=this.audio.voices.has(b);
      if(active) this.audio.position(b,pos.project(camera).x,0,.94);
      const pulse=ease(local,.54,.755)*(1-ease(local,.755,.85));
      const pigment=active ? 1 : b.layers ? .86 : .52;
      state.uPlay.value=lerp(tint,pigment,reveal);
      state.uAssembly.value=reveal*(active ? .32 : 1);
      state.uHit.value=pulse*.85+(active ? .94 : 0);
      state.uLevel.value=active ? b.level : 0;
      if(b.edges) b.edges.material.opacity=lerp(edge,.07,blend)+pulse*.28+(active ? .65 : 0);
    }
  }

  dispose() {
    this.events.abort();
    clearTimeout(this.timer);
    const {play,stage}=this;
    for(const {b,live,start,orientation,scale,edge} of this.parts) {
      if(live!==b) b.mesh.removeFromParent();
      live.mesh.visible=true;
      live.mesh.position.copy(start);
      live.mesh.quaternion.copy(orientation);
      live.mesh.scale.setScalar(scale);
      if(live.roof) live.roof.visible=!!live.loose || live.slot?.layer===play.layout.top;
      if(edge!=null) live.edges.material.opacity=edge;
      live.state.uAssembly.value=0;
      live.state.uPlay.value=live.state.uHit.value=live.state.uLevel.value=0;
    }
    for(const asset of this.owned) asset.dispose();
    stage.gradePass.uniforms.uCarrier.value=0;
    stage.carrier=null;
    play.suspended=false;
    for(const tile of play.controls.tiles.items) tile.mesh.visible=true;
    this.panel.hidden=true;
    get('carrier-fit').hidden=true;
    document.body.classList.remove('exploring');
    stage.canvas.removeAttribute('aria-hidden');
    play.controls.tiles.measure();
    play.controls.refresh();
    get('save').focus({preventScroll:true});
  }
}
