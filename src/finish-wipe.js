import * as THREE from 'three';
import { pearlGlaze } from './preview-glow.js';

const DURATION = 0.84;

// Drive all faces with one plane in the original GLB coordinates. Atlas UVs
// repeat and flip between faces, so a UV-based wipe would split at the edges.
const paint = /* glsl */ `
  vec4 tileColor = texture2D(map, vMapUv);
  vec4 tileNormal = texture2D(normalMap, vNormalMapUv);
  vec4 tileORM = texture2D(roughnessMap, vRoughnessMapUv);
  if (uCoat > 0.) {
    vec3 p = vBox;
    float front = mix(1.23, -.23, uCoat);
    // A softly uneven brush edge continues over the lid and the ends.
    float band = p.z + .58 * p.y;
    float bristles = .018 * sin(13. * band + 3. * p.x)
                   + .009 * sin(32. * band - 7. * p.x)
                   + .005 * sin(97. * band + 5. * p.x);
    float across = p.x + .5 - .095 * p.z + .048 * p.y + bristles;
    float coat = smoothstep(-.12, .12, across - front);
    tileColor = mix(tileColor, texture2D(uColorTo, vMapUv), coat);
    tileNormal = mix(tileNormal, texture2D(uNormalTo, vNormalMapUv), coat);
    tileORM = mix(tileORM, texture2D(uORMTo, vRoughnessMapUv), coat);
  }
  diffuseColor *= tileColor;
`;

// Keep the glaze and Three's lighting pipeline, including tangent-space
// normal decoding. The three channels share a single coverage mask.
function bindBrush(material, uniforms) {
  const glaze = material.onBeforeCompile;
  material.onBeforeCompile = (shader) => {
    glaze(shader);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uBoxSize;
        varying vec3 vBox, vStudio;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBox = position / uBoxSize;
        vStudio = mat3(modelViewMatrix) * position / (length(modelViewMatrix[0].xyz) * uBoxSize.x);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vBox, vStudio;
        uniform vec3 uBoxSize;
        uniform float uCoat, uPearl;
        uniform sampler2D uColorTo, uNormalTo, uORMTo;`
      )
      .replace('#include <map_fragment>', paint)
      .replace('#include <opaque_fragment>', pearlGlaze + '\n#include <opaque_fragment>')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= tileColor.rgb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * tileORM.g;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * tileORM.b;')
      .replace(
        '#include <normal_fragment_maps>',
        THREE.ShaderChunk.normal_fragment_maps.replaceAll(
          'texture2D( normalMap, vNormalMapUv )',
          'tileNormal'
        )
      )
      .replace(
        '#include <aomap_fragment>',
        THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv )', 'tileORM')
      );
  };
  material.customProgramCacheKey = () => 'echo-brush-pearl-v2';
}

export function releaseMaps({ map, normalMap, roughnessMap }) {
  map.userData.original?.image?.close?.();
  for (const texture of [map, normalMap, roughnessMap]) {
    texture.dispose();
    texture.image?.close?.();
  }
}

export class FinishWipe {
  constructor(box, pearl = { value: 1 }) {
    this.box = box;
    const m = box.surface;
    this.uniforms = {
      uBoxSize: { value: box.size },
      uPearl: pearl,
      uCoat: { value: 0 },
      uColorTo: { value: m.map },
      uNormalTo: { value: m.normalMap },
      uORMTo: { value: m.roughnessMap }
    };
    bindBrush(m, this.uniforms);
  }

  start(target) {
    const u = this.uniforms;
    u.uColorTo.value = target.map;
    u.uNormalTo.value = target.normalMap;
    u.uORMTo.value = target.roughnessMap;
    this.target = target;
    this.age = 0;
  }

  advance(dt, fast = false) {
    if (!this.target) return false;
    this.age += dt * (fast ? 2.4 : 1);
    const t = Math.min(1, this.age / DURATION);
    // Mild easing avoids a pause while the brush is beyond either end.
    this.uniforms.uCoat.value = 0.62 * t + 0.38 * THREE.MathUtils.smoothstep(t, 0, 1);
    if (t < 1) return false;
    this.commit();
    return true;
  }

  commit() {
    const { map, normalMap, roughnessMap, tile, index, design, finish } = this.target;
    const { box } = this;
    const m = box.surface;
    releaseMaps(m);
    m.map = m.emissiveMap = map;
    m.normalMap = normalMap;
    m.aoMap = m.metalnessMap = m.roughnessMap = roughnessMap;
    box.tile = tile;
    box.index = index;
    Object.assign(box.root.userData, { design, finish });
    this.uniforms.uCoat.value = 0;
    this.target = null;
  }
}
