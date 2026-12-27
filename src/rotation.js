import { original, PRESETS, ORIGINAL_COLOR } from './layers.js';
import { RECORDINGS } from './recordings.js';

export const CAPACITY = 100;
// The six displayed cubes are views of the library. Only the library and
// individual stored layers need slots, including both sounds in a mix.
export function archiveSize(history) {
  return history.reduce((count, entry) => count + entry.layers.length, PRESETS.length);
}

export function canStore(history, layers, remove = null) {
  return archiveSize(history) + layers.length - (remove?.layers.length ?? 0) <= CAPACITY;
}
export const sourceKey = s => s.takeId || s.file || s.recording;
export const labelOf = s => s.recording ? s.recording.replaceAll('-', ' ').replace(/^./, c=>c.toUpperCase()) : s.label;
export const titleOf = layers => layers.map(labelOf).join(' + ');

export function sources(b) {
  return (b.layers || [original(b)]).map(({recording, file, takeId, label, color}) =>
    ({recording, file, takeId, label, color}));
}

export function priority(block) {
  if (block.layers?.some(layer=>layer.takeId)) return 3;
  if (block.layers?.length > 1) return 2;
  if (block.layers && block.layers[0].recording!==block.recording) return 1;
  return 0;
}

// A move keeps the same block ID. Within a tier prefer the longest silence,
// then the fewest listens. The first tie lands on a visible long face.
export function candidates(blocks, history, activity, playerId) {
  const pool = blocks.filter(b=>b.id!==playerId);
  const recent = new Set(history.slice(0,3).map(item=>item.block));
  const order = b => {
    const stat = activity[b.id];
    return [priority(b), Number(recent.has(b.id)), stat?.last || 0, stat?.plays || 0,
      (b.id * 17 + 2) % 54];
  };
  return pool.sort((a,b)=>{
    const x=order(a),y=order(b);
    for(let i=0;i<x.length;i++) if(x[i]!==y[i]) return x[i]-y[i];
    return 0;
  });
}

// Automatic replacements always come from the creator's recordings.
// The other archive sounds enter the tower only through manual play.
export function incoming(blocks, recent, history) {
  const active = new Set(blocks.flatMap(sources).map(sourceKey));
  const stored = new Set(history.flatMap(entry=>entry.layers).map(sourceKey));
  const library = [...PRESETS.filter(p=>p.original), ...RECORDINGS.map(recording=>({
    recording, label:'Original', color:ORIGINAL_COLOR
  }))];
  const score = s => {
    const key=sourceKey(s);
    const age=recent.indexOf(key);
    return (active.has(key)?10000:0)+(stored.has(key)?1000:0)+(age<0 ? 0 : 100-age);
  };
  const missing=library.filter(s=>!active.has(sourceKey(s)));
  return (missing.length ? missing : library).sort((a,b)=>score(a)-score(b));
}

export function pastSound(block, layers=sources(block)) {
  return { block:block.id, at:Date.now(), layers };
}

export function rotate(history, outgoing, remove = null) {
  if (remove && !history.includes(remove)) throw Error('Missing archive entry');
  if (!canStore(history, outgoing.layers, remove)) throw Error('Archive full');
  return [outgoing,...history.filter(item=>item!==remove)];
}

// A recording can be shared across several blocks, backups, and the palace.
// Only an explicitly discarded entry can release the last copy.
export function unusedTakes(entry, mixes, history, ...snapshots) {
  if (!entry) return [];
  const referenced=new Set([
    ...mixes.flat(), ...history.flatMap(item=>item.layers),
    ...snapshots.flatMap(s=>s?.blocks.flatMap(b=>b.layers || []) || [])
  ].map(l=>l?.takeId).filter(Boolean));
  return [...new Set(entry.layers.map(l=>l.takeId).filter(id=>id && !referenced.has(id)))];
}

export function displacedVoice(block, blocks, history) {
  const dropped=block.layers?.length===2 && block.layers[0];
  if(!dropped?.takeId) return null;
  if (history.some(item=>item.layers.some(l=>l.takeId===dropped.takeId))) return null;
  if (blocks.some(b=>b.layers?.some((l,i)=>l.takeId===dropped.takeId && (b!==block || i!==0)))) return null;
  return pastSound(block,[sources(block)[0]]);
}
