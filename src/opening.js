import * as THREE from 'three';
import { currentListener, rememberPattern } from './account.js';
import { cycle, FINISHES, loadBox, loadFinish, PLAYER_SLOT, reserveSlot } from './echo-box.js';
import { OpeningSounds } from './opening-sounds.js';
import { PreviewGlow } from './preview-glow.js';
import { editorFrame } from './framing.js';
import { TileEditor } from './tile-editor.js';
import { matchCamera, previewPose } from './film-camera.js';
export { previewWidth } from './framing.js';
import { FinishWipe, releaseMaps } from './finish-wipe.js';

const { lerp, smootherstep } = THREE.MathUtils;
const turn = new THREE.Quaternion();
const angles = new THREE.Euler();
const up = new THREE.Vector3();
const right = new THREE.Vector3();
const start = new THREE.Vector3();
const rest = new THREE.Vector3(1, 1, 1);
const DURATION = 2.85;
const approach = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.25, 0.5, 0, 'YXZ'));

// A short hold between alignment and sliding makes the empty lane legible.
export function insertionAt(t) {
  return {
    align: smootherstep(t, 0, 0.31),
    rise: smootherstep(t, 0.09, 0.38),
    slide: smootherstep(t, 0.49, 0.77),
    pullBack: smootherstep(t, 0.68, 1),
    projection: smootherstep(t, 0.8, 1)
  };
}

// Follow elapsed time, but show the open slot and the sliding block for
// at least one frame each if a throttled display skips over either phase.
export function insertionProgress(previous, seconds) {
  const next = Math.min(1, seconds / DURATION);
  if (previous < 0.37 && next > 0.46) return 0.43;
  if (previous <= 0.49 && next > 0.71) return 0.62;
  return next;
}

export class Opening {
  constructor(stage) {
    this.stage = stage;
    this.panel = document.getElementById('opening');
    this.status = document.getElementById('pattern-name');
    this.playButton = document.getElementById('play');
    this.description = stage.canvas.getAttribute('aria-label');
    this.input = new AbortController();
    this.index = 0;
    this.angle = new THREE.Quaternion();
  }

  async init() {
    // One missing asset should never leave the installation at the loader.
    // Every film closes on tile 22. Restore the listener's design only
    // after the matched silhouette has turned to face the editor.
    for (let index = 0; index < FINISHES.length; index++) {
      try {
        this.box = await loadBox(index, this.stage.tower);
        break;
      } catch (error) {
        console.warn('Unavailable tile pattern', FINISHES[index][0], error);
      }
    }
    if (!this.box) return false;
    this.sounds = new OpeningSounds();
    this.glow = new PreviewGlow(this.stage);
    this.wipe = new FinishWipe(this.box, this.stage.gradePass.uniforms.uPearl);
    this.stage.scene.add(this.box.root);
    this.index = this.box.index;
    this.announce();
    this.stage.gradePass.uniforms.uOpen.value = 0;
    this.stage.gradePass.uniforms.uShowcase.value = 1;
    this.stage.tower.group.visible = false;
    this.stage.canvas.setAttribute(
      'aria-label',
      'Swipe to change pattern. Tap the tile or a color to edit.'
    );
    return true;
  }

  activate() {
    const saved = currentListener();
    this.editor = new TileEditor(this, saved?.colors);
    this.panel.hidden = false;
    this.bind();
    if (Number.isInteger(saved?.pattern) && FINISHES[saved.pattern] && saved.pattern !== this.index) {
      this.choose(saved.pattern - this.index, true);
    }
  }

  bind() {
    const { signal } = this.input;
    const canvas = this.stage.canvas;
    let swipe;
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button) return;
      swipe = { x: e.clientX, y: e.clientY, id: e.pointerId };
      canvas.setPointerCapture(e.pointerId);
    }, { signal });
    canvas.addEventListener('lostpointercapture', (e) => {
      if (swipe?.id === e.pointerId) swipe = null;
    }, { signal });
    canvas.addEventListener('pointerup', (e) => {
      if (swipe?.id !== e.pointerId) return;
      const dx = e.clientX - swipe.x;
      const dy = e.clientY - swipe.y;
      swipe = null;
      if (Math.abs(dx) > Math.max(32, Math.abs(dy) * 1.4)) this.choose(dx < 0 ? 1 : -1);
      else if (Math.hypot(dx, dy) < 12) this.editor.pick(e.clientX, e.clientY);
    }, { signal });
    document.getElementById('pattern-back').addEventListener('click', () => this.choose(-1), { signal });
    document.getElementById('pattern-next').addEventListener('click', () => this.choose(1), { signal });
    this.playButton.addEventListener('click', () => this.begin(), { signal });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.altKey || e.metaKey || e.ctrlKey || document.querySelector('dialog[open]')) return;
        if (this.editor.before) {
          if (e.key === 'Escape') this.editor.finish(false);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          this.choose(e.key === 'ArrowLeft' ? -1 : 1);
        } else if ((e.key === 'Enter' || e.key === ' ') && !e.target.closest?.('button')) {
          e.preventDefault();
          if (!e.repeat) this.begin();
        }
      },
      { signal }
    );
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.isPrimary && e.pointerType !== 'touch') {
          const { width, height } = this.stage;
          this.stage.onPointerMove((2 * e.clientX) / width - 1, 1 - (2 * e.clientY) / height);
        }
      },
      { passive: true, signal }
    );
    document.documentElement.addEventListener('pointerleave', () => this.stage.onPointerLeave(), { signal });
  }

  announce() {
    const { index } = this.box;
    this.status.textContent = 'Pattern ' + (index + 1) + ' of ' + FINISHES.length;
    this.editor?.sync();
  }

  async choose(step, restoring = false) {
    if (!step || this.queued || this.player || this.editor.before) return;
    if (!restoring) this.sounds.unlock();
    this.index = cycle(this.index, step);
    if (this.loading) return;
    this.loading = true;
    this.panel.setAttribute('aria-busy', 'true');
    for (const id of ['restore', 'dice', 'colors']) document.getElementById(id).inert = true;
    this.playButton.setAttribute('aria-busy', 'true');
    // Keep the previous finish on screen. Coalesce repeated inputs and
    // never allow a slow response to replace the user's final selection.
    while (this.index !== this.box.index) {
      const target = this.index;
      try {
        const finish = await loadFinish(target, this.stage.tower);
        if (this.index !== target) {
          releaseMaps(finish);
          continue;
        }
        this.editor.prepare(finish);
        this.wipe.start(finish);
        if (!restoring) this.sounds.play('glaze');
        if (this.stage.reduced) this.wipe.commit();
        else {
          this.lastPaint = performance.now();
          await new Promise((resolve) => {
            this.painted = resolve;
          });
        }
        this.announce();
      } catch (error) {
        console.warn('Unavailable tile pattern', FINISHES[target][0], error);
        if (target === this.index) {
          this.index = this.box.index;
          this.queued = false;
          this.status.textContent = 'Pattern unavailable. Previous pattern kept.';
        }
      }
    }
    this.loading = false;
    this.panel.removeAttribute('aria-busy');
    for (const id of ['restore', 'dice', 'colors']) document.getElementById(id).inert = false;
    this.playButton.removeAttribute('aria-busy');
    if (this.queued) this.begin();
  }

  begin() {
    if (this.player) return;
    if (this.loading) {
      this.queued = true;
      return;
    }
    this.sounds.unlock();
    if (!this.stage.reduced) this.sounds.play('slide', 0.42);
    this.input.abort();
    rememberPattern(this.box.index, this.editor.colors);
    this.stage.finish = { index: this.box.index, tile: this.box.tile, colors: [...this.editor.colors] };
    this.panel.inert = true;
    this.stage.onPointerLeave();
    this.player = this.stage.tower.blocks[PLAYER_SLOT];
    // Reuse the exact edges of the missing block to mark its empty space.
    this.gap = new THREE.LineSegments(
      this.player.edges.geometry,
      new THREE.LineDashedMaterial({
        color: 0xffe3a6,
        dashSize: 0.064,
        gapSize: 0.052,
        transparent: true,
        depthWrite: false
      })
    );
    this.gap.computeLineDistances();
    this.gap.position.copy(this.player.home.position);
    this.gap.quaternion.copy(this.player.home.rotation);
    this.stage.tower.group.add(this.gap);
    this.travel = this.player.length + 1.15;
    this.startedAt = performance.now();
    this.progress = 0;
  }

  update(shot = null) {
    const { stage, box } = this;
    const { camera, smoothPointer, reduced } = stage;
    const frame = editorFrame(stage.width, stage.height);
    const width = shot?.width ?? frame.width;

    let progress = 0;
    if (!this.player) {
      if (this.wipe.target) {
        const now = performance.now();
        const dt = (now - this.lastPaint) / 1000;
        this.lastPaint = now;
        if (this.wipe.advance(dt, this.index !== this.wipe.target.index)) {
          this.painted();
          this.painted = null;
        }
      }
      const time = stage.driftTime;
      this.bob = 1 - frame.y * 2 + (this.editor?.before ? 0 : .009 * Math.sin(time * 1.38));
      this.angle.setFromEuler(
        angles.set(
          .89 + .025 * Math.sin(time * .87) - smoothPointer.y * .08,
          -smoothPointer.x * .12,
          0,
          'ZXY'
        )
      );
    } else {
      const seconds = (performance.now() - this.startedAt) / 1000;
      progress = reduced ? 1 : insertionProgress(this.progress, seconds);
      this.progress = progress;
    }

    const { align, rise, slide, pullBack, projection } = insertionAt(progress);
    const mesh = box.root;
    // Fade the studio lighting before the tower rises into view. Slot
    // reservation also replaces the preview shader with the audio glaze.
    if (this.glow?.update(progress) === 0) {
      reserveSlot(stage.tower, box);
      stage.tower.group.visible = true;
      this.glow = null;
    }
    if (this.player) {
      this.sounds.follow(slide);
      this.frameSlot(align * (1 - pullBack), rise);
      this.gap.material.opacity = 0.94 * smootherstep(rise, 0.74, 1) * (1 - smootherstep(slide, 0.02, 0.54));
      stage.gradePass.uniforms.uOpen.value = projection;
      stage.gradePass.uniforms.uShowcase.value = 1 - smootherstep(progress, 0.38, 1);
      const { position, rotation, axis } = this.player.home;
      mesh.position.copy(position).addScaledVector(axis, this.travel * (1 - slide));
      mesh.quaternion.copy(rotation);
    }
    const length = (width * 2 * camera.right) / (stage.width * camera.zoom);
    if (align < 1) {
      const lock = shot ? 1 - shot.release : 0;
      if (lock > 0) matchCamera(camera, length, lock, shot.follow);
      previewPose(camera, length, this.bob, this.angle, lock, start, turn, shot?.follow, 2 * frame.x - 1);
      mesh.position.lerp(start, 1 - align);
      mesh.quaternion.slerp(turn, 1 - align);
    }
    mesh.scale.copy(box.previewScale).multiplyScalar(length).lerp(rest, align);
    if (progress < 1) return false;
    this.gap.removeFromParent();
    this.gap.material.dispose();
    stage.tower.group.add(mesh);
    mesh.add(this.player.edges);
    stage.canvas.setAttribute('aria-label', this.description);
    this.panel.remove();
    return true;
  }

  frameSlot(close, rise) {
    const { stage, player } = this;
    const { camera, tower } = stage;
    const { position, axis } = player.home;
    // Lower the view as the tower rises so the opening can be seen face on.
    // Frame both ends of the slide even in portrait. The game supplies a
    // fresh, unmodified camera each frame, so no offset accumulates.
    const zoom = Math.min((2 * camera.right) / 8.6, (2 * camera.top) / 6.5);
    camera.zoom = lerp(1, zoom, close);
    const distance = camera.position.distanceTo(stage.aim);
    camera.quaternion.slerp(approach, close);
    camera.position.copy(stage.aim);
    camera.translateZ(distance);
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const mid = start
      .copy(position)
      .sub(stage.aim)
      .addScaledVector(axis, this.travel / 2);
    camera.translateX(mid.dot(right) * close);
    camera.translateY(mid.dot(up) * close);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    tower.group.position.y = -(1 - rise) * ((camera.top / camera.zoom) * 1.25 + 5);
  }
}
