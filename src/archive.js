import * as THREE from 'three';
import { currentListener } from './account.js';
import { CAPACITY, pastSound, rotate, sourceKey, unusedTakes } from './rotation.js';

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
    this.history = [];
    this.recent = [];
    this.activity = {};
    this.revision = 0;
    this.round = 0;
    this.writer = Promise.resolve();
  }

  async open() {
    if (!this.owner) return;
    try {
      this.db = await openDatabase();
      const project = await read(this.db, 'projects', this.owner);
      if (project) {
        this.takes = project.takes;
        this.saved = project.saved;
        this.carrier = project.carrier;
        this.mixes = project.mixes;
        this.history = project.history || [];
        this.recent = project.recent || [];
        this.round = project.round || 0;
        this.revision = project.revision || 0;
      }
      this.activity = JSON.parse(localStorage.getItem('sonic.listens.'+this.owner) || '{}');
    } catch (error) {
      this.db = null;
      console.warn('Unable to open recordings', error);
    }
  }

  restore(play) {
    const board=this.carrier ?? this.saved;
    restoreBoard(play.layout, board);
    for (const b of play.blocks) {
      const layers = this.mixes ? this.mixes[b.id] : board?.blocks[b.id]?.layers;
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

  heard(block, edited = false) {
    const old = this.activity[block.id];
    const now = Date.now();
    if (!edited && now-(old?.last || 0)<2000) return;
    this.activity[block.id] = { last: now, plays: edited ? 0 : (old?.plays || 0)+1 };
    if (!this.owner) return;
    try { localStorage.setItem('sonic.listens.'+this.owner,JSON.stringify(this.activity)); }
    catch { /* Listening history is optional. */ }
  }

  write(play, palace = false, change = {}) {
    const task = this.writer.then(()=>this.commit(play,palace,change));
    this.writer = task.catch(()=>{});
    return task;
  }

  async commit(play, palace, { block, next, remove, arrival = false, assemble = false }) {
    if (this.owner && (!this.db || this.owner !== currentListener()?.salt)) throw Error('No local profile');
    const mixes = play.blocks.map(mixOf);
    const saved = palace ? snapshot(play) : this.saved;
    const carrier = assemble ? snapshot(play) : this.carrier;
    const pending = [...this.pending];
    let history = this.history;
    let recent = this.recent;
    if (block) {
      history = rotate(history, pastSound(block), remove);
      mixes[block.id] = mixOf({layers:next});
      if (arrival) {
        const key = sourceKey(next[0]);
        recent = [key, ...recent.filter(k=>k!==key)].slice(0,74);
      }
    } else if (remove) {
      if (history.length<CAPACITY || !history.includes(remove)) throw Error('Archive changed');
      history = history.filter(item=>item!==remove);
    }
    const discarded = unusedTakes(remove,mixes,history,saved,carrier);
    const takes = this.takes.filter(t=>!discarded.includes(t.id));
    const round = this.round + Number(arrival);
    const revision = this.revision + 1;
    // IndexedDB serializes writes across both stores. A snapshot never
    // references a clip whose transaction was aborted (e.g. disk full).
    if (this.owner) await new Promise((resolve, reject) => {
      const tx = this.db.transaction(['projects', 'takes'], 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error('Save failed'));
      const projects = tx.objectStore('projects');
      const request = projects.get(this.owner);
      request.onsuccess = () => {
        try {
          if ((request.result?.revision || 0)!==this.revision) throw Error('Another tab saved. Reload.');
          const audio = tx.objectStore('takes');
          for (const [id, clip] of pending) audio.put(clip, [this.owner, id]);
          for (const id of discarded) audio.delete([this.owner,id]);
          projects.put({ mixes, takes, saved, carrier, history, recent, round, revision }, this.owner);
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    });
    if (this.owner) for (const [id] of pending) this.pending.delete(id);
    for (const id of discarded) {
      this.pending.delete(id);
      play.audio.cache.delete(id);
    }
    if (discarded.length) this.takes = this.takes.filter(t=>!discarded.includes(t.id));
    this.revision = revision;
    this.round = round;
    this.recent = recent;
    if (block || remove) this.history = history;
    if (block) {
      play.stopVoice(block,true);
      play.setLayers(block,next);
      this.heard(block,true);
    }
    // Active sources own their buffers. Don't pin an extra 15 seconds of
    // decoded audio per layer in a full tower on a phone.
    for (const b of play.blocks) {
      for (const layer of b.layers ?? []) {
        if (layer.takeId && !this.pending.has(layer.takeId)) delete layer.local;
      }
    }
    this.saved = saved;
    this.mixes = mixes;
    this.carrier = carrier;
    return assemble ? carrier : saved;
  }
}
