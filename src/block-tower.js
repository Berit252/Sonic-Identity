import * as THREE from 'three';
import {
  CUBE_ATLAS,
  HORIZONTAL_ATLAS,
  VERTICAL_ATLAS,
  createBlockAtlas,
  mulberry32
} from './block-textures.js';
import { PREVIOUS } from './layers.js';
import { tileDesign } from './tile-patterns.js';
import { RECORDINGS } from './recordings.js';
import { ROW_STEP, LANE_WIDTH } from './stack-rules.js';

export const LAYERS = 18;
export const BLOCK_HEIGHT = 0.47;
export const BLOCK_WIDTH = 0.986;
const BASE = -2.8;
const TOWER_SEED = 0x4a656e67;
const FACE_SIDES = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
const UP = new THREE.Vector3(0, 1, 0);

export function tileState() {
  return {
    uPlay: { value: 0 },
    uEnchant: { value: 0 },
    uMatch: { value: new THREE.Color(0) },
    uAssembly: { value: 0 },
    uHit: { value: 0 },
    uLevel: { value: 0 },
    uLayered: { value: 0 },
    uSplit: { value: 0 },
    uPriorTint: { value: 0 },
    uPrevious: { value: new THREE.Color() },
    uNewest: { value: new THREE.Color() }
  };
}

// Every face carries its own 0..1 axis, independent of the texture atlas.
function makeMaterial(atlas, state) {
  const texture = new THREE.CanvasTexture(atlas.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.76,
    metalness: 0.025,
    emissive: 0x101010
  });
  return applyTileGlaze(material, state);
}

// The player's box keeps its own pigment even when its recording is silent.
// Both kinds of tile share the same audio response and 20/80 inlay.
export function applyTileGlaze(material, state, keepColor = false) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, state);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 faceUV; varying vec2 vFaceUV;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceUV = faceUV;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uPlay, uHit, uLevel, uLayered, uPriorTint, uSplit, uAssembly;
        uniform float uEnchant;
        uniform vec3 uPrevious, uNewest, uMatch;
        varying vec2 vFaceUV;
      `
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 pigment = diffuseColor.rgb;
        float gray = dot(pigment, vec3(.2126,.7152,.0722));
        vec3 clay = max(vec3(.003), mix(vec3(gray), pigment, 1.09));
        float boundary = ${PREVIOUS};
        vec2 px = max(fwidth(vFaceUV),vec2(.0001));
        float part = mix(1.,smoothstep(boundary-.57*px.x, boundary+.57*px.x, vFaceUV.x),uSplit);
        vec3 dye = mix(uPrevious, uNewest, part);

        // Translucent glaze, mixed in perceptual space. Keep the original
        // clay, black linework and shading, even after many replacements.
        float porcelain = smoothstep(.18,.74,gray);
        float glaze = (.14+.23*porcelain) * smoothstep(.002,.064,gray);
        float enchanted = step(.0001,uEnchant);
        glaze *= mix(uPriorTint,1.,part) * uLayered * (1.-enchanted);
        vec3 tint = sqrt(dye)*(.17+.83*sqrt(gray));
        vec3 glazed = mix(sqrt(clay), tint, glaze);
        clay = glazed*glazed;
        diffuseColor.rgb = ${keepColor ? 'clay' : 'mix(vec3(gray), clay, max(enchanted,max(uPlay,.19+.22*uLayered)))'};

        // A narrow enamel inlay makes the edit legible even when the
        // original and incoming sounds have very similar colors.
        float rail = 1.-smoothstep(.36,1.02,abs(vFaceUV.y-.087)/px.y);
        float seam = 1.-smoothstep(.25, .84,abs(vFaceUV.x-boundary)/px.x);
        float mark = uLayered*max(rail,.69*seam*uSplit);
        vec2 joint = abs(vFaceUV-vec2(boundary, .135))/px;
        float diamond = joint.x + joint.y;
      `
      )
      .replace(
        '#include <opaque_fragment>',
        `
        // A faint printed lattice stays fixed to the tile, not the camera.
        vec2 cell = vMapUv*170.;
        float visible = 1.-smoothstep(.35,1.15,max(fwidth(cell.x),fwidth(cell.y)));
        float dots = smoothstep(.35,.51,length(fract(cell)-.5));
        outgoingLight *= (1.-.14*visible*dots)*(1.1+.28*uHit+.20*uLevel);
        outgoingLight = mix(outgoingLight, .61*outgoingLight + (.29+.23*uLevel)*clay, uPlay);
        outgoingLight += .014*uHit + .009;
        vec3 enamel = dye*(.67 + .25*uPlay + .24*uLevel) + vec3(.025);
        outgoingLight = mix(outgoingLight,enamel,mark);
        vec3 inset = mix(uNewest + vec3(.09), vec3(.009), smoothstep(1.1,1.9,diamond));
        outgoingLight = mix(outgoingLight,inset,uLayered*uSplit*(1.-smoothstep(2.25,3.17,diamond)));
        // A grazing light from the upper left separates adjacent faces
        // while the carrier turns. Leave the normal tower lighting intact.
        float incidence = dot(normal,normalize(vec3(-.59,.79,.55)));
        float depth = smoothstep(38.,46.,vViewPosition.z);
        vec3 relief = vec3(.31,.35,.43) + max(incidence,0.)*vec3(1.29,1.21,1.09);
        outgoingLight *= mix(vec3(1.),relief*(1.21-.37*depth),uAssembly);
        // Light up the edges of every matching block while its cube is held.
        vec2 tileEdge = min(vFaceUV,1.-vFaceUV) / px;
        outgoingLight += uMatch * (1.-smoothstep(.7,2.7,min(tileEdge.x,tileEdge.y)));
        // A single glint crosses the newly fired pattern, then leaves it in color.
        float glint = abs(vFaceUV.x + .16*vFaceUV.y - mix(-.25,1.41,uEnchant));
        outgoingLight += (.45 + .55*uNewest) * (1.-smoothstep(.0,.19,glint));
        #include <opaque_fragment>
      `
      );
  };
  material.customProgramCacheKey = () => (keepColor ? 'echo-glaze-v1' : 'cement-glaze-v4');
  return material;
}

function buildUvRect(face, side, length, height, width) {
  let u = 0.5;
  let v = 0.5;
  if (side === 'px') {
    u = (face.z + width * 0.5) / width;
    v = (face.y + height * 0.5) / height;
  } else if (side === 'nx') {
    u = (width * 0.5 - face.z) / width;
    v = (face.y + height * 0.5) / height;
  } else if (side === 'py') {
    u = (face.x + length * 0.5) / length;
    v = (face.z + width * 0.5) / width;
  } else if (side === 'ny') {
    u = (face.x + length * 0.5) / length;
    v = (width * 0.5 - face.z) / width;
  } else if (side === 'pz') {
    u = (face.x + length * 0.5) / length;
    v = (face.y + height * 0.5) / height;
  } else if (side === 'nz') {
    u = (length * 0.5 - face.x) / length;
    v = (face.y + height * 0.5) / height;
  }
  return [Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v))];
}

function remapBoxUvs(geometry, length, height, width, layout) {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const index = geometry.getIndex();
  if (!position || !uv || !index) return;
  const faceCoords = new THREE.BufferAttribute(new Float32Array(position.count * 2), 2);
  geometry.setAttribute('faceUV', faceCoords);
  const groups = geometry.groups;
  for (let g = 0; g < Math.min(groups.length, FACE_SIDES.length); g++) {
    const group = groups[g];
    const side = FACE_SIDES[g];
    const region = layout.regions[side];
    if (!region) continue;
    const seen = new Set();
    for (let i = group.start; i < group.start + group.count; i++) {
      const vi = index.getX(i);
      if (seen.has(vi)) continue;
      seen.add(vi);
      const face = {
        x: position.getX(vi),
        y: position.getY(vi),
        z: position.getZ(vi)
      };
      const [faceU, faceV] = buildUvRect(face, side, length, height, width);
      const texU = (region.x + 1 + faceU * (region.w - 2)) / layout.width;
      const texV = 1 - (region.y + 1 + (1 - faceV) * (region.h - 2)) / layout.height;
      faceCoords.setXY(vi, faceU, faceV);
      uv.setXY(vi, texU, texV);
    }
  }
  uv.needsUpdate = true;
}

// Retain the original ceramic families. Give each field recording a small,
// stable hue and lightness variation, including the pieces on the roof.
export function fieldDesign(id) {
  const design = tileDesign(id);
  const hue = (id * .61803398875 % 1 - .5) * .105;
  const light = (id * .41421356237 % 1 - .5) * .15;
  for (const i of [2,3,4]) {
    const pigment = new THREE.Color(design.palette[i]).offsetHSL(hue,0,light,THREE.SRGBColorSpace);
    design.palette[i] = '#' + pigment.getHexString();
  }
  return design;
}

function tileMesh(id, seed, state, length, height, width, layout = HORIZONTAL_ATLAS, design = fieldDesign(id)) {
  const atlas = createBlockAtlas({ id, seed, layout, design });
  const geometry = new THREE.BoxGeometry(length, height, width);
  remapBoxUvs(geometry, length, height, width, layout);
  const material = makeMaterial(atlas, state);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.design = atlas.design;
  mesh.userData.layout = layout.id;
  mesh.userData.id = id;
  return mesh;
}

export function cubeDesign({ file, tile, color }) {
  const dark = '#' + new THREE.Color(color).multiplyScalar(0.2).getHexString();
  const palette = [color, '#171622', '#fff2cf', dark, '#eddaa4'];
  return { ...tileDesign(tile), palette, cube: file, seed: TOWER_SEED + tile };
}

export function listeningTile(preset) {
  const state = tileState();
  state.uPlay.value = 1;
  const design = cubeDesign(preset);
  const mesh = tileMesh(preset.tile, design.seed, state, 1, 0.67, 1, CUBE_ATLAS, design);
  mesh.castShadow = mesh.receiveShadow = false;
  return { mesh, state };
}

function crown(id, seed, state, slot) {
  const hut = slot === 1;
  const height = [0.81, 0.31, 0.65][slot],
    width = hut ? 0.68 : 0.52;
  const body = tileMesh(id, seed + 1, state, width, height, 0.53, hut ? CUBE_ATLAS : VERTICAL_ATLAS);
  const roof = tileMesh(id, seed + 2, state, width + 0.105, 0.057, 0.63, CUBE_ATLAS);
  body.position.set([-0.83, 0.03, 0.82][slot], 0.235 + height / 2, 0);
  roof.position.y = height / 2 + 0.028;
  body.add(roof);
  return body;
}

export function buildBlockTower(data) {
  const group = new THREE.Group();
  const blocks = [];
  const slots = [];
  const rng = mulberry32(TOWER_SEED);
  const segments = data.segments;
  for (let layer = 0; layer < LAYERS; layer++) {
    const seg = segments[Math.floor((layer * segments.length) / LAYERS)];
    const origin = new THREE.Vector3(
      0.052 * Math.sin(layer * 0.6) + 0.08 * (seg.spread - 0.4),
      BASE + layer * ROW_STEP + 0.236,
      0.044 * Math.cos(layer * 0.47) + 0.07 * (seg.flatness - 0.15)
    );
    const angle = (layer % 2) * Math.PI * 0.5 + (rng() - 0.5) * 0.033 + 0.045 * (seg.spread - 0.4);
    const rotation = new THREE.Quaternion().setFromAxisAngle(UP, angle);
    const axis = new THREE.Vector3(layer % 2 ? -1 : 1, 0, 0).applyQuaternion(rotation);
    for (let slot = 0; slot < 3; slot++) {
      const id = blocks.length;
      const seed = (TOWER_SEED ^ Math.imul(id + 1, 0x45d9f3b)) >>> 0;
      const state = tileState();
      const length = 3.19 + rng() * 0.1 + seg.rms * 0.08;
      const mesh = tileMesh(id, seed, state, length, BLOCK_HEIGHT, BLOCK_WIDTH);
      const position = new THREE.Vector3((rng() - 0.5) * 0.055, 0, (slot - 1) * LANE_WIDTH)
        .applyQuaternion(rotation)
        .add(origin);
      // A few protruding ends invite a pull even before the first gesture.
      if ([8, 16, 27, 35].includes(id)) position.addScaledVector(axis, 0.24 + 0.23 * rng());
      const home = { id, layer, slot, position, rotation, axis };
      slots.push(home);
      mesh.position.copy(position);
      mesh.quaternion.copy(rotation);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.21, depthWrite: false })
      );
      edges.renderOrder = 4;
      mesh.add(edges);
      const roof = layer === LAYERS - 1 ? crown(id, seed, state, slot) : null;
      if (roof) mesh.add(roof);
      group.add(mesh);
      blocks.push({
        id,
        home,
        slot: home,
        mesh,
        roof,
        edges,
        state,
        length,
        recording: RECORDINGS[id],
        loose: null,
        active: false,
        seated: false,
        level: 0
      });
    }
  }
  return { group, blocks, slots };
}
