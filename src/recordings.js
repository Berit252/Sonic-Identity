// Bottom to top, left to right in each layer local to the tower.
// See public/field/CREDITS.md for precise source cuts and licenses.
export const RECORDINGS = [
  'pavement', 'tunnel-air', 'window-air',
  'far-engines', 'rail-tide', 'window-click',
  'road-current', 'tunnel-rush', 'first-light',
  'building-echo', 'vault-echo', 'corner-turn',
  'afternoon-lane', 'station-hall', 'no-100',
  'afternoon', 'mall-piano', 'evening-bus',
  'street-hush', 'crosswind', 'line-shift',
  'distant-coo', 'slow-lane', 'metro-drone',
  'daybreak', 'door-thuds', 'train-rattle',
  'metal-wheels', 'wind-tunnel', 'gallery-air',
  'street-spray', 'shanxi-wind', 'metro-stairs',
  'bus-springs', 'shanxi-north', 'brake-squeal',
  'bus-engine', 'soft-static', 'changshou-walk',
  'carriage', 'morning-lane', 'passing-tires',
  'track-bend', 'morning-road', 'hollow-steps',
  'rail-hum', 'no-155', 'city-gust',
  'gate-chime', 'wet-road', 'street-corner',
  'piano-trail', 'air-brakes', 'distant-horn'
];

// The custom tile sits on the fourth row from the top in the starting tower.
export const PLAYER_SLOT = RECORDINGS.length - 10;
