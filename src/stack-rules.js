import * as THREE from 'three';

export const ROW_STEP = 0.5;
export const LANE_WIDTH = 1.025;

const vertical = new THREE.Vector3(0, 1, 0);

// Each new course crosses the previous one, even after a row was lifted.
// Coordinates keep climbing, but only the current rows and one preview exist.
function above(row) {
  const center = row[1];
  const layer = center.layer + 1;
  const alongZ = Math.abs(center.axis.x) > Math.abs(center.axis.z);
  const rotation = new THREE.Quaternion().setFromAxisAngle(vertical, alongZ ? Math.PI / 2 : 0);
  const axis = new THREE.Vector3(alongZ ? -1 : 1, 0, 0).applyQuaternion(rotation);
  return [0, 1, 2].map((slot) => {
    const position = new THREE.Vector3(0, 0, (slot - 1) * LANE_WIDTH).applyQuaternion(rotation);
    position.y = center.position.y + ROW_STEP;
    return { id: layer * 3 + slot, layer, slot, position, axis, rotation };
  });
}

export class StackLayout {
  constructor(blocks) {
    this.blocks = blocks;
    this.reset();
  }

  reset() {
    this.rows = [];
    for (const b of this.blocks) {
      b.loose = null;
      b.slot = b.home;
      (this.rows[b.slot.layer] ??= [])[b.slot.slot] = b.slot;
    }
    this.refresh();
  }

  restore(saved) {
    if (!saved || saved.version !== 1 || saved.blocks.length !== this.blocks.length) return;
    const slots = new Map();
    const rows = saved.rows.map(row => row.map(s => {
      const id = s.layer * 3 + s.slot;
      const slot = {
        id, layer: s.layer, slot: s.slot,
        position: new THREE.Vector3().fromArray(s.position),
        axis: new THREE.Vector3().fromArray(s.axis),
        rotation: new THREE.Quaternion().fromArray(s.rotation)
      };
      slots.set(id, slot);
      return slot;
    }));
    if (!rows.length || saved.blocks.some(b => !b.loose && !slots.has(b.slot))) return;
    this.rows = rows;
    for (const item of saved.blocks) {
      const b = this.blocks[item.id];
      b.slot = slots.get(item.slot) ?? null;
      b.loose = item.loose && new THREE.Vector2().fromArray(item.loose);
      if (!b.loose) {
        b.mesh.position.copy(b.slot.position);
        b.mesh.quaternion.copy(b.slot.rotation);
      }
    }
    this.refresh();
  }

  get top() {
    return this.rows.at(-1)[0].layer;
  }
  get bottom() {
    return this.rows[0][0].layer;
  }

  // A pull only commits on release. Empty rows vanish in that same move.
  // Lift everything below each gap straight up. Keep the old home slots intact
  // so a manual reset can put the original tower back exactly.
  refresh() {
    const occupied = new Set(this.blocks.filter((b) => !b.loose).map((b) => b.slot));
    const remap = new Map();
    let lift = 0;
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const row = this.rows[i];
      if (!row.some((s) => occupied.has(s))) {
        for (const s of row) remap.set(s, null);
        this.rows.splice(i, 1);
        lift++;
      } else if (lift) {
        this.rows[i] = row.map((s) => {
          const position = s.position.clone();
          position.y += ROW_STEP * lift;
          const raised = { ...s, id: s.id + 3 * lift, layer: s.layer + lift, position };
          remap.set(s, raised);
          if (occupied.delete(s)) occupied.add(raised);
          return raised;
        });
      }
    }
    for (const b of this.blocks) {
      if (remap.has(b.slot)) b.slot = remap.get(b.slot);
    }
    this.holes = this.rows.flat().filter((s) => !occupied.has(s));
    const openTop = this.holes.filter((s) => s.layer === this.top);
    this.targets = openTop.length ? openTop : above(this.rows.at(-1));
  }

  float(block, point) {
    block.loose = point.clone();
    this.refresh();
  }

  place(block, slot) {
    if (slot.layer > this.top) {
      if (!this.targets.includes(slot)) throw Error('Invalid top position');
      this.rows.push(this.targets);
    } else if (!this.holes.includes(slot) && block.slot !== slot) {
      throw Error('Position already occupied');
    }
    // A floating brick can lend its empty spot to another brick.
    const owner = this.blocks.find((other) => other !== block && other.slot === slot);
    if (owner) owner.slot = block.slot;
    block.slot = slot;
    block.loose = null;
    this.refresh();
  }

  putBack(block) {
    if (!block.loose) return;
    // If its whole course was cleared, its old hole no longer exists.
    const free = (s) => !this.blocks.some((b) => b.slot === s);
    this.place(block, block.slot ?? this.targets.find(free) ?? this.targets[0]);
  }
}

// A captured pointer may cross the window boundary. Keep the brick's
// midpoint on screen, so there is always a visible part to pick up again.
export function screenPoint(point) {
  return point.clone().clampScalar(-1, 1);
}

// A slot remains reserved while its sound floats. Exchanging reservations
// keeps every block's return path unambiguous, even with several out at once.
export function exchange(a, b) {
  [a.slot, b.slot] = [b.slot, a.slot];
  [a.loose, b.loose] = [b.loose, a.loose];
}

// As soon as the two recordings meet, start on opposite sides of the same
// envelope. The gaps shorten as the argument heats up.
export function replyLevel(seconds, second) {
  const t = Math.max(0, seconds);
  const phase = t * 1.32 + t * t * 0.39;
  const wave = Math.tanh(4 * Math.sin(phase * Math.PI + 0.58));
  return 0.54 + (second ? -0.45 : 0.45) * wave;
}
