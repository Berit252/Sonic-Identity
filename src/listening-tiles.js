import * as THREE from 'three';
import { listeningTile } from './block-tower.js';
import { presetDeck } from './layers.js';
import { phoneLayout, phoneSamples } from './mobile-layout.js';

// Downsample the actual take into an envelope. The highlighted part follows
// the preview's audio clock. Changing a file changes the waveform too.
function envelope(buffer) {
  const samples = buffer.getChannelData(0);
  const step = Math.floor(samples.length / 48);
  const peaks = [];
  for (let i = 0; i < 48; i++) {
    let sum = 0;
    for (let j = i * step; j < (i + 1) * step; j++) sum += samples[j] ** 2;
    peaks.push(Math.sqrt(sum / step));
  }
  const peak = Math.max(...peaks, 0.0001);
  return peaks.map((p) => Math.round(2 + (35 * p) / peak));
}

function drawWave(tile, played) {
  const { wave, heights, preset } = tile;
  if (!heights || played === tile.played) return;
  tile.played = played;
  const c = wave.getContext('2d');
  c.clearRect(0, 0, 288, 40);
  heights.forEach((h, i) => {
    c.fillStyle = i < played ? preset.color : '#bab9b5';
    c.fillRect(i * 6, 20 - Math.round(h / 2), 3, h);
  });
}

// Screen-space anchors keep legible gaps around the tower and the question.
// The last two numbers are the relative size and distance from the lens.
export function floatingPlaces(width, height, portrait, top, bottom) {
  if (portrait) return phoneSamples(width, phoneLayout(width, top, bottom));
  const unit = Math.min(width * 0.089, height * 0.129, 133);
  const anchors = [
    [0.226, 0.16, 0.94, 38.7],
    [0.868, 0.318, 1.05, 34.3],
    [0.708, 0.13, 0.74, 32.1],
    [0.794, 0.838, 0.83, 38],
    [0.257, 0.835, 1.09, 35.1],
    [0.859, 0.603, 0.98, 39.7]
  ];
  return anchors.map(([x, y, k, depth], i) => {
    const size = Math.max(36, unit * k);
    let cy = height * y;
    if (i === 0) cy = Math.min(cy, top - 0.72 * size);
    if (i === 4) cy = Math.max(cy, bottom + 0.79 * size);
    return {
      x: width * x,
      y: THREE.MathUtils.clamp(cy, 0.72 * size, height - 0.8 * size),
      size,
      depth
    };
  });
}

export class ListeningTiles {
  constructor(desk) {
    this.desk = desk;
    this.play = desk.play;
    this.root = document.querySelector('#tiles');
    this.guide = document.querySelector('.guide');
    this.intro = document.querySelector('.intro');
    this.inputs = document.querySelector('.inputs');
    this.cache = new Map();
    this.draw = presetDeck();
    this.rotation = new THREE.Quaternion();
    this.angle = new THREE.Euler();
    this.deal();
    this.sizer = new ResizeObserver(() => this.measure());
    this.sizer.observe(this.guide);
    this.sizer.observe(this.intro);
    this.sizer.observe(this.inputs);
    window.addEventListener('resize', () => this.measure());
    document.fonts.ready.then(() => this.measure());
  }

  deal(selection = null) {
    const group = this.play.stage.tower.group;
    const first = !this.items;
    for (const item of this.items ?? []) group.remove(item.mesh);
    this.items = (selection ?? this.draw(this.items?.map(item=>item.preset))).map((preset) => {
      // Reuse the original mesh, waveform and decoded take on later appearances.
      if (!this.cache.has(preset)) this.cache.set(preset, this.add(preset));
      const tile = this.cache.get(preset);
      group.add(tile.mesh);
      tile.reveal = this.play.reduced ? 1 : 0;
      return tile;
    });
    this.root.replaceChildren(...this.items.map((tile) => tile.button));
    this.measure();
    if (!first && !this.play.reduced) {
      this.desk.refreshButton
        .querySelector('svg')
        .animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
          duration: 510,
          easing: 'ease-out'
        });
    }
  }

  measure() {
    const guide = this.guide.getBoundingClientRect();
    const { width, height, phone } = this.play.stage;
    this.questionBox = this.desk.question.getBoundingClientRect();
    const places = phone ? phoneSamples(width, phone) : floatingPlaces(width, height, false, guide.top, guide.bottom);
    for (const [i, tile] of this.items.entries()) {
      tile.place = places[i];
      const size = Math.max(44, phone ? phone.pitch * 0.91 : places[i].size * 1.05);
      tile.button.style.width = tile.button.style.height = size + 'px';
    }
  }

  add(preset) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tile';
    button.style.setProperty('--accent', preset.color);
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-label', 'Preview ' + preset.label);
    button.innerHTML = '<canvas class="wave" width="288" height="40" aria-hidden="true"></canvas>';
    const tile = {
      ...listeningTile(preset),
      preset,
      button,
      wave: button.querySelector('.wave'),
      phase: preset.tile * 2.39996,
      rotation: ((preset.tile % 7) - 3) * 0.31,
      focus: 0
    };
    button.disabled = true;
    tile.ready = this.play.audio
      .load(preset)
      .then((local) => {
        tile.take = { ...preset, local };
        tile.heights = envelope(local);
        drawWave(tile, 0);
        button.disabled = !!this.desk.busy;
      })
      .catch((error) => {
        button.setAttribute('aria-label', preset.label + ' unavailable');
        button.classList.add('unavailable');
        console.warn('Could not decode preset', preset.file, error);
      });

    button.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || this.desk.busy || this.play.drag || this.drag) return;
      this.play.audio.unlock();
      this.drag = { tile, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      if (!d.moved && Math.hypot(d.x - e.clientX, d.y - e.clientY) < (d.touch ? 11 : 7)) return;
      if (!d.moved) this.desk.clearPreview();
      d.moved = true;
      d.point = this.play.point(e);
      this.play.hover = this.play.pickBlock(d.point, d.touch);
    });
    button.addEventListener('pointerup', (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      this.play.hover = null;
      if (this.desk.busy) return;
      if (d.touch && this.play.audio.ctx?.state !== 'running') this.play.audio.unlock();
      if (!d.moved) this.desk.preview(tile);
      else {
        const target = this.play.pickBlock(this.play.point(e), d.touch);
        if (target) this.desk.attach(target, tile.take);
        else this.desk.notice('Drop on a block');
      }
    });
    button.addEventListener('click', (e) => {
      if (e.detail === 0 && !this.desk.busy) {
        this.play.audio.unlock();
        this.desk.preview(tile);
      }
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, (e) => {
        if (this.drag?.id === e.pointerId) this.cancel();
      });
    }
    return tile;
  }

  // A library selection stays available for the second enchantment.
  async bring(preset) {
    if (!this.cache.has(preset)) this.cache.set(preset, this.add(preset));
    const tile = this.cache.get(preset);
    await tile.ready;
    if (!tile.take) {
      this.cache.delete(preset);
      throw Error('Sound unavailable');
    }
    if (!this.items.includes(tile)) {
      this.deal([preset, ...this.items.slice(0,-1).map(item=>item.preset)]);
    }
    return tile;
  }

  cancel() {
    if (this.drag) this.play.hover = null;
    this.drag = null;
  }

  update(dt, time) {
    const { camera, width, height, portrait } = this.play.stage;
    const pixel = (camera.right * 2) / (width * camera.zoom);
    const still = this.play.reduced;
    const free = this.play.voices
      .filter((b) => b.loose || (this.play.drag?.b === b && this.play.drag.pulled))
      .map((b) => {
        const pos = b.mesh.position.clone().project(camera);
        return {
          x: ((1 + pos.x) * width) / 2,
          y: ((1 - pos.y) * height) / 2,
          w: (b.length * b.mesh.scale.x * 0.5) / pixel,
          h: (0.6 * b.mesh.scale.x) / pixel
        };
      });
    const overlaps = (x, y, w, h) =>
      free.some((b) => Math.abs(x - b.x) < w + b.w && Math.abs(y - b.y) < h + b.h);
    const rect = this.questionBox;
    this.desk.question.classList.toggle(
      'covered',
      overlaps(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width * 0.38, rect.height * 0.43)
    );
    for (const [i, tile] of this.items.entries()) {
      const { mesh, state, button, place } = tile;
      const held = this.drag?.tile === tile && this.drag.moved;
      const armed = this.desk.current === tile;
      const active = armed || held || button.matches(this.play.stage.touch ? ':focus-visible' : ':hover,:focus-visible');
      const playing = armed && this.play.audio.preview;
      const progress = playing
        ? (this.play.audio.ctx.currentTime - tile.start) / tile.take.local.duration
        : 0;
      drawWave(tile, Math.min(48, Math.floor(progress * 48)));

      // Slow the drift under the pointer, keeping the button centered on the mesh.
      const step = still ? 0 : dt * (active ? 0.12 : 1);
      tile.phase += step * (0.43 + 0.047 * i);
      tile.rotation += step * (i % 2 ? -1 : 1) * (0.27 + 0.048 * i);
      tile.focus += (Number(active) - tile.focus) * (still ? 1 : 1 - Math.exp(-9 * dt));
      tile.reveal = Math.min(1, tile.reveal + dt * 2.5);
      const rise = 1 - (1 - tile.reveal) ** 3;
      const phase = tile.phase;
      // Let the glaze and rotation move, keeping each finger target fixed.
      const drift = still || portrait || this.play.stage.touch ? 0 : place.size * 0.15;
      const cx = place.x + drift * Math.cos(phase);
      const cy = place.y + drift * 1.13 * Math.sin(phase * 1.39);
      button.style.transform = 'translate3d(' + cx + 'px,' + cy + 'px,0) translate(-50%,-50%)';
      const x = held ? this.drag.point.x : (cx * 2) / width - 1;
      const y = held ? this.drag.point.y + (this.drag.touch ? 92 : 42) / height : 1 - (cy * 2) / height;
      // Let a free block pass in front without pushing the preset off its anchor.
      const covered = overlaps(cx, cy, place.size * 0.46, place.size * 0.46);
      const distance = held
        ? 32.5
        : covered
          ? 40
          : THREE.MathUtils.lerp(place.depth + 0.95 * Math.cos(phase), 38.7, tile.focus);
      const z = ((distance - camera.near) * 2) / (camera.far - camera.near) - 1;
      mesh.position.set(x, y, z).unproject(camera);
      // Spin about the local vertical. Each box has its own tilt, speed and phase.
      this.angle.set(
        0.52 + 0.16 * Math.cos(phase * 0.71) + tile.focus * 0.14,
        tile.rotation + (1 - rise) * 1.55,
        0.22 * Math.sin(phase * 0.92) + (i % 2 ? -0.06 : 0.08),
        'ZXY'
      );
      mesh.quaternion.copy(camera.quaternion).multiply(this.rotation.setFromEuler(this.angle));
      mesh.scale.setScalar(place.size * pixel * rise * (held ? 0.46 : 0.664 + 0.082 * tile.focus));
      state.uHit.value = tile.focus;
      state.uLevel.value = playing ? 0.45 + (still ? 0 : 0.34 * Math.sin(6 * time)) : 0;
    }
  }
}
