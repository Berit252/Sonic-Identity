import * as THREE from 'three';

// Each entry gives a beam's long axis and the lower corner of its bay.
// Capitals roll the beam onto its other face. The small clearance between
// bays accommodates the slightly different lengths of the 54 originals.
const bays = [
  // Twin exhausts and the truncated lower deck.
  ['y',-2,0,0], ['Y',-2,1,-2], ['Y',-3,1,0], ['y',1,2,-1],
  ['Z',0,3,-3], ['x',-4,5,2], ['X',-3,6,-3], ['z',-1,8,-4],
  ['y',1,6,2], ['Y',-4,5,-1], ['x',-3,9,0],
  // Offset keel, exposed passage and port-side spars.
  ['z',-3,10,-3], ['Z',3,10,-4], ['x',-6,11,-3],
  ['Y',-2,11,1], ['y',0,10,0], ['Y',2,11,-2],
  ['X',-2,13,3], ['Z',-4,12,-3], ['y',-6,12,-2],
  ['x',-7,15,-1], ['Z',-3,16,-3], ['z',0,17,-4],
  ['x',-3,18,0], ['x',-3,18,-3],
  // Cantilevered hangar. The open side faces the viewer.
  ['Y',-3,19,0], ['y',-2,19,-3], ['Z',-4,19,-5],
  ['y',0,19,1], ['Y',2,19,-2], ['X',-6,20,2],
  ['x',1,20,2], ['Z',4,18,-4], ['z',5,21,-3],
  ['x',0,22,-4], ['X',-2,23,0], ['y',5,22,2],
  ['z',-2,26,-3], ['x',0,26,-1], ['X',1,26,1],
  // The bridge is inset on one side, with a long forward boom.
  ['Z',-3,26,-2], ['X',-7,28,0], ['y',-5,23,-1],
  ['x',-4,27,-4], ['Y',0,27,-2], ['y',-2,27,2],
  ['Y',2,28,-3], ['Z',1,29,-4], ['x',0,31,1],
  ['z',-4,30,-3], ['X',-4,33,0], ['z',-1,35,-4],
  ['y',-1,36,0], ['Y',-3,33,1]
];

const sizes = {
  x:[7,1,2], X:[7,2,1], z:[2,1,7], Z:[1,2,7], y:[2,7,1], Y:[1,7,2]
};
const quarter = Math.PI / 2;
const rotations = {
  x:[0,0,0], X:[quarter,0,0], z:[0,-quarter,0], Z:[quarter,-quarter,0],
  y:[0,quarter,quarter], Y:[0,0,quarter]
};
const pitch = .495;
export const docks = bays.map(([axis,x,y,z],index)=>{
  const [w,h,d]=sizes[axis];
  const position = new THREE.Vector3(x+w/2, y+h/2-21.5, z+d/2).multiplyScalar(pitch);
  const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotations[axis],'YZX'));
  return {index,axis,x,y,z,w,h,d,position,rotation};
}).sort((a,b)=>a.position.y-b.position.y || a.x-b.x || a.z-b.z);

// Keep the order of *occupied* courses, even after exchanges and row
// clearances. A loose block retains its reservation or rejoins at the top.
export function carrierPlan(snapshot) {
  if (snapshot.blocks.length!==docks.length) throw Error('Incomplete tower');
  const ordered=snapshot.blocks.slice().sort((a,b)=>
    (a.slot ?? Infinity)-(b.slot ?? Infinity) || a.id-b.id);
  return ordered.map((block,i)=>{
    const bay=docks[i];
    const position=bay.position.clone();
    // Distinguish tied centres without consuming the mechanical clearance.
    position.y+=(i-26.5)*.00015;
    return {id:block.id, slot:block.slot, position, rotation:bay.rotation, index:i};
  });
}

// Project the actual bays for a snug fit at any viewing angle, including
// rotation into landscape. Camera zoom is independent of the game controls.
const corners=docks.flatMap(({x,y,z,w,h,d})=>Array.from({length:8},(_,i)=>
  new THREE.Vector3(x+(i&1?w:0), y-21.5+(i&2?h:0), z+(i&4?d:0)).multiplyScalar(pitch)));
export function framing({right,up}, aspect) {
  let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
  for(const corner of corners) {
    const x=corner.dot(right), y=corner.dot(up);
    l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y);
  }
  return {x:(r+l)/2,y:(t+b)/2,height:Math.max((t-b)/.81,(r-l)/(.87*aspect))};
}
