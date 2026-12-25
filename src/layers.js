// Audio gains, the face shader and the legend all use the same split.
export const PREVIOUS = 0.2;
export const NEWEST = 1 - PREVIOUS;
export const ORIGINAL_COLOR = '#b99bff';
export const VOICE_COLOR = '#ff83bb';

export const PRESETS = [
  { file: '01.mp3', label: 'Birdsong', color: '#83dfac', tile: 28 },
  { file: '02.mp3', label: 'Bus ride', color: '#ff805f', tile: 37 },
  { file: '03.mp3', label: 'Island rain', color: '#6dbaff', tile: 33 },
  { file: '04.mp3', label: 'Cricket market', color: '#ffcb53', tile: 38 },
  { file: '05.mp3', label: 'Metro announcement', color: '#c29afa', tile: 42 },
  { file: '06.mp3', label: 'Mahjong parlor', color: '#f887ad', tile: 5 },
  { file: '07.mp3', label: 'Restaurant', color: '#ff9a55', tile: 18 },
  { file: '08.mp3', label: 'Nanjing Road bell', color: '#70d3d0', tile: 26 },
  { file: '09.mp3', label: 'Gardeners', color: '#c7d677', tile: 0 },
  { file: '10.mp3', label: 'Taxi meter', color: '#d09ce3', tile: 23 },
  { file: '11.mp3', label: 'Roller coaster', color: '#f68a7a', tile: 14 },
  { file: '12.mp3', label: 'Water at home', color: '#77c9f3', tile: 10 },
  { file: '13.mp3', label: 'Rain in the park', color: '#80c993', tile: 48 },
  { file: '14.mp3', label: 'Market street', color: '#f1ab77', tile: 24 },
  { file: '15.mp3', label: 'Huinan crossing', color: '#ef9dcf', tile: 40 },
  { file: '16.mp3', label: 'Shopping arcade', color: '#a5a6fb', tile: 6 },
  { file: '17.mp3', label: 'Passing race car', color: '#ffc772', tile: 1 },
  { file: '18.mp3', label: 'Walk to the square', color: '#90dcbc', tile: 36 },
  { file: '19.mp3', label: 'Passing traffic', color: '#9bcbf2', tile: 32 },
  { file: '20.mp3', label: 'Pedestrian laughter', color: '#e4ce72', tile: 44 }
];

export const VISIBLE_TILES = 6;

function shuffled(values, random) {
  const deck = [...values];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Take a full turn through the library before reshuffling. When a group
// spans two turns, also defer its earlier sounds on the next refresh.
export function presetDeck(random = Math.random) {
  const count = VISIBLE_TILES;
  let pending = [...PRESETS.slice(0, count), ...shuffled(PRESETS.slice(count), random)];
  let previous = [];
  return () => {
    const page = [];
    while (page.length < count) {
      if (!pending.length) pending = shuffled(PRESETS, random);
      const next = pending.findIndex((p) => !previous.includes(p) && !page.includes(p));
      if (next === -1) throw new RangeError('Two distinct groups of presets are required.');
      page.push(...pending.splice(next, 1));
    }
    previous = page;
    return page;
  };
}

export function baseColor(block) {
  return block?.mesh?.userData?.design?.palette?.[2] ?? ORIGINAL_COLOR;
}

export function original(block) {
  return { recording: block.recording, color: baseColor(block), label: 'Original' };
}

export function nextLayers(block, take) {
  const previous = block.layers?.at(-1) ?? original(block);
  // A repeated tile or a second mic take keeps its hue in a deeper shade.
  const color =
    previous.color === take.color
      ? take.color.replace(/[a-f\d]{2}/gi, (channel) =>
          Math.round(parseInt(channel, 16) * 0.74)
            .toString(16)
            .padStart(2, '0')
        )
      : take.color;
  return [previous, { local: take.local, label: take.label, color, file: take.file, takeId: take.takeId }];
}

export function mixGains(count) {
  if (count === 1) return [1];
  if (count === 2) return [PREVIOUS, NEWEST];
  throw new RangeError('A block must have one or two recordings.');
}
