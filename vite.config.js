import { defineConfig } from 'vite';
import raw from './sound-weave-data.json';
import { prepareAudioWeave } from './src/weave.js';

// The original recording sets the tower geometry and leaves a faint, still
// impression at rest. Only four bytes per position are needed in the browser.
const segments = prepareAudioWeave(raw.rawFeatures).segments;
const byte = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255);
const imprint = raw.rawFeatures.flatMap((f) => [
  byte(f.rms / 0.075), byte(f.spectralFlux / 85),
  byte(f.spectralCentroid / 195), byte(f.spectralSpread / 210)
]);

// Relative base lets the built `dist/` sit in any folder or sub-path of a static host.
export default defineConfig({
  base: './',
  define: {
    __TOWER_SEGMENTS__: JSON.stringify(segments),
    __FIELD_IMPRINT__: JSON.stringify(imprint)
  },
  build: {
    chunkSizeWarningLimit: 1600
  }
});
