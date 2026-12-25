import { drawRepeat, tileDesign } from './tile-patterns.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= t + Math.imul(a ^ (a >>> 7), a | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedFor(base, salt) {
  return (base ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
}

export function faceSeedFor(seed, faceIndex) {
  return seedFor(seed, 1000 + faceIndex * 97);
}

export const HORIZONTAL_ATLAS = {
  id: 'horizontal',
  width: 512,
  height: 512,
  regions: {
    pz: { x: 0, y: 0, w: 512, h: 80, role: 'long' },
    nz: { x: 0, y: 80, w: 512, h: 80, role: 'long' },
    py: { x: 0, y: 160, w: 512, h: 144, role: 'top' },
    ny: { x: 0, y: 304, w: 512, h: 144, role: 'top' },
    px: { x: 0, y: 448, w: 144, h: 64, role: 'end' },
    nx: { x: 144, y: 448, w: 144, h: 64, role: 'end' }
  }
};

export const VERTICAL_ATLAS = {
  id: 'vertical',
  width: 512,
  height: 512,
  regions: {
    pz: { x: 0, y: 0, w: 128, h: 256, role: 'tall' },
    nz: { x: 128, y: 0, w: 128, h: 256, role: 'tall' },
    px: { x: 256, y: 0, w: 128, h: 256, role: 'tall' },
    nx: { x: 384, y: 0, w: 128, h: 256, role: 'tall' },
    py: { x: 0, y: 256, w: 128, h: 128, role: 'top' },
    ny: { x: 128, y: 256, w: 128, h: 128, role: 'top' }
  }
};

export const CUBE_ATLAS = {
  id: 'cube',
  width: 512,
  height: 256,
  regions: {
    pz: { x: 0, y: 0, w: 128, h: 128, role: 'detail' },
    nz: { x: 128, y: 0, w: 128, h: 128, role: 'detail' },
    px: { x: 256, y: 0, w: 128, h: 128, role: 'detail' },
    nx: { x: 384, y: 0, w: 128, h: 128, role: 'detail' },
    py: { x: 0, y: 128, w: 128, h: 128, role: 'top' },
    ny: { x: 128, y: 128, w: 128, h: 128, role: 'top' }
  }
};

function pave(c, region, design, seed) {
  const { x, y, w, h, role } = region;
  const [ivory, carbon, oxide, , sand] = design.palette;
  const rng = mulberry32(seed);
  const cols = role === 'long' ? 6 : role === 'end' ? 2 : role === 'top' && w > h * 2 ? 3 : 1;
  const rows = role === 'tall' ? 2 : 1;
  c.save();
  c.translate(x, y);
  c.beginPath();
  c.rect(0, 0, w, h);
  c.clip();
  c.fillStyle = '#272623';
  c.fillRect(0, 0, w, h);
  const band = role === 'top' ? 0.063 * h : 0.052 * h;
  const cw = (w - 2 * band) / cols,
    ch = (h - 2 * band) / rows;
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      c.save();
      c.translate(band + (i + 0.5) * cw, band + (j + 0.5) * ch);
      c.scale(cw / 100, ch / 100);
      drawRepeat(c, design, i + j);
      // Physical joints. The larger composite repeats are built from four quarters.
      c.strokeStyle = 'rgba(35,27,21,.53)';
      c.lineWidth = 1.45;
      c.strokeRect(-50, -50, 100, 100);
      if ([1, 2, 3, 4, 5, 6, 7, 9, 15, 17].includes(design.family) && role === 'top') {
        c.strokeStyle = 'rgba(41,28,20,.4)';
        c.lineWidth = 0.72;
        c.beginPath();
        c.moveTo(-50, 0);
        c.lineTo(50, 0);
        c.moveTo(0, -50);
        c.lineTo(0, 50);
        c.stroke();
      }
      c.restore();
    }
  for (const [fraction, width, color] of [
    [0.56, 0.95, carbon],
    [0.63, 0.28, ivory],
    [1.05, 0.18, sand]
  ]) {
    const t = band * fraction;
    c.strokeStyle = color;
    c.lineWidth = width * band;
    c.strokeRect(t, t, w - 2 * t, h - 2 * t);
  }
  if (role === 'top') {
    for (const sx of [0, w])
      for (const sy of [0, h]) {
        c.save();
        c.translate(sx === 0 ? band : w - band, sy === 0 ? band : h - band);
        c.rotate(Math.PI * 0.25);
        c.fillStyle = carbon;
        c.fillRect(-band * 0.69, -band * 0.69, 1.38 * band, 1.38 * band);
        c.fillStyle = oxide;
        c.fillRect(-band * 0.42, -band * 0.42, 0.84 * band, 0.84 * band);
        c.restore();
      }
  }
  // Fine aggregate and tiny chips are seeded per side, independent of pigment.
  for (let i = 0; i < w * h * 0.015; i++) {
    const r = 0.35 + rng() ** 4 * 1.9;
    c.fillStyle = rng() > 0.54 ? 'rgba(246,231,194,.29)' : 'rgba(34,24,18,.23)';
    c.fillRect(rng() * w, rng() * h, r * 1.35, r);
  }
  const shade = c.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(255,246,212,.31)');
  shade.addColorStop(0.042, 'rgba(255,246,212,.02)');
  shade.addColorStop(0.87, 'rgba(29,21,15,.025)');
  shade.addColorStop(1, 'rgba(20,17,14,.42)');
  c.fillStyle = shade;
  c.fillRect(0, 0, w, h);
  c.restore();
}

export function createBlockAtlas({ seed, layout = HORIZONTAL_ATLAS, id, palette, design = tileDesign(id) }) {
  if (palette) design.palette = palette;
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const c = canvas.getContext('2d', { alpha: false });
  Object.values(layout.regions).forEach((region, i) => pave(c, region, design, faceSeedFor(seed, i)));
  return { canvas, design };
}
