import { mulberry32 } from './block-textures.js';

// Centre, elevation, depth, rotation, unit scale. The flight volume leaves
// enough room to go over every crown and underneath every hanging course.
export const islands = [
  [-5.9, 2.15, 21, .18, 1], [6.8, 2.7, 15.2, -.44, 1.18],
  [3.45, 5.15, -1.6, -.16, 1.27], [-10.9, -.45, 5.6, .68, .96],
  [-18.8, 6.55, -9.7, 1.71, 1.21], [-3.4, -1.4, -17.6, -.62, 1.07],
  [14.8, 3.1, -17.5, 2.1, 1.15], [20.8, 7.2, 1.35, -1.04, .93],
  [-21.1, 8.1, 17.3, -2.43, .78]
];
export const start = { x:0, y:5.1, z:32, yaw:.012, pitch:-.105 };
export const bounds = { x:[-31,31], y:[-11,23], z:[-29,35], radius:36 };
export const sizes = {
  flat:[3,.5,1], cross:[1,.5,3], beam:[3,1,.5], upright:[1,3,.5], fin:[.5,3,1]
};

export function assembly([cx,cy,cz,yaw,unit], index) {
  const random = mulberry32(8714+index*4141);
  const parts=[];
  const c=Math.cos(yaw), s=Math.sin(yaw);
  const mirror = index%3===1 ? -1 : 1;
  function add(type,u,y,v,voice) {
    const [w,h,d]=sizes[type];
    const x=u*unit*mirror, z=v*unit;
    const part={type,x:cx+c*x+s*z,y:cy+unit*y,z:cz-s*x+c*z,
      width:w*unit,height:h*unit,depth:d*unit,unit,yaw,voice,island:index};
    parts.push(part);
    return part;
  }
  // Each part is one whole bar. Broken courses narrow as they descend.
  const layers = 5+Math.floor(random()*6);
  for(let i=0;i<layers;i++){
    const n=Math.max(1,7-i);
    const shift=.5*Math.round(Math.sin(index+i*.55)*i*.41);
    for(let j=0;j<n;j++){
      for(let k=0;k<(i<3?3:i<6?2:1);k++) {
        if(i>0 && (j===0 || j===n-1) && random()<.27) continue;
        const v=j-(n-1)*.5, u=(k-(i<3?1:i<6?.5:0))*3;
        const extra = random()<.3 ? .5*Math.round(random()*2) : 0;
        const off = Math.sign(u)*extra;
        if(i%2) add('cross',v+shift,-.25-i*.5,u+off);
        else add('flat',u+off+shift,-.25-i*.5,v,i===0&&j===6&&k===2 ? 2 : undefined);
      }
    }
  }
  for(let j=0;j<3;j++){
    add('upright',j-1,-layers*.5-1.5,-.25+j*.5);
  }

  // One family grows as uneven teeth. The other projects horizontally.
  const frontHeight=[1,2,2,1,3,1,2,1,2][index%9];
  for(let i=0;i<frontHeight;i++) {
    add('upright',2.5,1.5+3*i,1.25,i===0?0:undefined);
    if(i===0 || random()>.55) add('fin',1.75,1.5+3*i,1);
  }
  if(index%2===0) add('flat',2.96,frontHeight*3+.25,1);
  const courses=1+index%4;
  for(let i=0;i<courses;i++) {
    const x=-1.45+Math.sin(i*2.3+index)*.61;
    add('beam',x,.5+i,2.25,i===courses-1?1:undefined);
    add('flat',x-.28,.25+i,1.5);
    if(random()>.35) add('flat',x+.24,.75+i,1.5);
  }
  // A clustered spine and two cantilevers, all on the back of the raft.
  const high=[2,1,4,1,2,2,1,3,1][index%9];
  const spine=index===2?-.5:-1.5+(index%3);
  for(let j=0;j<5;j++){
    const n=j===2?high:1+Math.floor(random()*high*.8);
    for(let i=0;i<n;i++){
      add('upright',spine+j-2,1.5+i*3,-1.25,j===2 && i===n-1 ? 3:undefined);
      if(random()>.26) add('upright',spine+j-2,1.5+i*3,-1.75);
    }
  }
  const shelf=1+Math.floor(random()*3);
  for(let i=0;i<shelf;i++) {
    add('beam',2.65+i*.57,i+.5,-2.25,i===shelf-1?4:undefined);
    add('flat',2.91+i*.38,i+.25,-3);
  }
  const offset=-4.5-random()*.28;
  for(let i=0;i<3+index%5;i++) {
    add('cross',offset,.25+i*.5,-.48+(i%2)*.52,i===2+index%5?5:undefined);
  }
  for(let i=0;i<2+index%4;i++) add('flat',spine+.46*i,high*3-.25-i*.5,-.5);
  return parts;
}

export const masonry=islands.flatMap(assembly);
const sockets=masonry.filter(b=>b.voice!=null).sort((a,b)=>
  a.voice-b.voice || a.island-b.island);
// The customized piece and first recording face the approach at different
// angles and heights, belonging to separate, non-aligned structures.
const firstLow=sockets.findIndex(p=>p.island===1 && p.voice===2);
[sockets[1],sockets[firstLow]]=[sockets[firstLow],sockets[1]];

export function palacePlan(saved, playerId) {
  const rank = b => b.id === playerId ? 3 : b.layers?.some(l => l.takeId) ? 2 : b.layers ? 1 : 0;
  const blocks = saved.blocks.slice().sort((a,b) =>
    rank(b) - rank(a) || (b.slot ?? Infinity) - (a.slot ?? Infinity) || a.id - b.id);
  return sockets.map((location,i)=>({...blocks[i],...location,level:0}));
}

const groups=islands.map(([x,,z,yaw,scale],i)=>({
  x,z,r:scale*10,c:Math.cos(yaw),s:Math.sin(yaw),parts:masonry.filter(p=>p.island===i)
}));

export function clearAt(x,y,z) {
  if (x*x+z*z>bounds.radius**2) return false;
  if(x<bounds.x[0]||x>bounds.x[1]||y<bounds.y[0]||y>bounds.y[1]||z<bounds.z[0]||z>bounds.z[1]) return false;
  for(const {x:cx,z:cz,r,c,s,parts} of groups){
    if(Math.abs(x-cx)>r||Math.abs(z-cz)>r) continue;
    for(const b of parts){
      if(Math.abs(y-b.y)>b.height/2+.21) continue;
      const dx=x-b.x, dz=z-b.z;
      if(Math.abs(dx*c-dz*s)<b.width/2+.21 && Math.abs(dx*s+dz*c)<b.depth/2+.21) return false;
    }
  }
  return true;
}

// A released stick hovers. Resolve each axis separately to slide along
// the invisible boundary and prevent tunnelling through a thin bar.
export function fly(at,side,forward,lift,dt) {
  const k=6.4*dt/Math.max(1,Math.hypot(side,forward,lift));
  const c=Math.cos(at.yaw),s=Math.sin(at.yaw);
  const dx=(side*c+forward*s)*k, dz=(side*s-forward*c)*k, dy=lift*k;
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy,dz)/.14));
  for (let i=0;i<steps;i++) {
    if (dy && clearAt(at.x,at.y+dy/steps,at.z)) at.y+=dy/steps;
    if (dx && clearAt(at.x+dx/steps,at.y,at.z)) at.x+=dx/steps;
    if (dz && clearAt(at.x,at.y,at.z+dz/steps)) at.z+=dz/steps;
  }
}

export const HEARING=6.4;
export function spatial(at,b) {
  const dx=b.x-at.x,dy=b.y-at.y,dz=b.z-at.z;
  const d=Math.hypot(dx,dy,dz);
  if (d>=HEARING) return null;
  const c=Math.cos(at.yaw),s=Math.sin(at.yaw),cp=Math.cos(at.pitch),sp=Math.sin(at.pitch);
  const t=Math.min(1,(HEARING-d)/(HEARING-1));
  const forward=dx*s-dz*c;
  const scale=1/Math.max(.001,d);
  return {
    pan:(dx*c+dz*s)*scale, elevation:(dy*cp-forward*sp)*scale,
    depth:-(forward*cp+dy*sp)*scale, gain:.92*t*t*(3-2*t)
  };
}
