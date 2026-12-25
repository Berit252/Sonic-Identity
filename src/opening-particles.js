import * as THREE from 'three';

// Each point has its own direction, phase and depth. The boundary is a
// rectangle so a constant density of particles reaches even very wide corners.
export function createOpeningParticles({ uResolution, uShowcase, uPointer }, pixelRatio, tilt) {
  const count = 16000;
  const paths = new Float32Array(count * 3);
  const traits = new Float32Array(count * 3);
  let seed = 83943;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < paths.length; i += 3) {
    const x = 2 * random() - 1;
    const y = 2 * random() - 1;
    const edge = Math.max(Math.abs(x), Math.abs(y));
    paths[i] = x / edge;
    paths[i + 1] = y / edge;
    paths[i + 2] = random();
    traits[i] = random();
    traits[i + 1] = random();
    traits[i + 2] = random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(paths, 3));
  geometry.setAttribute('aTraits', new THREE.BufferAttribute(traits, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    uniforms: {
      uResolution,
      uShowcase,
      uPointer,
      uPixelRatio: pixelRatio,
      uTilt: { value: tilt },
      uDrift: { value: 0 }
    },
    vertexShader: /* glsl */ `
      attribute vec3 aTraits;
      uniform vec2 uResolution, uTilt;
      uniform vec3 uPointer;
      uniform float uDrift, uShowcase, uPixelRatio;
      varying float vRadius, vLight;
      void main() {
        float nearFactor = pow(aTraits.x, 3.);
        float phase = position.z * 6.2831853;
        float speed = (.009 + .065 * nearFactor) * (.6 + .8 * aTraits.z);
        float motionTime = uDrift * .5;
        float life = fract(position.z + motionTime * speed);
        float fade = smoothstep(.0, .075, life) * (1. - smoothstep(.9, 1., life));
        vec2 p = position.xy * (.04 + 1.16 * pow(life, .62));
        float sway = motionTime * (.11 + .23 * nearFactor);
        vec2 offset = vec2(sin(sway + phase), cos(.78 * sway + 17. * aTraits.y));
        offset *= 3. + 13. * nearFactor;
        offset -= uTilt * (3. + 26. * nearFactor);
        p += 2. * offset * uPixelRatio / uResolution;

        // Let a moving cursor gently open space between the nearer grains.
        vec2 delta = (p * .5 + .5 - uPointer.xy) * uResolution / uPixelRatio;
        float wake = uPointer.z * (1. - smoothstep(0., 110., length(delta)));
        p += delta * wake * (.18 + .7 * nearFactor) * uPixelRatio / uResolution;
        gl_Position = vec4(p * (.78 + .22 * uShowcase), .99, 1.);

        float size = .35 + .36 * aTraits.z + 2.65 * pow(nearFactor, 4.) * (.4 + .6 * aTraits.y);
        vRadius = max(.35, size * uPixelRatio) * (.86 + .23 * life);
        gl_PointSize = 2. * (vRadius + .65);
        float glint = .80 + .20 * sin(uDrift * (.65 + aTraits.z) + phase + aTraits.x * 23.);
        vLight = (.017 + .27 * pow(aTraits.y, 3.2)) * (.62 + .95 * nearFactor)
               * fade * glint * uShowcase;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vRadius, vLight;
      void main() {
        float d = length(gl_PointCoord - .5) * (2. * vRadius + 1.3);
        float cover = 1. - smoothstep(vRadius - .55, vRadius + .55, d);
        gl_FragColor = vec4(vec3(vLight), cover);
      }
    `
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = -90;
  return points;
}
