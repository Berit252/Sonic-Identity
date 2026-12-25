import * as THREE from 'three';
import { BANDS } from './live-weave.js';

// A closed, crossing sweep. Its two passes run in opposite directions and
// sample different delays. They need not meet at the horizontal centre.
const sweep = [
  [-0.996, 0.02],
  [-0.936, 0.59],
  [-0.817, 0.91],
  [-0.727, 0.78],
  [-0.633, 0.37],
  [-0.531, 0.29],
  [-0.393, 0.76],
  [-0.309, 0.96],
  [-0.211, 0.85],
  [-0.135, -0.04],
  [-0.081, -0.31],
  [0.014, -0.16],
  [0.137, 0.72],
  [0.229, 0.96],
  [0.319, 0.7],
  [0.372, -0.17],
  [0.439, -0.53],
  [0.568, -0.35],
  [0.679, 0.03],
  [0.734, 0.56],
  [0.817, 0.53],
  [0.897, 0.18],
  [0.984, -0.05],
  [0.965, -0.35],
  [0.927, -0.86],
  [0.856, -0.91],
  [0.768, -0.64],
  [0.68, -0.12],
  [0.581, -0.015],
  [0.427, -0.68],
  [0.339, -0.94],
  [0.256, -0.74],
  [0.159, -0.31],
  [0.065, -0.44],
  [-0.004, -0.82],
  [-0.09, -0.95],
  [-0.161, -0.76],
  [-0.219, 0.16],
  [-0.296, 0.32],
  [-0.407, -0.08],
  [-0.466, -0.89],
  [-0.555, -0.84],
  [-0.603, -0.06],
  [-0.686, 0.45],
  [-0.764, 0.38],
  [-0.886, -0.65],
  [-0.946, -0.56]
];

export function scopeSize(w, h, portrait) {
  const width = portrait ? w * 0.926 : Math.min(w * 0.59, h * 1.23);
  return { width, height: Math.min(h * 0.31, width * (portrait ? 0.32 : 0.253)) };
}

const N = sweep.length;
const STEPS = 12;
const COUNT = N * STEPS;
const spline = (a, b, c, d, t) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

// Each knot listens to a different portion of its own stereo channel.
// Short averages and a delayed difference keep the path fluid while a
// sudden hit can still pull a loop sharply out of its resting shape.
export class ScopeMotion {
  constructor() {
    this.rest = new Float32Array(sweep.flat());
    this.current = this.rest.slice();
    this.target = this.rest.slice();
    this.points = new Float32Array(COUNT * 2);
    this.light = this.goal = 0;
    this.dirty = true;
  }

  sample(channels, features, reduced) {
    this.goal = 0;
    for (let n = 0; n < N; n++) {
      const i = 2 * n;
      const x = this.rest[i],
        y = this.rest[i + 1];
      const ch = channels[x < 0 ? 0 : 1];
      const { wave, rms, change, offset } = ch;
      const drive = rms / (rms + 0.047);
      const hit = Math.min(1, drive + 0.52 * change);
      this.goal = Math.max(this.goal, hit);
      if (!rms || reduced) {
        this.target[i] = x;
        this.target[i + 1] = y;
        continue;
      }
      const at = Math.floor((n * (wave.length - 100)) / N);
      let a = 0,
        b = 0;
      for (let k = 0; k < 28; k++) {
        a += wave[at + k];
        b += wave[at + k + 67];
      }
      const norm = 28 * (rms + 0.024);
      const dx = Math.tanh((a - b) / norm);
      const dy = Math.tanh((a + 0.31 * b) / norm);
      const band = offset + 4 * Math.floor((n * BANDS) / N);
      const timbre = features[band + 2] / 255 - 0.5;
      const accent = features[band + 3] / 255;
      const detail = features[offset + 4 * BANDS + 3] / 255;
      const twitch = drive * Math.tanh(wave[at + 42] / (rms + 0.026));
      this.target[i] = x + (0.059 * dx * hit + 0.019 * twitch + 0.031 * timbre * drive) * (1 - x * x);
      this.target[i + 1] =
        y * (1 + 0.13 * change) +
        0.37 * dy * hit +
        (0.095 + 0.13 * detail + 0.14 * accent) * twitch +
        timbre * 0.17 * drive;
    }
    this.dirty = true;
  }

  advance(dt, reduced) {
    if (!this.dirty) return false;
    const move = reduced ? 1 : 1 - Math.exp(-dt * 24);
    this.light += (this.goal - this.light) * move;
    const p = this.current;
    let residual = Math.abs(this.light - this.goal);
    for (let i = 0; i < p.length; i++) {
      const error = this.target[i] - p[i];
      p[i] = Math.abs(error) < 0.0002 ? this.target[i] : p[i] + error * move;
      residual = Math.max(residual, Math.abs(error));
    }
    this.dirty = residual > 0.0001;
    for (let n = 0; n < N; n++) {
      const a = ((n + N - 1) % N) * 2,
        b = n * 2;
      const c = ((n + 1) % N) * 2,
        d = ((n + 2) % N) * 2;
      for (let k = 0; k < STEPS; k++) {
        const i = 2 * (n * STEPS + k);
        this.points[i] = spline(p[a], p[b], p[c], p[d], k / STEPS);
        this.points[i + 1] = spline(p[a + 1], p[b + 1], p[c + 1], p[d + 1], k / STEPS);
      }
    }
    return true;
  }
}

// An antialiased ribbon and its phosphor halo share one draw call. Use the
// existing depth target to keep the sweep behind every block and preset.
export class Scope extends ScopeMotion {
  constructor(lens) {
    super();
    const geometry = new THREE.BufferGeometry();
    this.edge = new THREE.BufferAttribute(new Float32Array(COUNT * 6), 3);
    this.axis = new THREE.BufferAttribute(new Float32Array(COUNT * 4), 2);
    geometry.setAttribute('position', this.edge.setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('dir', this.axis.setUsage(THREE.DynamicDrawUsage));
    const indices = new Uint16Array(COUNT * 6);
    for (let i = 0; i < COUNT; i++) {
      const a = 2 * i,
        b = 2 * ((i + 1) % COUNT);
      indices.set([a, a + 1, b, b, a + 1, b + 1], i * 6);
    }
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      uniforms: {
        uDepth: lens.uDepth,
        uResolution: lens.uResolution,
        uOpen: lens.uOpen,
        uTilt: lens.uTilt,
        uSize: { value: new THREE.Vector2() },
        uGain: { value: 0 }
      },
      vertexShader: /* glsl */ `
        attribute vec2 dir;
        uniform vec2 uSize, uResolution, uTilt;
        varying float vEdge;
        void main() {
          vec2 v = dir * uSize;
          vec2 perp = vec2(-v.y, v.x) / max(.000001, length(v));
          vec2 pt = position.xy * uSize;
          pt *= 1. + .038 * dot(position.xy, uTilt * vec2(1., .55));
          pt += uSize * uTilt * vec2(.027, .061);
          float radius = clamp(uSize.x * .025, 5., 13.);
          pt += perp * position.z * radius;
          vEdge = position.z;
          gl_Position = vec4(pt * 2. / uResolution, 0., 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uDepth;
        uniform vec2 uResolution;
        uniform float uGain, uOpen;
        varying float vEdge;
        void main() {
          if (texture2D(uDepth, gl_FragCoord.xy / uResolution).r < .79) discard;
          float d = abs(vEdge);
          float core = exp(-98. * d * d);
          float glow = exp(-5.8 * d * d);
          float alpha = (.74 * core + .26 * glow) * (.41 + .56 * uGain) * uOpen;
          vec3 red = mix(vec3(.36, .024, .02), vec3(.575, .093, .066), core);
          gl_FragColor = vec4(red, alpha);
        }
      `
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -2;
    this.update(0, false);
  }

  resize(w, h, portrait, dpr) {
    const size = scopeSize(w, h, portrait);
    this.mesh.material.uniforms.uSize.value.set(0.5 * size.width * dpr, 0.5 * size.height * dpr);
  }

  update(dt, reduced) {
    if (!this.advance(dt, reduced)) return;
    const p = this.points;
    for (let i = 0; i < COUNT; i++) {
      const a = (i * 2 + p.length - 2) % p.length,
        b = (i * 2 + 2) % p.length;
      const dx = p[b] - p[a],
        dy = p[b + 1] - p[a + 1];
      const j = i * 2;
      this.edge.setXYZ(j, p[j], p[j + 1], -1);
      this.edge.setXYZ(j + 1, p[j], p[j + 1], 1);
      this.axis.setXY(j, dx, dy);
      this.axis.setXY(j + 1, dx, dy);
    }
    this.edge.needsUpdate = this.axis.needsUpdate = true;
    this.mesh.material.uniforms.uGain.value = this.light;
  }
}
