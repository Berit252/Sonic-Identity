import * as THREE from 'three';
import { PLAYER_SLOT } from './echo-box.js';
import { palacePlan, start, spatial, fly, islands } from './palace-plan.js';
import { architecture, mountTiles } from './palace-world.js';

const get = id => document.getElementById(id);
const clamp = THREE.MathUtils.clamp;
const idle = new THREE.Color(0x966947), lit = new THREE.Color(0xffc472);
const color = new THREE.Color();

export class Palace {
  constructor(play, saved, exit) {
    this.stage = play.stage;
    this.audio = play.audio;
    this.saved = saved;
    this.exit = exit;
    this.pillars = palacePlan(saved, PLAYER_SLOT);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75,1,.055,125);
    this.listener = {...start};
    this.owned = new Set();
    this.keys = new Set();
    this.events = new AbortController();
    this.time = 0;
    this.stick = {x:0, y:0};
    this.map = get('map').getContext('2d');
    this.tip = get('walk-tip');
    this.hud = get('palace');
    this.originalTone = this.stage.renderer.toneMapping;
  }

  async build(progress) {
    this.courts = architecture(this.scene,this.pillars,this.stage);
    await progress(51);
    await mountTiles(this.scene,this.stage,this.pillars,this.saved,this.owned);
    await progress(75);
    this.stage.renderer.toneMapping = THREE.NoToneMapping;
    this.render();
    await progress(100);
  }

  enter() {
    this.hud.hidden = false;
    this.ready = true;
    this.bind();
    this.tip.textContent = this.stage.touch ? 'Joystick to fly · Swipe to look' : 'WASD to fly · Space up · Shift down';
    this.tip.style.opacity = 1;
    this.drawMap();
    this.hud.tabIndex=-1;
    this.hud.focus({preventScroll:true});
  }

  bind() {
    const on = (el,type,fn) => el.addEventListener(type,fn,{signal:this.events.signal});
    const stick = get('stick'), look = get('look');
    this.lift = new Map();
    for (const [id,dir] of [['rise',1],['descend',-1]]) {
      const button=get(id);
      on(button,'pointerdown',e=>{
        e.preventDefault();
        this.audio.unlock();
        button.setPointerCapture(e.pointerId);
        this.lift.set(e.pointerId,dir);
        button.classList.add('held');
      });
      for(const event of ['pointerup','pointercancel','lostpointercapture']) {
        on(button,event,e=>{
          this.lift.delete(e.pointerId);
          button.classList.remove('held');
        });
      }
      on(button,'click',e=>{
        if (e.detail===0) fly(this.listener,0,0,dir,.15);
      });
    }
    let stickId, lookId, x, y;
    const joystick = e => {
      if (e.pointerId!==stickId) return;
      const box = stick.getBoundingClientRect(), radius = .31*box.width;
      const u = e.clientX - box.left - box.width/2;
      const v = e.clientY - box.top - box.height/2;
      const len = Math.hypot(u,v);
      const scale = clamp((len/radius-.08)/.92,0,1)/Math.max(1,len);
      this.stick.x = u*scale;
      this.stick.y = -v*scale;
      stick.lastElementChild.style.transform = 'translate('+this.stick.x*radius+'px,'+(-this.stick.y*radius)+'px)';
    };
    const resetStick = () => {
      stickId = null;
      this.stick.x = this.stick.y = 0;
      stick.lastElementChild.style.transform = '';
    };
    on(stick,'pointerdown',e=>{
      if (stickId!=null || e.button!==0) return;
      this.audio.unlock();
      stickId = e.pointerId;
      stick.setPointerCapture(stickId);
      joystick(e);
    });
    on(stick,'pointermove',joystick);
    on(look,'pointerdown',e=>{
      if (lookId!=null || e.button!==0) return;
      this.audio.unlock();
      lookId = e.pointerId;
      look.setPointerCapture(lookId);
      x = e.clientX;
      y = e.clientY;
    });
    on(look,'pointermove',e=>{
      if (e.pointerId!==lookId) return;
      const k = 2.75/Math.max(320,Math.min(this.stage.width,this.stage.height));
      this.listener.yaw += (e.clientX-x)*k;
      this.listener.pitch = clamp(this.listener.pitch-(e.clientY-y)*k*.76,-1.17,1.2);
      x=e.clientX;
      y=e.clientY;
    });
    for (const event of ['lostpointercapture','pointercancel','pointerup']) {
      on(stick,event,e=>{if(e.pointerId===stickId) resetStick();});
      on(look,event,e=>{if(e.pointerId===lookId) lookId=null;});
    }
    const reset = () => {
      this.keys.clear();
      this.lift.clear();
      for (const b of get('altitude').children) b.classList.remove('held');
      resetStick();
      lookId=null;
    };
    on(window,'blur',reset);
    on(window,'resize',reset);
    on(document,'visibilitychange',()=>{
      reset();
      if (document.hidden) this.stop();
    });
    on(window,'pagehide',()=>this.stop());
    on(window,'keydown',e=>{
      if(e.key==='Escape') return this.exit();
      if (e.metaKey || e.ctrlKey || e.altKey || !/^(Key[WASDQE]|Space|ShiftLeft|ShiftRight|Arrow(Up|Down|Left|Right))$/.test(e.code)) return;
      e.preventDefault();
      this.audio.unlock();
      this.keys.add(e.code);
    });
    on(window,'keyup',e=>this.keys.delete(e.code));
    on(get('exit'),'click',this.exit);
  }

  stop() {
    for (const p of this.pillars) this.audio.stop(p,true);
  }

  soundError() {
    this.tip.textContent='Some sounds are unavailable';
    this.tip.style.opacity=1;
    this.warnedAt=this.time;
  }

  frame(dt) {
    if (!this.ready || document.hidden) return;
    this.time+=dt;
    const at = this.listener;
    const key = code => Number(this.keys.has(code));
    at.yaw += (key('ArrowRight') - key('ArrowLeft'))*dt*1.85;
    const side = key('KeyD')-key('KeyA')+this.stick.x;
    const forward = key('KeyW')-key('KeyS')+key('ArrowUp')-key('ArrowDown')+this.stick.y;
    let lift=key('Space')+key('KeyE')-key('ShiftLeft')-key('ShiftRight')-key('KeyQ');
    for(const dir of this.lift.values()) lift+=dir;
    fly(at,side,forward,clamp(lift,-1,1),dt);
    if (this.time - (this.warnedAt || 0)>5 || (!this.warnedAt && at.z < start.z - 2)) this.tip.style.opacity=0;
    let soundChanged = false;
    const {lights}=this.courts;
    let strip=0;
    for (const p of this.pillars) {
      const position = spatial(at,p);
      const playing = this.audio.voices.has(p);
      if (position && !p.unavailable) {
        if (!playing) this.audio.start(p,position);
        this.audio.position(p,position.pan,0,position.gain,position);
      } else if (playing) this.audio.stop(p);
      const on = this.audio.voices.has(p);
      soundChanged ||= playing!==on;
      const state=p.state;
      const k = 1-Math.exp(-dt*8);
      const amount = on ? Math.min(1,position.gain*2.25) : 0;
      state.uPlay.value += (.28+.72*amount-state.uPlay.value)*k;
      state.uHit.value += (amount-state.uHit.value)*k;
      state.uLevel.value = p.level;
      color.copy(idle).lerp(lit,state.uHit.value).multiplyScalar(1+p.level*.62);
      for (let j=0;j<4;j++) lights.setColorAt(strip++,color);
    }
    lights.instanceColor.needsUpdate=true;
    if (soundChanged || this.lastMap==null || this.time-this.lastMap>.05) this.drawMap();
    this.render();
  }

  render() {
    const {width,height,renderer} = this.stage;
    const at=this.listener;
    const camera=this.camera;
    camera.aspect=width/height;
    camera.fov=clamp(76/Math.pow(camera.aspect,.19),62,88);
    camera.updateProjectionMatrix();
    camera.position.set(at.x,at.y,at.z);
    camera.rotation.set(at.pitch,-at.yaw,0,'YXZ');
    this.courts.dome.position.copy(camera.position);
    if (!this.stage.reduced) this.courts.chimes.position.y=.11*Math.sin(this.time*.83);
    renderer.setRenderTarget(null);
    renderer.render(this.scene,camera);
  }

  drawMap() {
    this.lastMap=this.time;
    const c=this.map, at=this.listener;
    c.clearRect(0,0,240,240);
    c.save();
    c.translate(120,120);
    c.scale(2.98,2.98);
    const offsetX=clamp(at.x,-8,8),offsetZ=clamp(at.z,-8,10);
    c.translate(-offsetX,-offsetZ);
    c.fillStyle='#fff4';
    for (const [x,,z,a,k] of islands) {
      c.save();
      c.translate(x,z);
      c.rotate(-a);
      c.fillRect(-4.5*k,-3.5*k,9*k,7*k);
      c.restore();
    }
    for (const p of this.pillars) {
      const on=this.audio.voices.has(p);
      c.fillStyle=on?'#ff9367':p.layers?'#ffdb8f':'#fffc';
      c.beginPath();
      c.arc(p.x,p.z,on?1.27:.61,0,Math.PI*2);
      c.fill();
      if (on && Math.abs(p.y-at.y)>1.2) {
        const dir=p.y>at.y?-1:1;
        c.beginPath();
        c.moveTo(p.x-1.1,p.z+dir*1.75);
        c.lineTo(p.x,p.z+dir*3.3);
        c.lineTo(p.x+1.1,p.z+dir*1.75);
        c.fill();
      }
    }
    c.translate(at.x,at.z);
    c.rotate(at.yaw);
    c.beginPath();
    c.moveTo(0,-4);
    c.lineTo(2.35,2.1);
    c.lineTo(0,1.4);
    c.lineTo(-2.35,2.1);
    c.closePath();
    c.strokeStyle='#171717';
    c.lineWidth=.8;
    c.stroke();
    c.fillStyle='#fff';
    c.fill();
    c.restore();
  }

  dispose() {
    this.ready=false;
    this.events.abort();
    this.stop();
    this.hud.hidden=true;
    for(const b of get('altitude').children) b.classList.remove('held');
    get('stick').lastElementChild.style.transform='';
    this.stage.renderer.toneMapping=this.originalTone;
    // Materials belong to the visit. Tower geometry and maps outlive it.
    for (const root of this.scene.children) {
      root.traverse(m=>{
        if (m.isInstancedMesh) m.dispose();
        if (!root.userData.palaceTile && m.geometry) this.owned.add(m.geometry);
        if (m.material) this.owned.add(m.material);
        m.shadow?.dispose();
      });
    }
    for (const asset of this.owned) asset.dispose();
    this.scene.clear();
  }
}
