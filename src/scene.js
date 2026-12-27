// Fullscreen isometric Jenga-tower stage.
// Three.js world, depth-aware stereo background, bloom and slow camera drift.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { buildBlockTower, LAYERS } from './block-tower.js';
import { ROW_STEP } from './stack-rules.js';
import { createOpeningParticles } from './opening-particles.js';
import { NEON, clamp } from './neon.js';
import { SoundField, fieldShader } from './monitor.js';
import { phoneLayout } from './mobile-layout.js';

const VIEW = {
  az: Math.PI / 4,
  el: THREE.MathUtils.degToRad(25),
  target: new THREE.Vector3(0, 2.02, 0),
  height: 11.9,
  distance: 42
};

const MonochromeLensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTilt: { value: new THREE.Vector2() },
    uOpen: { value: 1 },
    uLines: { value: null },
    uSpectra: { value: null },
    uImprint: { value: null },
    uLeft: { value: new THREE.Vector4() },
    uRight: { value: new THREE.Vector4() },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uPush: { value: 0 },
    uBlur: { value: 1.92 },
    uDepth: { value: null },
    uClip: { value: new THREE.Vector2() },
    uStipple: { value: 0.081 },
    uGrain: { value: 0.026 },
    uFocus: { value: new THREE.Vector2(0.5, 0.5) },
    uPointer: { value: new THREE.Vector3(.5,.5,0) },
    uExtraDepth: { value: 0 },
    uShowcase: { value: 0 },
    uPearl: { value: 0 },
    uCarrier: { value: 0 },
    uChromaLow: { value: 0.01 },
    uChromaHigh: { value: 0.065 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform sampler2D uDepth;
    uniform vec2 uClip;
    uniform vec2 uResolution;
    uniform float uTime, uPush, uBlur, uStipple, uGrain, uChromaLow, uChromaHigh;
    uniform vec2 uFocus;
    uniform vec3 uPointer;
    uniform float uExtraDepth, uShowcase, uPearl, uCarrier;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash12(i);
      float b = hash12(i + vec2(1.0, 0.0));
      float c = hash12(i + vec2(0.0, 1.0));
      float d = hash12(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float starField(vec2 px, float cell, float seed, float density, float radMin, float radMax) {
      vec2 g = px / cell;
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float h1 = hash12(id + seed);
      float h2 = hash12(id + seed + 3.7);
      float h3 = hash12(id + seed + 7.1);
      float sel = step(h1, density);
      vec2 jit = (vec2(h2, h3) - 0.5) * 0.2;
      float rad = mix(radMin, radMax, pow(fract(h2 * 7.31 + h3 * 13.7), 1.7));
      float core = 1.0 - smoothstep(rad * 0.3, rad, length(f - jit));
      return sel * core * mix(0.35, 1.0, h3);
    }

    float starBurst(vec2 px) {
      vec2 g = px / 72.0;
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float h1 = hash12(id + 17.3);
      float h2 = hash12(id + 41.9);
      float sel = step(h1, 0.055);
      vec2 jit = (vec2(h2, hash12(id + 67.1)) - 0.5) * 0.25;
      vec2 p = f - jit;
      float core = 1.0 - smoothstep(0.0, 0.016, length(p));
      float px1 = 1.0 - smoothstep(0.0, 0.0045, abs(p.x));
      float py1 = 1.0 - smoothstep(0.0, 0.0045, abs(p.y));
      float spikes = px1 * (1.0 - smoothstep(0.02, 0.07, abs(p.y)))
                   + py1 * (1.0 - smoothstep(0.02, 0.07, abs(p.x)));
      return sel * max(core, spikes * 0.75);
    }

    vec3 sampleScene(vec2 uv) {
      // The scene target only has level zero. Its depth varies across the blur loop.
      return textureLod(tDiffuse, clamp(uv, vec2(0.0015), vec2(0.9985)), 0.).rgb;
    }

    ${fieldShader}

    void main() {
      vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
      vec2 p = (vUv - uFocus) * aspect;
      float dist = length(p);
      // Orthographic depth is linear. Keep the tower, lifted blocks and the
      // approached preset sharp, softening only very near or distant layers.
      float eyeZ = mix(uClip.x, uClip.y, texture2D(uDepth,vUv).r);
      // Use the entire negative space behind the tower. Nothing is drawn
      // into the material, the floating sounds or a block in transit.
      if (uOpen > 0. && eyeZ > 95.) {
        vec3 back = sampleScene(vUv);
        vec3 field = mix(back, soundField(back), uOpen);
        if (uCarrier > 0.) {
          vec2 px = gl_FragCoord.xy;
          float pulse = .88 + .12*cos(uTime*1.8 + 6.*vnoise(floor(px/18.)));
          float stars = starField(px, 22., 32., .33, .024, .093) + .7*starBurst(px);
          vec3 halo = vec3(.035,.05,.073)*exp(-6.*dot(p,p));
          field = mix(field, field*.68 + halo + vec3(stars*pulse*.84),uCarrier);
        }
        gl_FragColor = vec4(field, 1.);
        return;
      }
      float coc = smoothstep(4.7,10.9,abs(eyeZ - 40.8)-uExtraDepth);
      float sky = uShowcase * smoothstep(55.0, 95.0, eyeZ);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      // Recover midtone definition in the tile after bloom. Leave the
      // light beyond its silhouette and the anti-aliased sky points alone.
      if (uPearl > 0. && eyeZ < 55.) {
        vec3 glaze = col * (.41 + .59 * col);
        float value = dot(glaze, vec3(.2126, .7152, .0722));
        col = mix(col, mix(vec3(value), glaze, 1.13), uPearl);
      }
      if (sky >= 1. || uPearl >= 1.) {
        float dust = hash12(floor(gl_FragCoord.xy)) - .5;
        float silver = dot(col, vec3(.2126, .7152, .0722));
        gl_FragColor = vec4(mix(col, vec3(silver), sky) + dust * .075, 1.);
        return;
      }
      float radius = coc * uBlur * (1. - sky) * clamp(uResolution.y/800., .77, 2.) * (1. - .2*uPush);
      if (radius > .06) {
        vec2 delta = radius/uResolution;
        vec3 blur = vec3(0.);
        for (int j=0; j<8; j++) {
          float angle = float(j)*2.39996323;
          float r = sqrt((float(j)+.5)/8.);
          blur += sampleScene(vUv + delta*r*vec2(cos(angle),sin(angle)));
        }
        col = mix(col,blur/8.,.88);
      }
      float chroma = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      l = clamp(l, 0.0, 1.0);
      l = smoothstep(0.015, 1.0, l);
      l = pow(l, 1.04);
      l *= 1.02;
      l = clamp(l, 0.0, 1.0);

      vec2 px = gl_FragCoord.xy;
      // stipple dither: visible 2px / 4px dots of black and white that carry the grey tones
      float n1 = hash12(floor(px * 0.5));
      float n2 = hash12(floor(px * 0.25) + 17.3);
      float n3 = hash12(floor(px) + 4.1);
      float noise = n1 * 0.34 + n2 * 0.16 + n3 * 0.5;
      float density = clamp(pow(l, 0.98) * 1.03, 0.0, 1.0);
      float dots = step(noise, density);
      float whiteZone = smoothstep(0.78, 0.97, l);
      float blackZone = 1.0 - smoothstep(0.015, 0.11, l);
      float focusZone = 1.0 - smoothstep(0.04, 0.3, dist);
      float mixAmt = uStipple * mix(1.1, 0.38, focusZone) * (1.0 - 0.38 * whiteZone) * (1.0 - 0.22 * blackZone);
      float outL = mix(l, dots, mixAmt);

      // animated silver grain, plus a layered, clumpy star field in the void
      float grain = hash12(px + fract(uTime) * 79.31) - 0.5;
      outL += grain * uGrain * (0.7 + 0.5 * (1.0 - l)) * mix(1.0, 0.45, focusZone);
      float clump = vnoise(px * 0.0055 + 4.2);
      float clumpMask = mix(0.42, 1.0, smoothstep(0.25, 0.8, clump));
      float starMask = 1.0 - smoothstep(.008, .098, l);
      // Displace the existing silver grains in a short, fading ripple.
      // Leave the blocks and text untouched so their hit areas stay legible.
      vec2 delta = (vUv-uPointer.xy)*aspect;
      float r = length(delta);
      float wake = uPointer.z * (1. - smoothstep(.015,.17,r));
      float wave = sin(86.*r - uTime*5.);
      vec2 dust = px + delta/max(.001,r) * wake * (7.+5.*wave) * uResolution.y/800.;
      float stars = starField(dust, 2.8, 11.0, 0.5 * clumpMask, 0.08, 0.34);
      stars = max(stars, starField(dust, 5.5, 23.0, 0.32 * clumpMask, 0.06, 0.3));
      stars = max(stars, starField(dust, 12.0, 37.0, 0.2 * clumpMask, 0.04, 0.22));
      stars = max(stars, starField(dust, 28.0, 53.0, 0.11 * clumpMask, 0.025, 0.13));
      stars = max(stars, starBurst(dust) * clumpMask);
      float dustTiny = step(1.0 - (0.055+.085*wake) * clumpMask, hash12(floor(dust) + 5.3)) * mix(0.2, 0.48, hash12(floor(dust) + 9.7));
      outL = max(outL, max(stars, dustTiny) * starMask * (.62 + .55*wake));

      // soft vignette
      float vig = 1.0 - smoothstep(0.34, 1.02, length((vUv - uFocus) * vec2(1.0, 0.82))) * 0.34;
      outL = mix(clamp(outL * vig, 0., 1.), col.r, sky);
      float colorMask = smoothstep(uChromaLow, uChromaHigh, chroma);
      vec3 pigment = mix(vec3(l),col,1.24) * (.93 + .07 * vig);
      vec3 printed = mix(vec3(outL),clamp(pigment,0.,1.),colorMask);
      gl_FragColor = vec4(mix(printed, col, uPearl), 1.);

    }
  `
};

// ---------------------------------------------------------------------------
export class LaserCitadel {
  constructor({ canvas, data }) {
    this.canvas = canvas;
    this.startTime = 0; // set after loader finishes
    this.pointer = new THREE.Vector2(0, 0);
    this.smoothPointer = new THREE.Vector2(0, 0);
    this.wake = 0;
    this.aim = VIEW.target.clone();
    this.climb = 0;
    this.extraHeight = 0;
    this.driftTime = 0;
    this.pointerDown = false;
    this.push = 0;
    this.pushVel = 0;
    this.pushTarget = 0;
    this.clickPoint = new THREE.Vector2(0, 0);
    this.lastNow = 0;
    this.slowFrames = 0;
    this.touch = window.matchMedia('(pointer: coarse)').matches;
    this.lowPower = false;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.touch, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.touch ? 1.25 : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor('#020202', 1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x020202, 0.0115);

    this.camera = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.1, 120);

    // base view basis (az 45°, el 30°) — used for billboards / light positions
    this.baseBasis = this.computeBasis(VIEW.az, VIEW.el);
    this.camera.position.copy(VIEW.target).addScaledVector(this.baseBasis.dir, VIEW.distance);
    this.camera.lookAt(VIEW.target);

    this.setupLights();
    this.scene.background = new THREE.Color().setScalar(.0018);

    this.tower = buildBlockTower(data);
    this.scene.add(this.tower.group);

    this.setupParticles();
    this.play = null;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // post-processing
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.touch ? 0 : 2 });
    this.composer = new EffectComposer(this.renderer, target);
    // RenderPass writes the scene into readBuffer. Bloom preserves its depth
    // and OutputPass writes to the other buffer before the lens samples both.
    this.composer.readBuffer.depthTexture = new THREE.DepthTexture(1,1);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.043, 0.22, 1.06);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(MonochromeLensShader);
    this.setupForegroundDust();
    this.soundField = new SoundField(this, new Uint8Array(__FIELD_IMPRINT__));
    this.particles.uniforms.uShowcase = this.gradePass.uniforms.uShowcase;
    this.openingParticles = createOpeningParticles(
      this.gradePass.uniforms, this.particles.uniforms.uPixelRatio, this.smoothPointer
    );
    this.scene.add(this.openingParticles);
    this.gradePass.uniforms.uClip.value.set(this.camera.near, this.camera.far);
    this.gradePass.uniforms.uDepth.value = this.composer.readBuffer.depthTexture;
    this.composer.addPass(this.gradePass);

    this.resize();
  }

  computeBasis(az, el) {
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const up = new THREE.Vector3(-Math.sin(az) * Math.sin(el), Math.cos(el), -Math.cos(az) * Math.sin(el));
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    return { right, up, dir };
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xcccccc, 0x242424, 0.85);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.color.setScalar(0.5);
    key.position.set(-7.5, 14, 10);
    key.target.position.set(0, 1.4, 0);
    key.castShadow = true;
    const shadowSize = this.touch ? 1024 : 2048;
    key.shadow.mapSize.set(shadowSize, shadowSize);
    key.shadow.camera.left = -11;
    key.shadow.camera.right = 11;
    key.shadow.camera.top = 11;
    key.shadow.camera.bottom = -11;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 42;
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.035;
    key.shadow.radius = 3;
    this.shadowRig = new THREE.Group();
    this.shadowRig.add(key, key.target);
    this.scene.add(this.shadowRig);
    this.keyLight = key;

    const cyan = new THREE.DirectionalLight(0xdddddd, 0.72);
    cyan.position.set(10, 6.5, 3);
    cyan.target.position.set(0, 1.8, 0);
    this.scene.add(cyan, cyan.target);

    const magenta = new THREE.DirectionalLight(0x9e9e9e, 0.58);
    magenta.position.set(-9, 5.5, 7.5);
    magenta.target.position.set(0, 1.8, 0);
    this.scene.add(magenta, magenta.target);

    const violet = new THREE.DirectionalLight(0x666666, 0.4);
    violet.position.set(3, -6, 5);
    violet.target.position.set(0, 0.5, 0);
    this.scene.add(violet, violet.target);

    const emberLight = new THREE.DirectionalLight(0xc4c4c4, 0.36);
    emberLight.position.set(7, 8, 9);
    emberLight.target.position.set(0.5, 1.5, 0);
    this.scene.add(emberLight, emberLight.target);

  }

  setupParticles() {
    const count = 460;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const softness = new Float32Array(count);
    const opacity = new Float32Array(count);
    const palette = [NEON.cyan, NEON.magenta, NEON.violet, NEON.ice, NEON.amber, NEON.lime, NEON.pink, NEON.blue];
    let seed = 87213;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const basis = this.baseBasis;
    const target = VIEW.target;
    for (let i = 0; i < count; i++) {
      let depth, size, soft, alpha, brightness;
      if (i < 260) {
    // far layer: behind the tower, mostly tiny grains
        depth = -3.5 - rnd() * 18.5;
        size = 0.45 + Math.pow(rnd(), 2.6) * 2.4;
        soft = 0.08 + rnd() * 0.2;
        alpha = 0.28 + rnd() * 0.28;
        brightness = 0.65 + rnd() * 0.55;
      } else if (i < 360) {
        // middle layer
        depth = -3.5 + rnd() * 7.0;
        size = 0.6 + Math.pow(rnd(), 2.4) * 4.0;
        soft = 0.22 + rnd() * 0.3;
        alpha = 0.22 + rnd() * 0.3;
        brightness = 0.75 + rnd() * 0.55;
      } else {
    // near layer: larger soft bokeh grains in front of the tower
        depth = 3.5 + rnd() * 12.5;
        size = 1.0 + Math.pow(rnd(), 2.2) * 9.0;
        soft = 0.65 + rnd() * 0.35;
        alpha = 0.14 + rnd() * 0.22;
        brightness = 0.7 + rnd() * 0.5;
      }
      const h = -11 + rnd() * 22;
      const v = -6.5 + rnd() * 13.5;
      const x = target.x + basis.right.x * h + basis.up.x * v + basis.dir.x * depth;
      const y = target.y + basis.right.y * h + basis.up.y * v + basis.dir.y * depth;
      const z = target.z + basis.right.z * h + basis.up.z * v + basis.dir.z * depth;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      const c = new THREE.Color(palette[Math.floor(rnd() * palette.length)]).multiplyScalar(brightness);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
      phases[i] = rnd() * Math.PI * 2;
      speeds[i] = 0.05 + rnd() * 0.22;
      sizes[i] = size;
      softness[i] = soft;
      opacity[i] = alpha;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aSoft', new THREE.BufferAttribute(softness, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(opacity, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 }
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSpeed;
        attribute float aSize;
        attribute float aSoft;
        attribute float aAlpha;
        uniform float uTime, uPixelRatio, uShowcase;
        varying vec3 vColor;
        varying float vTwinkle;
        varying float vSoft;
        varying float vAlpha;
        void main() {
          vColor = color;
          vTwinkle = 0.55 + 0.45 * sin(uTime * 1.4 + aPhase * 3.0);
          vSoft = aSoft;
          vAlpha = aAlpha * (1. - uShowcase);
          vec3 p = position;
          float life = mod(uTime * aSpeed + aPhase, 1.0);
          p.y += life * 3.2 - 1.2;
          p.x += sin(uTime * 0.16 + aPhase) * 0.38;
          p.z += cos(uTime * 0.13 + aPhase * 1.6) * 0.32;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uPixelRatio * (0.75 + 0.35 * vTwinkle);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec3 vColor;
        varying float vTwinkle;
        varying float vSoft;
        varying float vAlpha;
        void main() {
          vec2 pc = gl_PointCoord - 0.5;
          float d = length(pc);
          float edge = mix(0.36, 0.03, clamp(vSoft, 0.0, 1.0));
          float a = 1.0 - smoothstep(edge, 0.5, d);
          if (a <= 0.001) discard;
          gl_FragColor = vec4(vColor * (0.66 + 0.65 * vTwinkle), a * vAlpha * (0.65 + 0.35 * vTwinkle));
        }
      `
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 8;
    this.scene.add(points);
    this.particleField = points;
    this.particles = mat;
  }

  setupForegroundDust() {
    const count = 30;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const softness = new Float32Array(count);
    const opacity = new Float32Array(count);
    const brightness = new Float32Array(count);
    let seed = 51927;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const basis = this.baseBasis;
    const target = VIEW.target;
    for (let i = 0; i < count; i++) {
      let h;
      let v;
      let size;
      if (i < 6) {
    // a few deliberate grains hovering just in front of the tower
        h = -5.2 + rnd() * 10.4;
        v = -3.8 + rnd() * 7.6;
        size = 8.0 + Math.pow(rnd(), 1.4) * 12.0;
      } else if (i < 12) {
        // dark counter-grains for the bright parts of the image
        h = -5.2 + rnd() * 10.4;
        v = -3.8 + rnd() * 7.6;
        size = 2.0 + Math.pow(rnd(), 1.7) * 10.0;
      } else {
        h = -11 + rnd() * 22;
        v = -6.4 + rnd() * 13.2;
        size = 1.2 + Math.pow(rnd(), 2.2) * 11.0;
      }
      const depth = 3.2 + rnd() * 9.5;
      const x = target.x + basis.right.x * h + basis.up.x * v + basis.dir.x * depth;
      const y = target.y + basis.right.y * h + basis.up.y * v + basis.dir.y * depth;
      const z = target.z + basis.right.z * h + basis.up.z * v + basis.dir.z * depth;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      phases[i] = rnd() * Math.PI * 2;
      speeds[i] = 0.035 + rnd() * 0.09;
      sizes[i] = size;
      softness[i] = i < 6 ? 0.18 + rnd() * 0.22 : i < 12 ? 0.15 + rnd() * 0.3 : 0.12 + rnd() * 0.28;
      opacity[i] = i < 6 ? 0.7 + rnd() * 0.25 : i < 12 ? 0.7 + rnd() * 0.25 : 0.45 + rnd() * 0.4;
      brightness[i] = i < 6 ? 0.75 + rnd() * 0.22 : i < 12 ? 0.02 + rnd() * 0.05 : 0.65 + rnd() * 0.32;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aSoft', new THREE.BufferAttribute(softness, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(opacity, 1));
    geo.setAttribute('aBrightness', new THREE.BufferAttribute(brightness, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 }
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSpeed;
        attribute float aSize;
        attribute float aSoft;
        attribute float aAlpha;
        attribute float aBrightness;
        uniform float uTime, uPixelRatio;
        varying float vTwinkle;
        varying float vSoft;
        varying float vAlpha;
        varying float vBrightness;
        void main() {
          vTwinkle = 0.6 + 0.4 * sin(uTime * 0.8 + aPhase * 2.3);
          vSoft = aSoft;
          vAlpha = aAlpha;
          vBrightness = aBrightness;
          vec3 p = position;
          p.x += sin(uTime * 0.045 + aPhase) * 0.45;
          p.y += cos(uTime * 0.038 + aPhase * 1.4) * 0.42;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          // The nearest particles stay faint over the trace.
          vAlpha *= .42;
          gl_PointSize = aSize * uPixelRatio * (0.8 + 0.2 * vTwinkle);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying float vTwinkle;
        varying float vSoft;
        varying float vAlpha;
        varying float vBrightness;
        void main() {
          vec2 pc = gl_PointCoord - 0.5;
          float d = length(pc);
          float edge = mix(0.5, 0.04, clamp(vSoft, 0.0, 1.0));
          float a = 1.0 - smoothstep(edge, 0.5, d);
          if (a <= 0.001) discard;
          gl_FragColor = vec4(vec3(vBrightness * (0.75 + 0.25 * vTwinkle)), a * vAlpha);
        }
      `
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(points);
    this.foregroundDustScene = scene;
    this.foregroundDustMaterial = mat;
  }

  onPointerMove(nx, ny) {
    const travel = Math.hypot(nx - this.pointer.x, ny - this.pointer.y);
    this.wake = Math.min(1, this.wake + travel * 3.5);
    this.pointer.set(clamp(nx, -1, 1), clamp(ny, -1, 1));
  }

  onPointerLeave() {
    this.pointer.set(0,0);
    this.wake = 0;
  }

  onPointerDown(nx, ny) {
    this.pointerDown = true;
    this.clickPoint.set(clamp(nx, -1, 1), clamp(ny, -1, 1));
    this.pushTarget = 1;
    // small impulse so even a quick click produces a visible lens push
    this.pushVel += 5.5;
  }

  onPointerUp() {
    this.pointerDown = false;
    this.pushTarget = 0;
  }

  resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const budget = this.lowPower ? Math.min(1,Math.sqrt(1050000/(width*height)))
      : this.touch ? Math.min(1.5, Math.sqrt(960000 / (width * height))) : 1.5;
    const dpr = Math.min(window.devicePixelRatio || 1, budget);
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);

    const aspect = width / height;
    // keep the whole tower inside the frame on wide and slightly narrower desktop windows
    const portrait = window.matchMedia('(max-aspect-ratio: 1/1), (max-width: 700px) and (min-height: 520px)').matches;
    this.portrait = portrait;
    this.phone = portrait ? phoneLayout(width,
      document.getElementById('cue').getBoundingClientRect().bottom,
      document.querySelector('.inputs').getBoundingClientRect().top) : null;
    const h = portrait
      ? Math.max(11.6 * height / Math.max(180, this.phone.height), 6.35 / aspect)
      : Math.max(VIEW.height, 13.6 / aspect);
    const viewWidth = h * aspect;
    this.soundField.scope.resize(width, height, portrait, dpr);
    this.camera.left = -viewWidth / 2;
    this.camera.right = viewWidth / 2;
    this.camera.top = h / 2;
    this.camera.bottom = -h / 2;
    this.camera.updateProjectionMatrix();
    this.particles.uniforms.uPixelRatio.value = dpr;
    const stars = this.openingParticles.geometry;
    stars.setDrawRange(0, Math.min(stars.attributes.position.count, Math.ceil(width * height / 180)));
    if (this.foregroundDustMaterial) this.foregroundDustMaterial.uniforms.uPixelRatio.value = dpr;
    this.gradePass.uniforms.uResolution.value.set(width * dpr, height * dpr);
  }

  // Long, sustained frame times on software WebGL can cause a drag to miss
  // its visual feedback. Keep the depth lens and the full-resolution SVG/DOM.
  lightenRendering() {
    this.lowPower = true;
    this.bloomPass.enabled = false;
    for (const target of [this.composer.readBuffer, this.composer.writeBuffer]) {
      target.dispose();
      target.samples = 0;
    }
    const shadow = this.keyLight.shadow;
    shadow.dispose();
    shadow.map = null;
    shadow.mapSize.set(1024,1024);
    this.resize();
  }

  update(time, now) {
    const t = now / 1000;
    const energyPulse = 0.5 + 0.5 * Math.sin(t * 0.62) * 0.6 + 0.2 * Math.sin(t * 1.31);

    // camera drift + pointer parallax
    const dt = Math.min(0.05, Math.max(0.0001, (now - this.lastNow) / 1000));
    if (!this.lowPower && !document.hidden && this.lastNow) {
      this.slowFrames = now-this.lastNow > (this.touch ? 48 : 85) ? this.slowFrames+1 : Math.max(0,this.slowFrames-2);
      if (this.slowFrames >= 9) this.lightenRendering();
    }
    this.lastNow = now;
    // Lock the view while the hand is aiming. The screen-space guide and
    // the 3D slot then coincide from the first drag frame through release.
    const holding = this.play?.drag?.b || this.play?.drag?.mix || this.play?.controls?.tiles.drag;
    const still = this.reduced;
    const layout = this.play?.layout;
    if (!holding) {
      this.driftTime += still ? 0 : dt;
      this.pushVel += ((this.pushTarget - this.push) * 58 - this.pushVel * 13.5) * dt;
      this.push = still ? 0 : clamp(this.push + this.pushVel * dt, 0, 1.15);
      this.smoothPointer.lerp(this.pointer, still ? 0 : 1 - Math.exp(-dt * 6.4));
      if (layout) {
        // The top advances even when clearing a course keeps the height
        // constant. Follow the midpoint, fitting the visible height separately.
        const extraRows = layout.rows.length - LAYERS;
        const rise = (layout.bottom + extraRows * .5) * ROW_STEP;
        const follow = still ? 1 : 1 - Math.exp(-dt * 6);
        this.climb += (rise - this.climb) * follow;
        this.extraHeight += (Math.max(0,extraRows) * ROW_STEP - this.extraHeight) * follow;
      }
    }
    const push = this.push;
    const { x, y } = this.smoothPointer;
    const orbit = this.driftTime;
    const az = VIEW.az + Math.sin(orbit * .065) * .035 + x * .175 + this.clickPoint.x * .085 * push;
    const el = VIEW.el + Math.sin(orbit * .051) * .012 + y * .082 + this.clickPoint.y * .04 * push;
    const basis = this.computeBasis(az, el);
    this.aim.copy(VIEW.target).addScaledVector(basis.right,-x*.16).addScaledVector(basis.up,-y*.065);
    this.aim.y += this.climb;
    if (this.phone) {
      const offset = this.phone.center - this.height / 2;
      this.aim.addScaledVector(basis.up, offset * this.camera.top * 2 / this.height);
    }
    this.camera.position.copy(this.aim).addScaledVector(basis.dir, VIEW.distance);
    this.camera.lookAt(this.aim);
    this.camera.zoom = (1 + push * .055) * VIEW.height / (VIEW.height + this.extraHeight * .955);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    this.shadowRig.position.y = this.climb;
    this.particleField.position.set(0,this.climb,0);
    this.foregroundDustScene.position.set(0,this.climb,0)
      .addScaledVector(basis.right,-.32*x).addScaledVector(basis.up,-.18*y);
    this.wake *= Math.exp(-dt * 3.5);
    this.gradePass.uniforms.uPointer.value.set(.5 + .5*this.pointer.x, .5 + .5*this.pointer.y, still || holding ? 0 : this.wake);
    this.gradePass.uniforms.uFocus.value.set(.5+.013*x,.5+.009*y);
    this.gradePass.uniforms.uExtraDepth.value = this.extraHeight * .23;
    if (this.carrier) this.carrier.update(now);
    else this.play?.update(dt, t);
    this.soundField.update(this.play?.audio, dt, this.lowPower, still);
    this.gradePass.uniforms.uTime.value = t;
    this.gradePass.uniforms.uPush.value = clamp(push, 0, 1);
    this.particles.uniforms.uTime.value = t;
    if (this.foregroundDustMaterial) this.foregroundDustMaterial.uniforms.uTime.value = t;

    if (this.keyLight) this.keyLight.intensity = 1.72 + 0.12 * energyPulse;
  }

  render() {
    const lens = this.gradePass.uniforms;
    this.openingParticles.visible = lens.uShowcase.value > 0;
    this.openingParticles.material.uniforms.uDrift.value = this.driftTime;
    this.composer.render();
    if (lens.uOpen.value > 0) this.renderForegroundDust();
  }

  renderForegroundDust() {
    const renderer = this.renderer;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(this.foregroundDustScene, this.camera);
    renderer.autoClear = autoClear;
  }
}
