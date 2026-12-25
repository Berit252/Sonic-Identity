import * as THREE from 'three';
import { currentListener } from './account.js';

// The archive contains only data. GPU resources and AudioNodes stay in this page.
function mixOf(block) {
  return block.layers?.map(({ recording, file, takeId, label, color }) =>
    ({ recording, file, takeId, label, color })) ?? null;
}

export function snapshot(play) {
  return {
    version: 1, time: Date.now(), finish: structuredClone(play.stage.finish),
    rows: play.layout.rows.map(row => row.map(s => ({
      layer: s.layer, slot: s.slot, position: s.position.toArray(),
      rotation: s.rotation.toArray(), axis: s.axis.toArray()
    }))),
    blocks: play.blocks.map(b => ({
      id: b.id, recording: b.recording, slot: b.slot?.id ?? null,
      loose: b.loose?.toArray() ?? null, layers: mixOf(b),
      design: structuredClone(b.mesh.userData.design)
    }))
  };
}

export function restoreBoard(layout, saved) {
  if (!saved || saved.version !== 1 || saved.blocks.length !== layout.blocks.length) return;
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
  layout.rows = rows;
  for (const item of saved.blocks) {
    const b = layout.blocks[item.id];
    b.slot = slots.get(item.slot) ?? null;
    b.loose = item.loose && new THREE.Vector2().fromArray(item.loose);
    if (!b.loose) {
      b.mesh.position.copy(b.slot.position);
      b.mesh.quaternion.copy(b.slot.rotation);
    }
  }
  layout.refresh();
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sonic.studio', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('projects');
      request.result.createObjectStore('takes');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('Storage unavailable'));
  });
}

function read(db, store, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction(store).objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class TowerArchive {
  constructor() {
    this.owner = currentListener()?.salt;
    this.takes = [];
    this.pending = new Map();
  }

  async open() {
    if (!this.owner) return;
    try {
      this.db = await openDatabase();
      const project = await read(this.db, 'projects', this.owner);
      if (project) {
        this.takes = project.takes;
        this.saved = project.saved;
        this.mixes = project.mixes;
      }
    } catch (error) {
      this.db = null;
      console.warn('Unable to open recordings', error);
    }
  }

  restore(play) {
    restoreBoard(play.layout, this.saved);
    for (const b of play.blocks) {
      const layers = this.mixes?.[b.id] ?? this.saved?.blocks[b.id]?.layers;
      if (layers) play.setLayers(b, layers);
    }
  }

  capture(block, take) {
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    const buffer = take.local;
    this.takes.unshift({ id, block: block.id, at: Date.now(), seconds: buffer.duration });
    // Preserve the exact normalized samples the player heard, even after
    // subsequent mixes have displaced this take from the two active layers.
    this.pending.set(id, { rate: buffer.sampleRate, samples: buffer.getChannelData(0).slice() });
    return { ...take, takeId: id };
  }

  async recording(id, ctx) {
    const stored = this.pending.get(id) ?? await read(this.db, 'takes', [this.owner, id]);
    if (!stored) throw Error('Missing recording');
    const buffer = ctx.createBuffer(1, stored.samples.length, stored.rate);
    buffer.copyToChannel(stored.samples, 0);
    return buffer;
  }

  async write(play, palace = false) {
    if (!this.db || !this.owner || this.owner !== currentListener()?.salt) throw Error('No local profile');
    const mixes = play.blocks.map(mixOf);
    const saved = palace ? snapshot(play) : this.saved;
    const pending = [...this.pending];
    // IndexedDB serializes writes across both stores. A snapshot never
    // references a clip whose transaction was aborted (e.g. disk full).
    await new Promise((resolve, reject) => {
      const tx = this.db.transaction(['projects', 'takes'], 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('Save failed'));
      try {
        for (const [id, clip] of pending) tx.objectStore('takes').put(clip, [this.owner, id]);
        tx.objectStore('projects').put({ mixes, takes: this.takes, saved }, this.owner);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
    for (const [id] of pending) this.pending.delete(id);
    // Active sources own their buffers. Don't pin an extra 15 seconds of
    // decoded audio per layer in a full tower on a phone.
    for (const b of play.blocks) {
      for (const layer of b.layers ?? []) {
        if (layer.takeId && !this.pending.has(layer.takeId)) delete layer.local;
      }
    }
    this.saved = saved;
    this.mixes = mixes;
    return saved;
  }
}
