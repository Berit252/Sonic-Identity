# Noise Field · Shanghai

An interactive Web Audio and Three.js sound tower with an English listening guide. Eighteen interlocked layers hold 54 edited Shanghai recordings. Each of the 54 blocks has its own cement tile or mosaic design. The little roof structures belong to the three blocks under them.

## Local preview

Use Node 22.12 or later with a browser that supports WebGL 2 and Web Audio.

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
```

Once dependencies are installed, the local server needs no external media or API. Open the URL printed by Vite. For recording, use localhost, the loopback address or an HTTPS site with microphone permission. See [microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [MediaRecorder](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder). Deploy the contents of `dist/` including the [tower recordings](public/field/CREDITS.md) and [floating tile recordings](public/presets/CREDITS.md).

## Phone and account

The opening screen lets everyone preview sounds. Tap **start to collect** or the profile icon to sign in. New players can choose **Sign up** and enter a username (2–24 letters, numbers, dots, dashes or underscores) and a password of at least eight characters. The profile icon also lets you sign out. The browser remembers the session for seven days and the last pattern and colors chosen with Play.

This static prototype uses local profiles on one browser and origin. It stores a salted PBKDF2 password verifier, a local session and the editor choice in browser storage. Use a demo password. Anyone with control of the browser can access local data. Clearing site data removes accounts and saved work. There is no server authentication, recovery or cross-device syncing.

## One sound per visit

Before the film, preview the suggested sound and the block it would replace. Shuffle to hear a different city sound or tap **Next** to change the target block. **start to collect** archives the outgoing sound and starts the film. If signing in loads an existing tower, review the replacement on that account before continuing. The tower opens with the selected sound already in place. To record your own audio, use the microphone inside the tower.

The tower keeps 54 blocks. Suggestions leave the player's own tile alone and favor original sounds, then previous replacements, then mixes, with personal recordings last. Within each group, the three most recently archived blocks get a break. A longer silence ranks first, with fewer plays breaking ties. Listening in the tower and approaching a sound in the palace both count. The city collection rotates through clips absent from the tower when possible. Older clips can return as the collection cycles.

The outgoing sound or two-track mix moves to **Sound archive** in the profile. **Swap** restores it to the same block and keeps the current sound in its place. The archive also protects the last copy of a personal recording when it drops out of a rolling mix. At 12 backups **Clear** appears. Listen first and confirm one choice to free a slot. Nothing expires automatically. A voice recording is deleted only after an explicit warning and only if the tower, remaining backups, saved carrier and any earlier palace no longer use it.

When full, **Later** keeps all backups and opens the tower. Return via the profile and **New sound**. This option is also available when a sound or local save fails. Guest changes last until reload.

## Save and assemble

For signed-in players, recordings, current mixes, enchantment progress, transformed patterns and the sound archive save automatically in this browser. Use **Save** to keep the tower layout and assemble a carrier. In the tower, open the profile and **My recordings** to audition earlier takes. Select a block before opening the profile to use **Mix** to add a take. If storage fails, the page reports the error. Keep the page open and retry saving before signing out.

Tap **Save** and then **Confirm**. The 54 blocks roll, rise and interlock on the same canvas. Their centres keep the current bottom-to-top order, with ties resolved by slot within a course. A loose block keeps its reserved slot. If its original course has disappeared, it joins the top. The tower retains the exact positions, colors, designs, recordings and mixes from the save.

Drag to rotate, pinch or scroll to zoom, and slide two fingers up or down to inspect a detail. Tap a beam to start or stop its loop. Up to five sounds play together and pan with the view. The circular arrow replays the assembly. **Back** or Escape reverses the motion and returns to editing. Reduced motion skips the animation.

Each local account has one carrier slot. **View saved carrier** in the profile reopens the snapshot without overwriting edits made since. Saving again replaces that carrier. An earlier palace stays in its own slot and remains accessible via **Visit saved palace**. Reloading the game restores the carrier’s tower layout with the current mixes. Guest previews are temporary.

Use HTTPS on a phone for accounts and recording. A plain HTTP address on a local network offers a guest preview when Web Crypto is unavailable. For desktop development you can use the loopback URL printed by Vite. Serve the contents of `dist/` from the same origin for repeat visits.

## Start the film

On the **Sonic Identity** cover, tap **start to collect**. Tap the picture or press Space to pause. Use **Resume** to continue or **Skip** to go straight to the editor.

The cover title and sound controls share the game's Bitcount Grid Double font. A faint Shanghainese wordmark drifts behind the title and refracts in the glass. Monochrome film grain covers the background and glass, then fades to black before the film. The title canvas supplies both the background and the refracted lettering. On portrait screens the words sit above and below the glass. The cover releases its WebGL renderer before the tower starts loading.

The player selects a film from [public/intro](public/intro/) before buffering. Phones and portrait windows use the 30-second Echo-07-iPhone-Follow shot at 720 × 1566. The fast-start MP4 retains all 720 frames and the original stereo AAC stream. A WebM fallback and a WebP of the last frame accompany it. Rotating the phone retains the current shot and playhead. Wide desktop windows use the original 27-second film at 720p, 1080p or 1440p.

The first GLB always uses the closing shot’s four-lobed motif. The Follow camera uses the 93.67 mm lens and the frame 720 pose. The wide camera uses the original 60 mm lens. Both hold alignment during the dissolve, then rotate into the editor and restore the saved design. See `src/framing.js` and `src/film-camera.js`.

## Choose a tile

Swipe or tap a thumbnail to change the pattern. Tap a region of the model or its color dot. Pick a swatch or use the color wheel for a custom color. The check mark keeps changes and the cross cancels them. Tap the die to shuffle colors and the curved arrow to restore the original palette. Tap Play to save the choice locally and bring the tile into the tower. The editor reuses the tower stencils and keeps the original relief and material maps.

The selector shows a single floating Echo Box in a field of silver particles. The points drift outward at different depths and fade into the original grain pattern as the box enters the tower. Use the chevrons or left and right arrow keys to cycle through the eight finishes. The color, relief and reflections sweep from right to left together with a soft brush sound. A short slide and a ceramic knock follow the selected box into its slot. The selector's sound effects stay separate from the game recordings. Warm reflections travel across the glaze and the fine gold edging as the box floats. Press the triangle to play. The glow and the gold trim fade before the tower comes into view. A dashed outline marks the empty front slot on the fourth course from the top. The chosen box slides into it and stays colored while idle. Reduced motion skips the camera move and the slide.

The original models in [public/echo](public/echo/) share a shape and carry their own color, normal and material maps. The preview preserves their proportions. For play the selected model fits block 45, including its picking and sound controls. Its matching stencil elsewhere in the tower takes the displaced design. All 54 recordings keep their original positions. Escape resets the stack and keeps the choice. Reload to choose again.

## Listening and mixing

The game opens with “Which sounds belong to you?” The round three-line button in the upper left opens the English guide. Close it with the same button, a click outside or Escape. Escape closes an open guide before it can affect the tower. The main question and guide headings use [Bitcount Grid Double](https://fonts.google.com/specimen/Bitcount+Grid+Double), including a bundled Latin font with its [license](public/fonts/OFL.txt) for offline display.

1. Six floating tiles carry sounds from a collection of twenty. In portrait they sit in a row above the mic. Tap one to preview, then tap a tower block to mix it in. Tap the same tile again to cancel. You can also drag it directly onto the tower. **Shuffle** changes all six choices. Each cycle includes all twenty once. Changing the choices leaves the tower and its mixes intact.
2. To add a live sound, tap a tower block, tap the microphone, allow access and tap the stop square to add the take. The input closes automatically after 15 seconds. The cross or Escape cancels the take. Playback is muted during capture. The app has no recording server or cloud storage.
3. Each block and each visit replacement begins with a single source at unity gain. Mixing a tile or recording into a block retains the most recent previous track at 20% gain and the new track at 80%. Both start together and loop independently. A third sound moves the oldest track out of the active mix. The split describes linear amplitude gain before the shared spatial processing and master limiter. Perceived loudness also depends on the material.
4. The first mix adds a translucent glaze. A small diamond and a fine inlay mark the 20/80 split on each edited face. The smaller portion follows the previous sound. Repeated colors alternate between two shades of the same hue. Muting and resetting keep the mix. Guest sessions last until reload.

## Enchant a block

Each of the twenty floating sound tiles has a matching long block design. Mix one tile into a block once to see **Enchant · 1/2**. Select that tile again to light up every block with a first hit. Tap a lit block or drag the tile onto it. The block takes on the tile’s stencil and colors, which stay visible even when silent.

Progress follows the block when it moves. Each tile counts separately, so you can use other sounds between hits. Previews, microphone takes and archive or opening sound swaps leave progress unchanged. Use a different tile twice to replace an existing pattern. The tower stays at 54 blocks. The saved carrier keeps its own snapshot until you save it again.

## Replacing the twenty demo sounds

The twenty examples are 8.5 to 10 seconds long and come from Shanghai field recordings. The first six appear on opening. Replace `01.mp3` through `20.mp3` in [public/presets](public/presets/) with your own MP3s. Aim for **8 to 12 seconds**, for example one distinctive event with a short lead-in and room for it to fade. Keep layered street or countryside ambience. The browser decodes and levels the clips and calculates their waveforms. You can also use a WAV and update the filename in [layers.js](src/layers.js). That file controls the English label, tile design and color. Revise [credits](public/presets/CREDITS.md) to match and rebuild the site.

## Gestures

- Tap a block to open a recording and see the actual pigment pattern. Tap it again to silence it and return it to its current slot.
- Pull a block free with the mouse or a finger. Release it in open space to leave its voice running. Five can play at once. A sixth sends the oldest voice home.
- Move left and right to pan across the entire screen. A floating block can sit halfway past the edge, where its sound reaches the corresponding stereo channel. The middle third plays the recording forwards. In the upper third the sound catches at the current syllable, repeating progressively smaller pieces as it rises. In the lower third it plays backwards. Pitch stays unchanged.
- Drag onto a different block to trade their places. For a few seconds they cut into each other in shorter and shorter turns. Try a bus announcement against the cricket market.
- Drag a block onto a dashed footprint to build upwards. The chosen footprint turns gold and previews the block in place. Complete all three positions to open the next crosswise course.
- Pull the last block out of a course and all the rows below move up one step. The camera follows the tower while the six floating sounds keep their positions on screen. The same 54 recordings can keep climbing indefinitely.
- Release a block over its own opening to stop it, or move it to another opening. A displaced floating block inherits the vacated slot. If a whole course has disappeared, a loose block without a return slot rejoins the top when silenced.
- Move the pointer to turn the view slightly and stir the grain. The view holds steady while you aim a block or a preset. Reduced motion disables the pointer effects.
- Tap **Reset** to restore positions and stop playback while keeping the mixes. On desktop you can also press Escape or double-click open space. Leaving the tab stops the voices. Pressing an empty part of the stage still pushes the lens in.

## Reading the sound behind the tower

The background follows the final stereo mix, including previews, layered recordings, panning, loops and reversals. It only hears a microphone take during playback. On each side the grey trace shows that channel's peaks above and below the centre. Thin horizontal marks reveal sustained frequencies, rising from bass near the centre line to treble near the top and bottom. The image holds its position as new samples replace older ones. At rest, the tower's original recording leaves a faint still impression.

The dark red line behind the blocks follows the same audio. Delayed waveform samples pull the loops in different directions. Sudden changes in level and spectral centroid briefly stretch them. The line settles when playback ends. With reduced motion enabled only its intensity changes.

Each Web Audio analyser supplies 4,096 waveform samples and 2,048 frequency bins. The 40 perceptual bands still carry the p5 sketch's level, spectral shape, onset and MFCC information. Two reusable textures hold 2,048 peak positions and 64 recent slices of 192 frequency rows per ear. The meter reads at most 20 times per second, or 12 in low-power mode, and stops polling after playback.

## Fieldwork

The microphone is the only visitor input for new recordings.

For a permanent edit to the tower, place a new lowercase MP3 in `public/field/`, change the corresponding basename in [recordings.js](src/recordings.js) and update its credit. The first row is the base. Keep longer original recordings outside the public directory.

## Source map

- [Field notes](FIELDNOTES.md) link the Shanghai floor photographs, analysis and interaction references.
- `src/carrier-plan.js` maps the occupied slots to a connected three-dimensional arrangement. `src/carrier.js` moves the tower meshes and handles rotation, zoom and listening. `src/saved-tiles.js` restores older materials and mixes for saved views.
- `src/visit.js` handles the new sound and archive screens. `src/rotation.js` ranks suggestions and protects recordings. `src/archive.js` stores mixes, takes, backups and the saved palace for each local profile.
- [Recording credits](public/field/CREDITS.md) list the 27 records, attribution, licences and all 54 time ranges.
- `src/tile-patterns.js` and `src/block-textures.js` draw the repeats, joints, corners and surface wear.
- `src/cover.js` frames the title and controls the camera movement. `src/intro-glass.js` renders the glass, droplets and light patterns. `src/prologue.js` handles entry, playback and pause.
- `src/opening.js` controls the opening camera, pattern selection and insertion. `src/echo-box.js` loads the models and transfers the selected finish to the tower. `src/finish-wipe.js` blends the three texture maps across the same body and lid.
- `src/block-tower.js` builds the 54 blocks and shares the glaze shader with the chosen model.
- `src/sound-stack.js` handles picking, lifting, exchanging, placing and manually resetting blocks.
- `src/stack-rules.js` tracks live rows, lifts the lower rows after a clearance and defines the alternating gain envelopes. `src/placement-guides.js` uses the same projected corners to draw and select the top positions.
- `src/listening-desk.js`, `src/listening-tiles.js` and `src/microphone.js` manage selection, previews, rotating sound tiles and microphone input.
- `src/field-audio.js` manages the local sample cache, fades, pan, time edits, metering and compression.
- `src/live-weave.js` measures the final mix with the Mel filters in `src/audio-analysis.js`. `src/signal-raster.js` packs its peaks and spectrum for `src/monitor.js`. The background and the curve in `src/scope.js` both use the scene depth from `src/scene.js` to stay behind the blocks.
- Vite uses `src/weave.js` and `sound-weave-data.json` at build time to prepare the six summaries that shape the original tower and the 240 samples for the still background.
- `tests/` covers signal analysis, mapping, 54 tower recordings and stencils, 20 presets, refresh order, tile spacing, slot conservation, repeated stacking, row clearances, stereo positioning, rolling mixes, track disposal, the microphone lifecycle and English labels.
