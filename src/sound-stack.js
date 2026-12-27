import * as THREE from 'three';
import { nextLayers } from './layers.js';
import { matches } from './enchantment.js';
import { FieldAudio } from './field-audio.js';
import { limitY, soundY } from './mobile-layout.js';
import { PlacementGuides, topAt } from './placement-guides.js';
import { exchange, StackLayout, screenPoint, replyLevel } from './stack-rules.js';

const MAX_VOICES = 5;
const { clamp, smoothstep } = THREE.MathUtils;
const v = new THREE.Vector3(),
  tmp = new THREE.Vector3();
const q = new THREE.Quaternion();
const right = new THREE.Vector3(),
  up = new THREE.Vector3(),
  toward = new THREE.Vector3();
const face = new THREE.Quaternion();

export class SoundStack {
  constructor(stage) {
    this.stage = stage;
    this.blocks = stage.tower.blocks;
    this.camera = stage.camera;
    this.canvas = stage.canvas;
    this.ray = new THREE.Raycaster();
    this.picks = [];
    this.layout = new StackLayout(this.blocks);
    this.guides = new PlacementGuides(stage);
    this.focus = null;
    this.drag = null;
    this.hover = null;
    this.target = null;
    this.voices = [];
    this.time = 0;
    this.reduced = stage.reduced;
    this.audio = stage.visit?.audio ?? new FieldAudio();
    this.audio.onError = (b, error) => {
      if (this.stage.carrier) {
        this.audio.stop(b);
        this.stage.carrier.hint('Sound unavailable');
      } else if (this.stage.journey) {
        this.audio.stop(b);
        b.unavailable = true;
        this.stage.journey.soundError();
      } else this.mute(b);
      this.controls?.notice('Sound unavailable');
      console.warn('Unable to play recording', b.recording, error);
    };
    this.audio.archive = stage.archive;
    // Hit-test a vacated slot at its true depth, including when a neighbouring
    // layer can be seen through it. There is no separate drop surface in the UI.
    for (const b of this.blocks) {
      b.mesh.traverse((obj) => {
        if (obj.isMesh) this.picks.push(obj);
      });
    }
    this.socket = new THREE.Mesh(new THREE.BoxGeometry(3.21, 0.47, 0.985), this.blocks[0].mesh.material);
    this.bind();
  }

  point(e) {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      1 - ((e.clientY - r.top) / r.height) * 2
    );
  }

  pick(p, except = null) {
    this.ray.setFromCamera(p, this.camera);
    const hits = this.ray.intersectObjects(this.picks, false);
    const hit = hits.find(
      ({ object }) =>
        object.visible &&
        this.blocks[object.userData.id] !== except &&
        (!object.parent?.isMesh || object.parent.visible)
    );
    if (except) {
      const landing = topAt(this.layout, this.stage, p, this.drag.touch);
      if (landing) return { slot: landing, top: true };
      // Compare depths so a hole on the far side cannot steal a front hit.
      const holes = except.loose ? this.layout.holes : [...this.layout.holes, except.slot];
      let distance = hit?.distance ?? Infinity;
      let empty = null;
      for (const slot of holes) {
        this.socket.position.copy(slot.position);
        this.socket.quaternion.copy(slot.rotation);
        this.socket.updateMatrixWorld();
        const s = this.ray.intersectObject(this.socket, false)[0];
        if (s && s.distance < distance + 0.008) {
          empty = slot;
          distance = s.distance;
        }
      }
      if (empty) return { slot: empty };
    }
    return hit ? { block: this.blocks[hit.object.userData.id] } : null;
  }

  // Only expand the silhouette on a miss. A direct hit always wins, even
  // on a thin front edge with another course just underneath it.
  pickBlock(point, touch) {
    const exact = this.pick(point)?.block;
    if (exact || !touch) return exact;
    const { width, height } = this.stage;
    for (const [dx, dy] of [[0, 8], [0, -8], [8, 0], [-8, 0]]) {
      const nearby = this.pick(new THREE.Vector2(point.x + 2 * dx / width, point.y + 2 * dy / height));
      if (nearby) return nearby.block;
    }
  }

  bind() {
    const c = this.canvas;
    // A loose block may park over the type or a sample box. The visible
    // part of the block can still be grabbed through either overlay.
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (this.suspended) return;
        const overControl = e.target.closest?.('#question, .tile');
        if (e.target !== c && !overControl) return;
        if (e.button !== 0 || this.drag || !e.isPrimary) return;
        const touch = e.pointerType === 'touch';
        const p = this.point(e), b = this.pickBlock(p, touch && !overControl);
        if (overControl) {
          if (!b?.loose) return;
          e.stopPropagation();
          e.preventDefault();
        }
        // Commit a preview on release. Sliding onto a neighbouring course
        // or an interrupted touch must not overwrite the initial block.
        if (touch && this.controls?.current && !this.controls.tiles.drag) {
          c.setPointerCapture(e.pointerId);
          this.drag = { id: e.pointerId, touch, mix: true };
          this.hover = b;
          return;
        }
        if (this.controls?.beforePick(b)) return;
        c.setPointerCapture(e.pointerId);
        if (e.pointerType !== 'touch') this.stage.onPointerMove(p.x, p.y);
        this.drag = {
          id: e.pointerId,
          touch,
          b,
          start: p,
          p,
          distance: 0,
          wasOn: b?.active
        };
        if (!b) {
          this.stage.onPointerDown(p.x, p.y);
          return;
        }
        this.audio.unlock();
        this.focus = b;
        this.unpair(b);
        this.activate(b);
        c.style.cursor = 'grabbing';
      },
      true
    );
    // Listen across the whole window, including the question and sound boxes.
    window.addEventListener(
      'pointermove',
      (e) => {
        if (!this.suspended && e.isPrimary && e.pointerType !== 'touch' && !this.drag && !this.controls?.tiles.drag) {
          const p = this.point(e);
          this.stage.onPointerMove(p.x, p.y);
        }
      },
      { passive: true }
    );
    document.documentElement.addEventListener('pointerleave', () => this.stage.onPointerLeave());
    c.addEventListener('pointermove', (e) => {
      if (this.suspended || !e.isPrimary) return;
      const p = this.point(e);
      if (this.drag) {
        if (this.drag.id !== e.pointerId) return;
        if (this.drag.mix) this.hover = this.pickBlock(p, true);
        else this.track(p);
        return;
      }
      this.hover = this.pick(p)?.block;
      c.style.cursor = this.hover ? 'grab' : 'default';
    });
    c.addEventListener('pointerup', (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      if (d.mix) {
        this.controls.beforePick(this.pickBlock(this.point(e), true));
        this.finish();
        return;
      }
      // Some phones grant audio activation on touch release.
      if (d.b && d.touch && this.audio.ctx?.state !== 'running') this.audio.unlock();
      this.track(this.point(e));
      if (d.b) this.drop(d);
      this.finish();
    });
    for (const event of ['pointercancel', 'lostpointercapture']) {
      c.addEventListener(event, (e) => {
        if (this.drag?.id === e.pointerId) this.cancel();
      });
    }
    c.addEventListener('pointerleave', () => {
      if (!this.drag) {
        this.hover = null;
      }
    });
    c.addEventListener('dblclick', (e) => {
      if (this.suspended) return;
      if (!this.stage.touch && !this.controls?.busy && !this.pick(this.point(e))) this.reset();
    });
    window.addEventListener('keydown', (e) => {
      if (!this.suspended && e.key === 'Escape' && !this.controls?.cancel()) this.reset();
    });
    window.addEventListener('blur', () => {
      this.stage.onPointerLeave();
      this.controls?.tiles.cancel();
      this.cancel();
    });
    window.addEventListener('resize', () => {
      if (this.drag) this.cancel();
      this.controls?.tiles.cancel();
      for (const b of this.voices) {
        if (b.loose) b.loose.y = limitY(b.loose.y, this.stage.height, this.stage.phone);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.suspended) {
        this.controls?.cancel();
        this.cancel();
        this.silence();
      }
    });
  }

  track(p) {
    const d = this.drag;
    d.p = screenPoint(p);
    if (!d.b) return;
    const dx = ((p.x - d.start.x) * this.stage.width) / 2;
    const dy = ((p.y - d.start.y) * this.stage.height) / 2;
    d.distance = Math.hypot(dx, dy);
    d.pulled = d.distance >= clamp(Math.min(this.stage.width, this.stage.height) * 0.022, d.touch ? 12 : 8, 17);
    d.p.y = limitY(d.p.y, this.stage.height, this.stage.phone);
    this.target = d.pulled ? this.pick(d.p, d.b) : null;
    if (d.pulled) this.guides.show(this.layout.targets, this.target?.slot);
    else this.guides.hide();
  }

  finish() {
    const id = this.drag?.id;
    this.drag = this.target = this.hover = null;
    this.guides.hide();
    this.stage.onPointerUp();
    if (id != null && this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    this.canvas.style.cursor = 'default';
  }

  cancel() {
    const d = this.drag;
    if (d?.b && !d.wasOn) this.mute(d.b);
    this.finish();
  }

  unpair(b) {
    if (!b.partner) return;
    b.partner.partner = null;
    b.partner = null;
  }

  activate(b) {
    this.voices = this.voices.filter((v) => v !== b);
    if (this.voices.length >= MAX_VOICES) this.mute(this.voices[0]);
    this.voices.push(b);
    if (!b.active) {
      b.active = true;
      this.audio.start(b);
    }
  }

  stopVoice(b, immediate = false) {
    this.audio.stop(b, immediate);
    this.voices = this.voices.filter((v) => v !== b);
    this.unpair(b);
    b.active = false;
    b.seated = false;
    b.flight = 0;
  }

  mute(b) {
    this.stopVoice(b);
    this.layout.putBack(b);
  }

  silence() {
    for (const b of [...this.voices]) this.mute(b);
  }

  reset() {
    this.controls?.cancel();
    this.cancel();
    this.silence();
    this.focus = null;
    // Rebase a long climb before easing the pieces home. Otherwise the
    // camera and tower would race downward at different speeds.
    for (const block of this.blocks) block.mesh.position.y -= this.stage.climb;
    this.stage.climb = 0;
    this.layout.reset();
  }

  drop(d) {
    const { b, p } = d;
    if (!d.pulled) {
      // Placement keeps the sound playing. The first tap pulls it out,
      // and the next tap silences it in its current slot.
      if (d.wasOn && !b.seated) this.mute(b);
      b.seated = false;
      return;
    }
    const hit = this.target;
    if (!hit) {
      this.layout.float(b, p);
    } else if (hit.slot) {
      if (hit.slot === b.slot) this.mute(b);
      else this.layout.place(b, hit.slot);
    } else {
      const other = hit.block;
      this.unpair(other);
      exchange(b, other);
      this.activate(other);
      this.activate(b);
      other.seated = !other.loose;
      b.partner = other;
      other.partner = b;
      b.second = false;
      other.second = true;
      b.met = other.met = this.audio.ctx.currentTime;
      b.flight = other.flight = this.time + 0.55;
    }
    b.seated = b.active && !b.loose;
  }

  // A personal recording stays attached when the block changes places.
  install(b, take) {
    this.stopVoice(b, true);
    this.setLayers(b, nextLayers(b, take));
    this.focus = b;
    this.activate(b);
  }

  setLayers(b, layers) {
    b.layers = layers;
    b.state.uSplit.value = Number(layers.length===2);
    b.previousColor ??= new THREE.Color();
    b.nextColor ??= new THREE.Color();
    b.previousColor.set(b.layers[0].color);
    b.nextColor.set(b.layers.at(-1).color);
    if (!b.state.uLayered.value) {
      b.state.uPrevious.value.copy(b.previousColor);
      b.state.uNewest.value.copy(b.nextColor);
    }
  }

  // A free block stays under the pointer at any aspect ratio or tower height.
  floating(p) {
    const { camera } = this;
    const w = camera.right / camera.zoom,
      h = camera.top / camera.zoom;
    v.copy(camera.position)
      .addScaledVector(toward, -35.5)
      .addScaledVector(right, p.x * w)
      .addScaledVector(up, p.y * h);
    face.setFromEuler(new THREE.Euler(0.87, 0.27 * (p.x < 0 ? 1 : -1), -0.09 * p.x, 'YXZ'));
    q.copy(camera.quaternion).multiply(face);
    return Math.min(1.12, camera.right * 0.265) / camera.zoom;
  }

  update(dt, time) {
    this.time = time;
    const d = this.drag;
    const camera = this.camera;
    if (d?.pulled && (this.guides.width !== this.stage.width || this.guides.height !== this.stage.height)) {
      this.track(d.p);
    }
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    toward.setFromMatrixColumn(camera.matrixWorld, 2);
    const now = this.audio.ctx?.currentTime || 0;
    const k = 1 - Math.exp(-dt * 15);
    const tiles = this.controls?.tiles;
    const cube = (tiles?.drag?.moved ? tiles.drag.tile : this.controls?.current)?.preset;
    for (const b of this.blocks) {
      const held = d?.b === b;
      const over = this.target?.block === b || ((!d || d.mix) && this.hover === b);
      const point = held && d.pulled ? d.p : b.loose;
      let talk = 1;
      if (b.partner) {
        const age = now - b.met;
        if (age > 4.2) this.unpair(b);
        else talk = replyLevel(age, b.second);
      }
      const audible = this.audio.voices.get(b)?.tracks != null;
      const state = b.state;
      if (b.enchantment) {
        if (cube && matches(b, cube.file)) state.uMatch.value.set(cube.color).multiplyScalar(1.6);
        else state.uMatch.value.setScalar(0);
        if (state.uEnchant.value > 0 && state.uEnchant.value < 1)
          state.uEnchant.value = Math.min(1, state.uEnchant.value + dt * 1.4);
      }
      if (b.layers) {
        const fade = this.reduced ? 1 : 1 - Math.exp(-dt * 6);
        state.uLayered.value += (1 - state.uLayered.value) * fade;
        state.uPriorTint.value += ((b.layers[0].recording ? 0 : 1) - state.uPriorTint.value) * fade;
        state.uPrevious.value.lerp(b.previousColor, fade);
        state.uNewest.value.lerp(b.nextColor, fade);
      }
      state.uPlay.value += ((audible ? 1 : 0) - state.uPlay.value) * k;
      state.uHit.value += ((held || over ? 1 : 0) - state.uHit.value) * k;
      state.uLevel.value += (b.level - state.uLevel.value) * k;
      b.edges.material.opacity = 0.18 + state.uHit.value * 0.68 + state.uLevel.value * 0.14;

      let scale = 1;
      const snap = held && this.target?.slot;
      const pose = snap || b.slot;
      if (point && !snap) {
        scale = this.floating(point);
        if (held && d.touch) {
          const lift = Math.min(44, this.stage.height * 0.075) * smoothstep(d.distance, 12, 64);
          v.addScaledVector(up, (lift * 2 * camera.top) / (camera.zoom * this.stage.height));
        }
        if (held && !b.loose) {
          const { position, rotation, axis } = pose;
          const mix = smoothstep(d.distance, 10, Math.min(95, this.stage.height * 0.11));
          const travel = Math.min(1.5, (d.distance * 14) / this.stage.height);
          tmp.copy(position).addScaledVector(axis, travel);
          v.lerp(tmp, 1 - mix);
          q.slerp(rotation, 1 - mix);
          scale = 1 + (scale - 1) * mix;
        }
        if (b.partner && !this.reduced) v.addScaledVector(up, 0.095 * (talk - 0.55));
        v.addScaledVector(toward, held ? 1 : b.id * 0.002);
      } else {
        const { position, rotation, axis } = pose;
        v.copy(position);
        q.copy(rotation);
        if (!snap) {
          const slide = held ? 0.28 : over ? (d ? 0.31 : 0.12) : 0;
          const offset = b.active && !b.seated ? 0.24 + 0.13 * talk + 0.055 * b.level : 0;
          v.addScaledVector(axis, Math.max(slide, offset));
          if (b.flight > time && !this.reduced) {
            const arc = Math.sin(((b.flight - time) * Math.PI) / 0.55);
            v.addScaledVector(axis, 0.89 * arc).addScaledVector(toward, 1.65 * arc);
          }
        }
      }
      const response = this.reduced ? 1 : held ? 1 - Math.exp(-dt * 35) : k;
      b.mesh.position.lerp(v, response);
      b.mesh.quaternion.slerp(q, response);
      b.mesh.scale.setScalar(b.mesh.scale.x + (scale - b.mesh.scale.x) * response);
      if (b.roof) b.roof.visible = !snap && (!!point || (!d?.pulled && b.slot.layer === this.layout.top));
      if (b.active) {
        // Sample the visible position, even during a swap, lift or return.
        const pan = tmp.copy(b.mesh.position).project(camera).x;
        const y = !snap && point ? soundY(point.y, this.stage.height, this.stage.phone) : 0;
        this.audio.position(b, pan, y, talk * (d?.b && !held ? 0.56 : 1));
      }
    }
    this.controls?.update(dt, time);
  }
}
