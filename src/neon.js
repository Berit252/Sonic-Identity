// Shared neon palette + colour helpers for the stage.
// Hue / saturation / brightness use the same 360 / 100 / 100 ranges as the
// original p5 sketch so the 2D weave logic translates directly.

// The stage is now strictly monochrome: the old neon names are kept as
// semantic aliases and mapped onto a range of whites and greys.
export const NEON = {
  bg: '#020202',
  cyan: '#f2f2f2',
  ice: '#ffffff',
  blue: '#bdbdbd',
  ultramarine: '#8c8c8c',
  violet: '#d2d2d2',
  lilac: '#e6e6e6',
  magenta: '#f8f8f8',
  pink: '#e2e2e2',
  hot: '#cfcfcf',
  amber: '#bdbdbd',
  gold: '#dcdcdc',
  lime: '#ffffff',
  mint: '#eaeaea',
  white: '#ffffff'
};

export function clamp(v, a = 0, b = 1) {
  return Math.min(b, Math.max(a, v));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function hsvToRgb(h, s, v) {
  const hh = ((h % 360) + 360) % 360 / 60;
  const ss = clamp(s, 0, 100) / 100;
  const vv = clamp(v, 0, 100) / 100;
  const c = vv * ss;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = vv - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 1) [r, g, b] = [c, x, 0];
  else if (hh < 2) [r, g, b] = [x, c, 0];
  else if (hh < 3) [r, g, b] = [0, c, x];
  else if (hh < 4) [r, g, b] = [0, x, c];
  else if (hh < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

export function hsvCss(h, s, v, alpha = 1) {
  const [r, g, b] = hsvToRgb(h, s, v);
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${clamp(alpha)})`;
}

export function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function mixHex(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const k = clamp(t);
  return `rgb(${Math.round(ca[0] + (cb[0] - ca[0]) * k)},${Math.round(ca[1] + (cb[1] - ca[1]) * k)},${Math.round(ca[2] + (cb[2] - ca[2]) * k)})`;
}

export function cssToHex(css) {
  const match = css.match(/\d+/g);
  if (!match) return css;
  return `#${match.slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, '0')).join('')}`;
}
