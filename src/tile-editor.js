import * as THREE from 'three';
import { drawRepeat, tileDesign } from './tile-patterns.js';
import { FINISHES, cycle } from './echo-box.js';

const get = (id) => document.getElementById(id);
const inks = [
  '#fff2d7', '#efb454', '#ca4b31', '#df92a9', '#9b82ca', '#4a77c4',
  '#222330', '#916143', '#7b253d', '#547953', '#118484', '#8acddd'
];
const mono = ['#eee', '#151515', '#999', '#555', '#bbb'];
const mask = ['#140000', '#460000', '#780000', '#aa0000', '#dc0000'];

// Stable slots for light, dark, main, accent and secondary pigment. Some
// Shanghai stencils reverse the paper and linework, or omit a pigment.
export function colorSlots(design) {
  const order = design.version === 2 ? [1, 0, 2, 4, 3] : [0, 1, 2, 4, 3];
  return order.map((index, slot) => ({ index, slot })).filter(({ index }) => {
    if (design.family === 10) return [0, 2, 3].includes(index);
    if ([2, 4, 13].includes(design.family)) return index !== 3;
    return true;
  });
}

export function paintedDesign(design, colors) {
  const palette = [...design.palette];
  for (const { index, slot } of colorSlots(design)) {
    const color = colors[slot];
    if (/^#[\da-f]{6}$/i.test(color)) palette[index] = color;
  }
  return { ...design, palette };
}

// Panel rectangles and inset widths of the authored 2048 x 1024 glTF atlas.
// Keep the relief, roughness, gilded rim and geometry on the existing material.
function drawAtlas(canvas, design) {
  const c = canvas.getContext('2d');
  const scale = canvas.width / 2048;
  c.setTransform(scale, 0, 0, scale, 0, 0);
  const { palette, version } = design;
  c.fillStyle = palette[1];
  c.fillRect(0, 0, 2048, 1024);
  for (const [x, y, w, h, n, pad] of [
    [10, 10, 2028, 672, 3, 16.6],
    [10, 694, 1506, 320, 6, 7.77],
    [1538, 694, 500, 320, 2, 7.74]
  ]) {
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.rect(0, 0, w, h);
    c.clip();
    const cell = (w - 2 * pad) / n;
    const step = n === 3 ? h - 2 * pad : cell;
    for (let col = 0; col < n; col++) {
      for (let row = -1; row <= 1; row++) {
        if (n === 3 && row) continue;
        c.save();
        c.translate(pad + cell * (col + .5), h / 2 + step * row);
        c.scale(cell / 100, step / 100);
        drawRepeat(c, design, col);
        c.restore();
      }
    }
    const [dark, light, edge] = version === 2 ? palette : [palette[1], palette[0], palette[4]];
    for (const [inset, thickness, color] of [[.17,.36,dark],[.53,.46,light],[.82,.16,edge],[.96,.08,dark]]) {
      c.strokeStyle = color;
      c.lineWidth = thickness * pad;
      c.strokeRect(pad * inset, pad * inset, w - 2 * pad * inset, h - 2 * pad * inset);
    }
    c.restore();
  }
}

function editTexture(map, design) {
  if (!map.isCanvasTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = 1536;
    canvas.height = 768;
    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = map.flipY;
    texture.colorSpace = map.colorSpace;
    texture.anisotropy = map.anisotropy;
    texture.userData.original = map;
    map.dispose();
    map = texture;
  }
  const key = [design.family, design.version, ...design.palette].join('/');
  if (map.userData.palette !== key) {
    drawAtlas(map.image, design);
    map.userData.palette = key;
    map.needsUpdate = true;
  }
  return map;
}

export function paintEdition(surface, design) {
  surface.map = editTexture(surface.map, design);
  surface.emissiveMap = surface.map;
}

export function paint(surface, design, colors) {
  const result = paintedDesign(design, colors);
  if (result.palette.some((c, i) => c !== design.palette[i])) {
    surface.map = editTexture(surface.map, result);
  } else if (surface.map.userData.original) {
    const original = surface.map.userData.original;
    surface.map.dispose();
    original.needsUpdate = true;
    surface.map = original;
  }
  return result;
}

function swatch(color, name, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'swatch';
  button.style.setProperty('--color', color);
  button.setAttribute('aria-label', name);
  button.addEventListener('click', onClick);
  return button;
}

export class TileEditor {
  constructor(opening, saved) {
    this.opening = opening;
    this.box = opening.box;
    this.colors = Array.from({ length: 5 }, (_, i) =>
      /^#[\da-f]{6}$/i.test(saved?.[i]) ? saved[i] : null);
    this.mask = document.createElement('canvas');
    this.mask.width = 1024;
    this.mask.height = 512;
    this.ray = new THREE.Raycaster();
    this.custom = get('custom-color');
    this.custom.addEventListener('input', () => this.tint(this.custom.value));
    this.custom.addEventListener('change', () => this.tint(this.custom.value));
    get('palette').replaceChildren(...inks.map((color) => swatch(color, color, () => this.tint(color))));
    get('apply-color').addEventListener('click', () => this.finish(true));
    get('undo-color').addEventListener('click', () => this.finish(false));
    get('restore').addEventListener('click', () => {
      this.colors.fill(null);
      this.apply();
    });
    get('dice').addEventListener('click', () => {
      const deck = inks.slice();
      this.colors = this.colors.map(() => deck.splice(Math.floor(Math.random() * deck.length), 1)[0]);
      this.apply();
    });
    this.thumbs = FINISHES.map(([, , tile], i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', 'Pattern ' + (i + 1));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 160;
      const c = canvas.getContext('2d');
      c.setTransform(1.6, 0, 0, 1.6, 80, 80);
      drawRepeat(c, { ...tileDesign(tile), palette: mono });
      button.append(canvas);
      button.addEventListener('click', () => opening.choose(i - opening.index));
      return button;
    });
    this.sync();
  }

  sync() {
    const { index, tile } = this.box;
    this.design = tileDesign(tile);
    drawAtlas(this.mask, { ...this.design, palette: mask });
    const choices = [-2, -1, 0, 1, 2].map((offset) => {
      const b = this.thumbs[cycle(index, offset)];
      b.setAttribute('aria-pressed', String(offset === 0));
      return b;
    });
    get('patterns').replaceChildren(...choices);
    get('colors').replaceChildren(...colorSlots(this.design).map(({ slot }) => {
      const b = swatch('', 'Edit color ' + (slot + 1), () => this.select(slot));
      b.dataset.slot = slot;
      return b;
    }));
    this.apply();
  }

  prepare(finish) {
    finish.design = paint(finish, finish.design, this.colors);
  }

  apply() {
    const { surface, root } = this.box;
    const result = paint(surface, this.design, this.colors);
    surface.emissiveMap = surface.map;
    root.userData.design = result;
    const slots = colorSlots(this.design);
    for (const b of get('colors').children) {
      const { index, slot } = slots.find((s) => s.slot === Number(b.dataset.slot));
      const color = result.palette[index];
      b.style.setProperty('--color', color);
      b.setAttribute('aria-pressed', String(slot === this.slot));
      if (slot === this.slot) this.custom.value = color;
    }
    for (const [i, b] of Array.from(get('palette').children).entries()) {
      b.setAttribute('aria-pressed', String(inks[i] === this.custom.value));
    }
  }

  select(slot) {
    if (this.opening.loading) return;
    this.before ??= [...this.colors];
    this.slot = slot;
    get('shapes').hidden = get('tools').hidden = true;
    get('palette').hidden = get('apply-tools').hidden = false;
    this.apply();
  }

  pick(x, y) {
    const { camera, width, height } = this.opening.stage;
    this.ray.setFromCamera({ x: 2 * x / width - 1, y: 1 - 2 * y / height }, camera);
    const uv = this.ray.intersectObject(this.box.root).find(hit => hit.object.material === this.box.surface)?.uv;
    if (!uv) return;
    const red = this.mask.getContext('2d').getImageData(uv.x * 1024, uv.y * 512, 1, 1).data[0];
    const found = colorSlots(this.design).find(s => s.index === Math.round((red - 20) / 50));
    if (found) this.select(found.slot);
  }

  tint(color) {
    if (!this.before || this.opening.loading) return;
    this.colors[this.slot] = color;
    this.apply();
  }

  finish(keep) {
    if (!this.before) return;
    if (!keep) this.colors = this.before;
    this.before = this.slot = null;
    get('shapes').hidden = get('tools').hidden = false;
    get('palette').hidden = get('apply-tools').hidden = true;
    this.apply();
  }
}
