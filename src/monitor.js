import * as THREE from 'three';
import { BANDS } from './live-weave.js';
import { COLUMNS, SLICES, FREQUENCIES, SignalRaster } from './signal-raster.js';
import { Scope } from './scope.js';

// Blend the signal directly into unoccupied pixels in the existing depth
// pass. UVs run from edge to edge, independent of the tower's framing.
export const fieldShader = /* glsl */ `
  uniform sampler2D uLines, uSpectra, uImprint;
  uniform vec4 uLeft, uRight;
  uniform vec2 uTilt;
  uniform float uOpen;

  float inkBand(float d, float radius) {
    float t = d / max(.001, radius);
    return 1. / (1. + t * t);
  }

  vec3 soundField(vec3 scene) {
    vec2 px = gl_FragCoord.xy;
    float grit = hash12(floor(px));
    float dust = hash12(floor(px * .49) + 1.7);
    float fleck = hash12(floor(px * vec2(.74, .16)) + 7.9);
    float paper = .3 * grit + .42 * dust + .28 * fleck;
    vec2 pos = vUv - .5;
    // Slight parallax and a small displacement near the pointer. Neither
    // produces a moving timeline or exposes an edge when the view tilts.
    vec2 delta = (vUv - uPointer.xy) * vec2(uResolution.x / uResolution.y, 1.);
    float wake = uPointer.z * (1. - smoothstep(.01, .18, length(delta)));
    pos.x += (.5 - abs(pos.x)) * (.014 * uTilt.x + .029 * wake * delta.x);
    pos.y += .008 * uTilt.y + .009 * pos.x * uTilt.x + .13 * wake * delta.y;
    float x = pos.x + .5;
    float s = sign(pos.y);
    float p = 2. / uResolution.y;
    float y = abs(pos.y) * 2.;
    float dry = y + p * (1.65 * grit + 1.35 * dust - 1.5);
    float dx = (grit + .5 * fleck - .75) * 2.6 / uResolution.x;
    float f = clamp(y + p * (grit - .5) * 2., .001, .999);
    vec4 meta = x < .5 ? uLeft : uRight;
    float live = smoothstep(.025, .76, meta.r);
    vec4 rest = textureLod(uImprint, vec2(x + dx, .5), 0.);
    vec4 fine = textureLod(uLines, vec2(x + dx, .25), 0.);
    vec4 peak = textureLod(uLines, vec2(x + dx * .54, .75), 0.);
    vec4 soft = textureLod(uLines, vec2(x - dx * 3., .75), 0.);
    float bin = textureLod(uSpectra, vec2(x, f), 0.).r;
    float harmonic = textureLod(uSpectra, vec2(x, f + .013), 0.).r;
    float mid = textureLod(uSpectra, vec2(x, f - .017), 0.).r;

    // Independent positive and negative peaks give the trace its torn,
    // asymmetric silhouette. Soft ink stays behind the fine transients.
    float now = s > 0. ? fine.r : fine.g;
    float stored = s > 0. ? peak.r : peak.g;
    float shoulder = s > 0. ? soft.r : soft.g;
    float stillPeak = rest.r * (.58 + .36 * rest.b) + .15 * rest.g;
    float detail = .4 + .6 * hash12(vec2(floor(x * 1407.), s));
    float ridge = (.014 + .75 * stillPeak * stillPeak) * (.48 + .82 * detail);
    float h = (.61 * stored + .16 * shoulder + .47 * now + .14 * fine.b);
    h = .009 + .84 * h * h + .082 * peak.a * peak.a;
    float reach = mix(ridge, h, live);
    float body = inkBand(dry, reach * .67);
    float fibre = (1. - smoothstep(reach * .42, reach * 1.25 + p, dry)) * detail;
    float gauze = inkBand(dry, .014 + .31 * mix(rest.r, soft.b, live));
    float spine = inkBand(dry, p * 1.15 + .004 + .008 * (fine.b + rest.g));
    float gain = .52 + .29 * live + .14 * meta.r;
    float accent = live * smoothstep(.33, .88, stored);
    float ink = gain * (.083 * body + .102 * fibre + .049 * gauze + .141 * spine);
    ink += accent * (.074 * body + .082 * fibre);
    ink *= (.25 + 1.22 * paper) * (.76 + .44 * fleck);

    // Sustained partials draw horizontal filaments. New attacks print
    // short upright scratches. Row spacing is set by measured frequencies.
    float partial = max(0., bin - .5 * (harmonic + mid));
    float striae = .38 + .62 * hash12(vec2(floor(f * 370.), s));
    float ridgeEnergy = (.076 * bin * bin + .60 * max(0., partial - .027)) * striae;
    float decay = .15 + .85 * inkBand(y, .31 + meta.b * .48);
    ink += live * ridgeEnergy * decay * (.35 + paper);
    float vertical = pow(max(fine.a, peak.a), 4.) * (.1 + .9 * detail);
    ink += live * vertical * (.025 + .123 * inkBand(y, .56)) * (.26 + paper);
    // Broken analogue scratches remain still when playback stops.
    vec2 lineCell = vec2(floor(px.y * .52), s);
    float thread = hash12(lineCell + 46.);
    float gaps = vnoise(vec2(x * 5.3, floor(px.y * .52)));
    float scratches = smoothstep(.923, 1., thread) * smoothstep(.29, .78, gaps);
    float nicks = smoothstep(.984, 1., hash12(vec2(floor(px.x * .72), 8.9)));
    ink += (.106 * scratches + .047 * nicks * striae) * (.42 + .78 * paper);
    ink += .039 * peak.a * live * inkBand(y, .61) * fleck;
    float grain = .004 + .041 * pow(grit, 3.) + .012 * dust;
    float glint = step(.997, grit) * (.07 + .16 * dust);
    float silver = min(.37, ink) + grain + glint;
    // Keep true depth particles, but let the printed field recede under UI.
    float relief = smoothstep(.12, .45, abs(pos.x)) * (1. - step(1., uResolution.y / uResolution.x));
    silver *= 1. - .25 * relief;
    vec3 paperTone = silver * vec3(.995, .992, .98);
    return max(paperTone, scene * .54);
  }
`;

function texture(bytes, width, height, format = THREE.RGBAFormat) {
  const t = new THREE.DataTexture(bytes, width, height, format);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export class SoundField {
  constructor(stage, imprint) {
    const u = stage.gradePass.uniforms;
    this.raster = new SignalRaster();
    this.lines = texture(this.raster.lines, COLUMNS, 2);
    this.spectra = texture(this.raster.spectra, SLICES * 2, FREQUENCIES, THREE.RedFormat);
    u.uImprint.value = texture(imprint, imprint.length / 4, 1);
    u.uLines.value = this.lines;
    u.uSpectra.value = this.spectra;
    u.uTilt.value = stage.smoothPointer;
    this.levels = [u.uLeft.value, u.uRight.value];
    this.scope = new Scope(u);
    stage.foregroundDustScene.add(this.scope.mesh);
  }

  update(audio, dt, lowPower, reduced) {
    const meter = audio?.meter;
    const { features } = this.raster;
    if (meter?.update(features, audio.preview || audio.voices.size, lowPower)) {
      this.raster.capture(meter);
      this.lines.needsUpdate = this.spectra.needsUpdate = true;
      for (const [i, channel] of meter.channels.entries()) {
        this.levels[i].fromArray(features, channel.offset + BANDS * 4).multiplyScalar(1 / 255);
      }
      this.scope.sample(meter.channels, features, reduced);
    }
    this.scope.update(dt, reduced);
  }
}
