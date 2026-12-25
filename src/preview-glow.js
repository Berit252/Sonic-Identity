import { MathUtils } from 'three';

// Orthographic studio reflections. Sample the glaze normal and a point along
// the reflected ray, so the highlights move with the lid and the tray together.
export const pearlGlaze = /* glsl */ `
  vec3 enamelNormal = normalize(mix(normalize(vNormal), normal, .22));
  vec3 reflected = reflect(vec3(0., 0., -1.), enamelNormal);
  vec3 envDir = normalize(vStudio + .58 * reflected);
  float key = max(0., dot(envDir, normalize(vec3(-.29, .87, -.42))));
  float fill = max(0., dot(envDir, normalize(vec3(-.36, -.81, .47))));
  float side = max(0., dot(envDir, normalize(vec3(.96, -.20, -.22))));
  float shine = .24 * pow(key, 46.) + 4.4 * pow(key, 880.)
              + .14 * pow(fill, 67.) + 2.6 * pow(fill, 1050.)
              + .14 * pow(side, 95.) + 2.4 * pow(side, 1390.);
  float rim = pow(1. - clamp(enamelNormal.z, 0., 1.), 9.);
  // The second closest face gives distance to a bevel, in units of the
  // long side. Let the light catch the same edge through a texture change.
  vec3 gap = max(vec3(0.), .5 - abs(vBox)) * uBoxSize / uBoxSize.x;
  float edge = min(max(gap.x, gap.y), max(gap.z, min(gap.x, gap.y)));
  float bevel = 1. - smoothstep(0., .012, edge);
  float glancing = pow(max(key, max(fill, side)), 8.);
  float white = smoothstep(.18, .78, gray);
  vec3 pearl = vec3(1.);
  vec3 lit = outgoingLight * .96 + clay * .14 + pearl * (.003 + .12 * white);
  lit += pearl * bevel * (.16 + .52 * glancing);
  lit += mix(pearl, vec3(1.), .55) * (shine + 2.2 * rim);

  // Gild the outer arrises in model space. The bevel rolls from a thin
  // amber shadow through burnished gold to a moving highlight.
  float aa = max(.0003, .54 * fwidth(edge));
  float trim = 1. - smoothstep(.008 - aa, .008 + aa, edge);
  float crown = 1. - smoothstep(.001, .005 + aa, abs(edge - .0036));
  float band = .5 + .5 * sin(16. * vStudio.x + 5. * vStudio.y + 3. * envDir.x);
  float polish = pow(band, 4.) * .52 + .48 * glancing;
  vec3 gold = mix(vec3(.28, .092, .014), vec3(1.38, .57, .085), .26 + .74 * crown);
  gold += vec3(1., .68, .23) * (polish * (1.25 + 1.6 * crown) + .48 * rim);
  lit = mix(lit, gold, trim);
  outgoingLight = mix(outgoingLight, lit, uPearl);
`;

// Only the preview exceeds this threshold. The silver sky stays in focus.
// Keep a snapshot so the game's existing bloom settings are restored exactly.
export class PreviewGlow {
  constructor(stage) {
    this.stage = stage;
    const { strength, radius, threshold, highPassUniforms } = stage.bloomPass;
    this.base = {
      strength,
      radius,
      threshold,
      width: highPassUniforms.smoothWidth.value,
      enabled: stage.bloomPass.enabled,
      tints: stage.bloomPass.bloomTintColors.map((color) => color.clone())
    };
  }

  update(progress) {
    const { bloomPass: bloom, gradePass, lowPower } = this.stage;
    const amount = 1 - MathUtils.smootherstep(progress, 0, 0.18);
    gradePass.uniforms.uPearl.value = amount;
    bloom.enabled = amount > 0 || (this.base.enabled && !lowPower);
    if (amount === this.lastAmount) return amount;
    this.lastAmount = amount;
    bloom.strength = MathUtils.lerp(this.base.strength, 0.128, amount);
    bloom.radius = MathUtils.lerp(this.base.radius, 0.84, amount);
    bloom.threshold = MathUtils.lerp(this.base.threshold, 0.51, amount);
    bloom.highPassUniforms.smoothWidth.value = MathUtils.lerp(this.base.width, 0.62, amount);
    bloom.bloomTintColors.forEach((color, i) => {
      color.set(1, 1, 1).lerp(this.base.tints[i], 1 - amount);
    });
    return amount;
  }
}
