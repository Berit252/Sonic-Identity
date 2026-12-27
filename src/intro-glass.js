import * as THREE from 'three';
import { divePose, eye, paintEcho, paperZ, stackedAspect } from './cover.js';

const optics = /* glsl */ `
  uniform sampler2D uTitle, uEcho;
  uniform vec4 uDrift;
  uniform vec2 uSize, uAim;
  uniform float uTime, uEye, uFocal, uAxis, uTravel, uIris, uBlack, uAspect;
  const float screenZ = ${paperZ.toFixed(3)};
  const float range = ${(eye - paperZ).toFixed(3)};
  vec2 center() { return vec2(.5, uAxis); }
  vec2 asUV(vec2 point) {
    return point * vec2(1./uAspect, 1.) * (uFocal / range) + center();
  }
  vec2 pixel() {
    return (gl_FragCoord.xy/uSize - center()) * vec2(uAspect,1.);
  }
  vec2 printUV() {
    return asUV(pixel() * (uEye - screenZ) / uFocal);
  }
  vec3 printAt(vec2 uv) {
    return texture2D(uTitle,clamp(uv,0.,1.)).rgb;
  }
  // The drifting print shows through the dark paper but never brightens
  // the foreground letters. Mip levels soften it as it retreats.
  vec3 behindTitle(vec3 ink, vec2 uv) {
    vec2 q = (uv - uDrift.xy) / vec2(.96, uDrift.z);
    if (abs(q.y) > .52 || abs(q.x) > .5 || uDrift.w <= 0.) return ink;
    float wave = sin(q.x * 7. + uTime * .67);
    q.y += .027 * wave;
    float focus = clamp(uDrift.w + .12 * wave, 0., 1.);
    float dots = textureLod(uEcho, q + .5, mix(4.8, 1.35, focus)).a;
    float strength = dots * uDrift.w * (.91 + .09 * wave);
    return ink + (1. - ink) * vec3(.255, .248, .234) * strength;
  }
  float grain(vec2 p) {
    vec3 r = fract(p.xyx*vec3(.1031,.1030,.0973));
    r += dot(r, r.yzx + 33.33);
    return fract((r.x+r.y)*r.z) - .5;
  }
  // The last rays spread out past the eye and leave a dark centre for the film.
  vec3 passThrough(vec3 image) {
    if (uIris <= .0) return image;
    vec2 p = pixel();
    float dist = length(p);
    vec2 d = p / max(.001,dist);
    float k = 7.2*uTravel;
    float folds = .48*sin(10.*d.x + k)*cos(d.y*8. - k) + .37*sin(12.*d.y - d.x*5. + k);
    float ring = (dist + .11*folds - .04) - 1.6 * pow(uIris,3.);
    vec3 prism = .55 + .45*cos(vec3(0.,2.,4.4) + folds*7. + k*2. + 6.*dist);
    vec3 flare = prism*(.8*exp(-12.*abs(ring)) + .35*smoothstep(.0,.43,ring));
    flare *= .65 + .33*sin(d.x*19. + d.y*13. + folds*2. + k);
    vec3 tunnel = vec3(.009,.007,.015) + flare;
    return mix(image, tunnel, uIris);
  }

  // Shared screen-space film grain over the glass, its lettering and
  // the backdrop. Keep the same noise in all channels to preserve the prism.
  vec4 finishFrame(vec3 color) {
    vec2 p = floor(gl_FragCoord.xy);
    float fine = grain(p);
    float coarse = grain(floor(p*.5) + 71.);
    float moving = grain(p + floor(uTime*10.)*vec2(17.,53.));
    float exposure = clamp(dot(color,vec3(.213,.715,.072)),0.,1.);
    float amount = .132 + .113 * sqrt(exposure);
    float dust = (.76*fine + .39*coarse + .36*moving) * amount;
    dust += .115 * sign(fine) * smoothstep(.475,.5,abs(fine));
    return vec4((passThrough(color) + dust)*(1.-uBlack),1.);
  }
`;

const background = /* glsl */ `
  ${optics}
  // A shallow plane catches small, moving caustics under the suspended drop.
  float pool(vec2 p) {
    vec2 v = p;
    vec2 a = vec2(.0);
    for (int i=0; i<3; ++i) {
      float t = .37*uTime + float(i)*2.13;
      v += .47 * sin(v.yx * vec2(1.28,1.56) + vec2(-t,t));
      a += cos(v + vec2(t,t*.67));
      v = mat2(.83,.56,-.56,.83)*v*1.42;
    }
    float light = abs(a.x*a.y - .33);
    return .76/(1.+115.*light*light) + .23/(1.+9.*light*light);
  }
  void main() {
    vec2 p = printUV();
    vec3 color = behindTitle(printAt(p), p);
    if (p.y < .151) {
      vec2 ground = vec2((p.x-.5)*uAspect, p.y);
      float focus = exp(-ground.x*ground.x*8. - pow(abs(ground.y+.008)*12.,2.));
      if (focus > .006) {
        vec2 plane = vec2(ground.x, 4.*ground.y)/(1.-4.*ground.y) * 10.;
        plane += uAim * .25;
        vec3 caustic = vec3(pool(plane-vec2(.042,.012)),pool(plane),pool(plane+vec2(.081,.023)));
        color += focus * (vec3(.105,.06,.045) + caustic*vec3(.54,.45,.43));
      }
    }
    gl_FragColor = finishFrame(color);
  }
`;

const surface = /* glsl */ `
  uniform float uTime, uBead;
  uniform vec2 uAim;
  varying vec3 vPoint, vNormal, vRadius;
  // A soft, asymmetrical volume with broad folds and a little surface tension.
  vec3 shell(vec3 p) {
    if (uBead > .5) return p;
    float t = uTime*.39;
    vec3 q = p + .12*sin(p.zxy*3.5 + vec3(t,-t,.7*t));
    vec3 b = p*p;
    float r = 1. + .14*(1.-dot(b,b));
    r += .063*sin(q.x*3.8 - q.y*2. + t)*cos(q.y*3.3 + q.z*1.7 - t*.8);
    r += .034*cos(5.3*q.z + 2.7*q.x + t*.85)*sin(q.y*5.8 + t*.9);
    r += .018*cos(q.y*9. + q.x*4. - t*1.04)*sin(q.x*7.2 - q.z*4. - t*.67);
    r += .012*sin(9.3*q.x - 3.*q.z - t)*cos(9.6*q.z + q.y*4. + t);
    r += .008*cos(14.*q.y + 8.*q.z + t)*sin(8.*q.x + 6.*q.z + t);
    vec3 v = p*r;
    v.x = 1.058*v.x + .175*v.y - .049*v.z;
    v.y = .963*v.y + .032*sin(4.1*v.x + t) - .067*v.x;
    return v;
  }
  void main() {
    vec3 n = normalize(position);
    vec3 p = shell(n);
    vec3 norm = n;
    if (uBead < .5) {
      vec3 a = normalize(cross(n, abs(n.y) < .92 ? vec3(0,1,0) : vec3(1,0,0)));
      vec3 b = cross(n,a);
      vec3 dx = shell(normalize(n+.002*a)) - shell(normalize(n-.002*a));
      vec3 dy = shell(normalize(n+.002*b)) - shell(normalize(n-.002*b));
      norm = normalize(cross(dx,dy));
    }
    vPoint = (modelMatrix * vec4(p,1.)).xyz;
    vRadius = mat3(modelMatrix)*p;
    vNormal = normalMatrix * norm;
    gl_Position = projectionMatrix * viewMatrix * vec4(vPoint,1.);
  }
`;

const crystal = /* glsl */ `
  ${optics}
  uniform float uBead;
  varying vec3 vPoint, vNormal, vRadius;

  // Ray dispersion across the lettering. The overlapping samples retain
  // white inside thick strokes and produce colour only where light separates.
  vec3 disperse(vec2 uv, vec2 span) {
    float blur = clamp(log2(max(1.,length(uSize*span)*.19)),0.,5.7);
    vec3 c = textureLod(uTitle,uv-span,blur).rgb * vec3(.54,.01,.0);
    c += textureLod(uTitle,uv-span*.73,blur).rgb * vec3(.34,.055,.0);
    c += textureLod(uTitle,uv-span*.46,blur).rgb * vec3(.12,.225,.0);
    c += textureLod(uTitle,uv-span*.22,blur).rgb * vec3(.0,.30,.018);
    c += textureLod(uTitle,uv+span*.04,blur).rgb * vec3(.0,.265,.07);
    c += textureLod(uTitle,uv+span*.27,blur).rgb * vec3(.0,.145,.212);
    c += textureLod(uTitle,uv+span*.53,blur).rgb * vec3(.0,.0,.31);
    c += textureLod(uTitle,uv+span*.78,blur).rgb * vec3(.056,.0,.25);
    c += textureLod(uTitle,uv+span,blur).rgb * vec3(.083,.0,.14);
    float chroma = max(c.r,max(c.g,c.b)) - min(c.r,min(c.g,c.b));
    return max(vec3(0.),c - .22*chroma);
  }

  float spot(vec3 v, vec3 light, vec3 scale) {
    vec3 d = (v - normalize(light)) * scale;
    return exp(-dot(d,d));
  }

  vec3 studio(vec3 r, float fresnel) {
    vec3 light = vec3(.0);
    // Broad overhead silk, then two small photographic lights.
    float sky = smoothstep(.13,1.,r.y);
    light += sky*vec3(.084,.079,.092);
    light += spot(r,vec3(-.32,.91,-.21),vec3(1.3,4.2,2.7))*vec3(.175,.16,.14);
    light += spot(r,vec3(.67,.38,-.79),vec3(3.5,1.3,2.1))*vec3(.075,.045,.04);
    float key = spot(r,vec3(-.51,.61,.7),vec3(12.,19.,13.));
    float fill = spot(r,vec3(.52,.32,.88),vec3(26.,22.,23.));
    light += vec3(1.,.963,.94)*(1.35*key + .87*fill + .16*pow(key,.12) + .12*pow(fill,.12));
    float edge = spot(r,vec3(-1.,.28,-.32),vec3(7.,1.42,14.));
    float rim = spot(r,vec3(.66,-.51,-.61),vec3(3.,4.5,11.));
    light += edge*vec3(.23,.31,.43) + rim*vec3(.38,.248,.16);
    light += vec3(.38,.31,.27)*spot(r,vec3(.06,.98,.02),vec3(2.15,15.,11.));
    light += fresnel*mix(vec3(.40,.46,.62),vec3(.75,.60,.46),.5+.5*r.x);
    return light;
  }

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 incoming = normalize(vPoint - cameraPosition);
    vec3 reflection = reflect(incoming,normal);
    float cosI = max(.0, -dot(normal,incoming));
    float edge = 1. - cosI;
    float fresnel = pow(edge,3.8);
    vec3 ray = refract(incoming,normal,1./1.46);
    float thickness = max(.001,-2.*dot(vRadius,ray));
    vec3 exitNormal = -normalize(vRadius + ray*thickness);
    // At the critical angle refract() jumps to a zero vector. Fade to the
    // front ray before that point to avoid a seam during the close-up.
    float exitCos = -dot(ray,exitNormal);
    float critical = sqrt(1. - 1. / (1.46*1.46));
    vec3 transmitted = mix(ray, refract(ray,exitNormal,1.46),
                           smoothstep(critical,critical+.085,exitCos));
    vec3 exitPoint = vPoint + thickness*ray;
    // The distant print is seen through both surfaces. Blend in the front
    // transmission to keep the shapes readable through the thickest glass.
    float planeT = (screenZ-exitPoint.z)/min(-.29,transmitted.z);
    vec2 refUV = asUV(exitPoint.xy + transmitted.xy*planeT);
    vec2 flatUV = printUV();
    vec2 delta = refUV - flatUV;
    // Compress extreme displacement at the silhouette. Letter stems remain
    // visible there while colour still spreads across the entire facet.
    vec2 warp = .046*tanh(delta*1.87) * (1.-.78*edge) + .19*uTravel*delta;
    vec2 uv = flatUV + warp;
    vec2 spread = delta * (.025 + .133*edge + .07*uTravel) +
        normal.xy/vec2(uAspect,1.)*(.002 + .008*edge);
    // Retain the dot centres under the prismatic fringes at grazing angles.
    vec3 ink = disperse(uv, spread);
    float core = smoothstep(.06,.78,edge) * (1.-uTravel);
    ink = mix(ink, printAt(flatUV + warp*.5), .48*core);
    ink = behindTitle(ink, uv);
    float facet = smoothstep(.24,.94,edge);
    vec2 bounceUV = flatUV - delta*.26 + vec2(.0,.025);
    if (uAspect < ${stackedAspect}) {
      // The stacked title lies above and below the drop. Its return
      // reflection enters the rim from those two directions.
      bounceUV = center() + vec2(-.38*vRadius.x, .336*vRadius.y)
        + .103*normal.xy + .025*reflection.yx;
    }
    vec3 bounce = disperse(bounceUV, -spread*1.6 + (uAspect < ${stackedAspect} ? .027 * reflection.xy : vec2(0.)));
    vec3 base = mix(vec3(.035,.013,.021),vec3(.116,.10,.084),.5+.5*normal.y);
    vec3 light = studio(reflection,fresnel);
    vec3 color = base + ink*(.94-.30*edge) + light;
    color += bounce*(uAspect < ${stackedAspect} ? .52 + .19*facet : .034 + .4*facet);
    // Grazing light changes colour as it travels along the curved rim.
    float path = dot(reflection,vec3(6.,4.,2.)) + 8.*cosI;
    vec3 fire = .5 + .5*cos(path + vec3(0.,2.094,4.188));
    color += fire*pow(edge,1.65)*(.08+.31*smoothstep(.06,.86,abs(reflection.x)));
    float glint = spot(reflection,vec3(.01,-.79,-.62),vec3(1.15,14.,7.));
    color += glint*(vec3(.11,.1,.12) + .29*fire);
    color += vec3(.32,.28,.18)*spot(reflection,vec3(-.7,-.59,-.47),vec3(2.6,8.,3.));
    color += .045*vec3(1.,.6,.54)*smoothstep(-.68,.88,normal.x);
    if (uBead > .5) {
      vec3 beadInk = disperse(refUV,spread*1.93);
      color = vec3(.069,.063,.086) + beadInk*.23 + light*1.24 + ink*.055;
      color += vec3(.97,.93,.91)*spot(reflection,vec3(-.44,.64,.65),vec3(5.,7.,6.));
      color += vec3(.52,.37,.29)*spot(reflection,vec3(.4,-.69,-.62),vec3(4.,9.,3.));
    }
    gl_FragColor = finishFrame(color);
  }
`;

// Screen anchors, apparent radius relative to the main drop, world depth.
const beads = [
  [0.251, 0.404, 0.083, 0.66],
  [0.796, 0.571, 0.101, 1.24],
  [0.845, 0.483, 0.046, -0.39],
  [0.697, 0.357, 0.05, 0.95]
];
const mobile = [
  [0.183, 0.361, 0.087, 0.67],
  [0.84, 0.658, 0.112, 1.21],
  [0.9, 0.59, 0.05, -0.4],
  [0.814, 0.273, 0.056, 0.1]
];

export class LiquidGlass {
  constructor(canvas, paper, layout) {
    const renderer = (this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance'
    }));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.025, 32);
    this.paper = paper;
    this.echo = new THREE.CanvasTexture(document.createElement('canvas'));
    paintEcho(paper, this.echo.image);
    const u = (this.u = {
      uTitle: { value: null },
      uEcho: { value: this.echo },
      uDrift: { value: new THREE.Vector4() },
      uSize: { value: new THREE.Vector2() },
      uAim: { value: new THREE.Vector2() },
      uEye: { value: eye },
      uFocal: { value: 1 },
      uAxis: { value: 0.5 },
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uTravel: { value: 0 },
      uIris: { value: 0 },
      uBlack: { value: 0 }
    });
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        uniforms: u,
        vertexShader: 'void main() {gl_Position = vec4(position.xy,0.,1.);}',
        fragmentShader: background
      })
    );
    plane.frustumCulled = false;
    plane.renderOrder = -1;
    this.scene.add(plane);
    const lens = (isSmall) =>
      new THREE.ShaderMaterial({
        uniforms: { ...u, uBead: { value: isSmall ? 1 : 0 } },
        vertexShader: surface,
        fragmentShader: crystal
      });
    this.drop = new THREE.Mesh(new THREE.SphereGeometry(1, 152, 112), lens(false));
    this.scene.add(this.drop);
    const small = new THREE.SphereGeometry(1, 40, 28);
    const material = lens(true);
    this.satellites = beads.map(() => {
      const mesh = new THREE.Mesh(small, material);
      this.scene.add(mesh);
      return mesh;
    });
    this.resize(layout);
  }

  refresh(fontChanged = false) {
    if (fontChanged) {
      paintEcho(this.paper, this.echo.image);
      this.echo.needsUpdate = true;
    }
    // The WebGL storage of a texture has a fixed size. Allocate again
    // when the canvas dimensions change, including on phone rotation.
    const { width, height } = this.paper;
    if (this.paperWidth !== width || this.paperHeight !== height) {
      this.title?.dispose();
      this.title = new THREE.CanvasTexture(this.paper);
      this.title.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      this.u.uTitle.value = this.title;
      this.paperWidth = width;
      this.paperHeight = height;
    }
    this.title.needsUpdate = true;
  }

  resize(layout) {
    this.layout = layout;
    const { width: w, height: h, axis, focal } = layout;
    const ratio = Math.min(devicePixelRatio, 1.75, Math.sqrt(2300000 / (w * h)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.renderer.getDrawingBufferSize(this.u.uSize.value);
    this.u.uAxis.value = 1 - axis;
    this.u.uFocal.value = focal;
    this.u.uAspect.value = w / h;
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(0.5 / focal));
    this.camera.setViewOffset(w, h, 0, h * (0.5 - axis), w, h);
    this.camera.updateProjectionMatrix();
    this.refresh();
  }

  draw(time, x, y, progress) {
    const { u, camera, drop, layout } = this;
    const { width, height, axis, focal, radius, portrait } = layout;
    const { z, iris, black } = divePose(progress);
    u.uAim.value.set(x, y);
    u.uTime.value = time;
    const heightUV = Math.min(0.274, 0.15 * width / height);
    const breath = 0.5 + 0.5 * Math.sin(time * 0.76 + 0.72);
    const drift = 0.13 * Math.sin(time * 0.48) + 0.075 * Math.sin(time * 0.79);
    const baseline = portrait ? 0.804 - heightUV * 0.91 : 1 - axis + heightUV * 0.395;
    u.uDrift.value.set(
      0.5 + 0.029 * Math.sin(time * 0.36) - 0.013 * x,
      baseline + heightUV * (drift - 0.09 * y),
      heightUV,
      (0.065 + 0.935 * breath) * (1 - iris)
    );
    u.uEye.value = camera.position.z = z;
    u.uIris.value = iris;
    u.uBlack.value = black;
    u.uTravel.value = progress;
    drop.rotation.set(
      0.109 * Math.cos(time * 0.36) - 0.16 * y,
      0.184 * Math.sin(0.31 * time) + 0.255 * x,
      0.097 * Math.sin(time * 0.45)
    );
    drop.position.set(0.029 * x, 0.027 * Math.sin(0.84 * time) + 0.024 * y, 0);
    drop.visible = iris < 1;
    const anchors = portrait ? mobile : beads;
    for (let i = 0; i < anchors.length; i++) {
      const [px, py, size, depth] = anchors[i];
      const mesh = this.satellites[i];
      const scale = (eye - depth) / (focal * height);
      const a = i * 2.4 + time * (0.35 + i * 0.047);
      mesh.scale.setScalar(radius * size * scale);
      mesh.position.set(
        (width * (px - 0.5) + radius * (0.037 * Math.sin(a) + 0.076 * x * depth)) * scale,
        (height * (axis - py) + radius * (0.092 * Math.cos(a) + 0.089 * y * depth)) * scale,
        depth
      );
      mesh.visible = iris < 1;
    }
    this.renderer.render(this.scene, camera);
  }

  dispose() {
    for (const geometry of new Set(this.scene.children.map((mesh) => mesh.geometry))) geometry.dispose();
    for (const material of new Set(this.scene.children.map((mesh) => mesh.material))) material.dispose();
    this.title.dispose();
    this.echo.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
