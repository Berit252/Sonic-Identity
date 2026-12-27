// Audio gains, the face shader and the legend all use the same split.
export const PREVIOUS = 0.2;
export const NEWEST = 1 - PREVIOUS;
export const ORIGINAL_COLOR = '#b99bff';
export const VOICE_COLOR = '#ff83bb';

export const PRESETS = [
  { file: 'cube-window-birds.mp3', label: 'Window birds', color: '#83dfac', tile: 28, original: true },
  { file: 'cube-handrail.mp3', label: 'Handrail', color: '#ff805f', tile: 37, original: true },
  { file: 'cube-island-rain.mp3', label: 'Island rain', color: '#6dbaff', tile: 33 },
  { file: 'cube-mall-rush.mp3', label: 'Mall rush', color: '#ffcb53', tile: 38, original: true },
  { file: 'cube-footfall.mp3', label: 'Footfall', color: '#c29afa', tile: 42, original: true },
  { file: 'cube-cars-passing.mp3', label: 'Cars passing', color: '#f887ad', tile: 5, original: true },
  { file: 'cube-gallery-floor.mp3', label: 'Gallery floor', color: '#ff9a55', tile: 18, original: true },
  { file: 'cube-birdsong.mp3', label: 'Birdsong', color: '#70d3d0', tile: 26 },
  { file: 'cube-forest-steps.mp3', label: 'Forest steps', color: '#c7d677', tile: 0 },
  { file: 'cube-raindrops.mp3', label: 'Raindrops', color: '#d09ce3', tile: 23 },
  { file: 'cube-crickets.mp3', label: 'Crickets', color: '#f68a7a', tile: 14 },
  { file: 'cube-water-at-home.mp3', label: 'Water at home', color: '#77c9f3', tile: 10 },
  { file: 'cube-park-rain.mp3', label: 'Park rain', color: '#80c993', tile: 48 },
  { file: 'cube-garden-calls.mp3', label: 'Garden calls', color: '#f1ab77', tile: 24 },
  { file: 'cube-crossing.mp3', label: 'Crossing', color: '#ef9dcf', tile: 40 },
  { file: 'cube-island-shower.mp3', label: 'Island shower', color: '#a5a6fb', tile: 6 },
  { file: 'cube-race-car.mp3', label: 'Race car', color: '#ffc772', tile: 1 },
  { file: 'cube-road-bells.mp3', label: 'Road bells', color: '#90dcbc', tile: 36 },
  { file: 'cube-passing-traffic.mp3', label: 'Passing traffic', color: '#9bcbf2', tile: 32 },
  { file: 'cube-fast-lane.mp3', label: 'Fast lane', color: '#e4ce72', tile: 44 },
  { file: 'cube-rain-and-birds.mp3', label: 'Rain and birds', color: '#ade1cb', tile: 9 },
  { file: 'cube-wet-leaves.mp3', label: 'Wet leaves', color: '#eb947e', tile: 11 },
  { file: 'cube-square-traffic.mp3', label: 'Square traffic', color: '#abd4eb', tile: 13 },
  { file: 'cube-wet-pavement.mp3', label: 'Wet pavement', color: '#f4bc82', tile: 15 },
  { file: 'cube-ride-gears.mp3', label: 'Ride gears', color: '#d399cf', tile: 17 }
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
  let pending = shuffled(PRESETS, random);
  let previous = [];
  return (visible = previous) => {
    const page = [];
    while (page.length < count) {
      if (!pending.length) pending = shuffled(PRESETS, random);
      let next = pending.findIndex((p) => !visible.includes(p) && !page.includes(p));
      // A cube brought in manually may be the final sound in this cycle.
      if (next === -1) {
        pending = shuffled(PRESETS, random);
        next = pending.findIndex((p) => !visible.includes(p) && !page.includes(p));
      }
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
