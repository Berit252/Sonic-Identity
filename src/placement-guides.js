import * as THREE from 'three';

const corner = new THREE.Vector3();

// Use the same projected corners for drawing and hit testing. The guides
// retain a readable dash length at any zoom, including on a phone.
function projectFace(slot, stage, elevation) {
  const { camera, width, height } = stage;
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ].map(([x, z]) => {
    corner
      .set(x * 1.61, elevation, z * 0.48)
      .applyQuaternion(slot.rotation)
      .add(slot.position)
      .project(camera);
    return new THREE.Vector2(((corner.x + 1) * width) / 2, ((1 - corner.y) * height) / 2);
  });
}

export function footprint(slot, stage) {
  return projectFace(slot, stage, 0.235);
}

// Signed distance from each edge, in CSS pixels. Give the most interior
// face priority when two of the generous touch margins overlap.
function margin(points, x, y) {
  let closest = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = points[i],
      b = points[(i + 1) % 4];
    const dx = b.x - a.x,
      dy = b.y - a.y;
    closest = Math.min(closest, (dx * (y - a.y) - dy * (x - a.x)) / Math.hypot(dx, dy));
  }
  return closest;
}

export function topAt(layout, stage, point, touch = false) {
  const x = ((point.x + 1) * stage.width) / 2;
  const y = ((1 - point.y) * stage.height) / 2;
  let best = null,
    score = -Infinity;
  for (const slot of layout.targets) {
    const face = footprint(slot, stage);
    const center = (face[0].y + face[2].y) / 2;
    const d = margin(face, x, y);
    const padding = touch ? 10 : 6;
    const above = y < center && slot.layer > layout.top;
    if (d >= -(above ? padding + 10 : padding) && d > score) {
      best = slot;
      score = d;
    }
  }
  return best;
}

const path = (points) => 'M' + points.map((v) => v.x.toFixed(1) + ',' + v.y.toFixed(1)).join('L') + 'Z';
const svgTag = (name) => document.createElementNS('http://www.w3.org/2000/svg', name);

export class PlacementGuides {
  constructor(stage) {
    this.stage = stage;
    const svg = (this.svg = svgTag('svg'));
    svg.classList.add('placement');
    svg.setAttribute('aria-hidden', 'true');
    stage.canvas.after(svg);
    this.hide();
  }

  hide() {
    this.svg.style.display = 'none';
    this.last = null;
  }

  show(slots, target) {
    const { stage } = this;
    // The camera is held still while aiming, except on resize.
    if (
      this.last === slots &&
      this.target === target &&
      this.width === stage.width &&
      this.height === stage.height
    )
      return;
    this.width = stage.width;
    this.height = stage.height;
    this.last = slots;
    this.target = target;
    this.svg.style.display = '';
    this.svg.replaceChildren();
    const draw = (slot, active) => {
      const top = footprint(slot, stage);
      const outline = svgTag('path');
      outline.setAttribute('d', path(top));
      outline.setAttribute('class', active ? 'snap' : 'landing');
      // Show the outer sides of the selected brick as well.
      if (active) {
        const base = projectFace(slot, stage, -0.235);
        const sides = svgTag('path');
        const front = top.reduce((best, v, i) => (v.y > top[best].y ? i : best), 0);
        const a = (front + 3) % 4,
          b = (front + 1) % 4;
        sides.setAttribute('d', path([top[a], base[a], base[front], base[b], top[b], top[front]]));
        sides.setAttribute('class', 'edge');
        this.svg.append(sides);
      }
      this.svg.append(outline);
    };
    for (const slot of slots) if (slot !== target) draw(slot, false);
    if (target) draw(target, true);
  }
}
