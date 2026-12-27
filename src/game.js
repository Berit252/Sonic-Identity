import { LaserCitadel } from './scene.js';
import { ListeningDesk } from './listening-desk.js';
import { SoundStack } from './sound-stack.js';
import { Opening } from './opening.js';
import { matchFrame } from './framing.js';
import { bindPalace } from './palace-ui.js';
import { showEnchantment } from './enchantment.js';

function startGame(stage) {
  // Bind the game only once the chosen model is in the tower. This also
  // includes all of its glTF primitives in the regular picking pass.
  const play = (stage.play = new SoundStack(stage));
  stage.archive.restore(play);
  for (const block of play.blocks) showEnchantment(block);
  play.controls = new ListeningDesk(play);
  bindPalace(play);
  document.body.classList.add('is-playing');
  play.update(0, stage.lastNow / 1000);
  play.visit = stage.visit;
  play.visit.attach(play);
}

export async function run(film, visit) {
  const canvas = document.querySelector('#stage');
  const data = { segments: __TOWER_SEGMENTS__ };
  const stage = new LaserCitadel({ canvas, data });
  stage.visit = visit;
  stage.archive = visit.archive;
  window.addEventListener('resize', () => stage.resize(), { passive: true });

  // Compile the scene once while the first model loads. The video player
  // gets the frame budget to itself until the final still is on screen.
  let opening = new Opening(stage);
  const ready = opening.init();
  stage.update(0, 0);
  stage.render();
  if (await ready) {
    opening.update();
    stage.render();
  } else opening = null;
  document.body.classList.add('is-ready');

  await film.finished;
  const duration = film.skipped ? 0 : stage.reduced ? 420 : 2550;
  let revealing = true, elapsed = 0, last = 0;
  const frame = (now) => {
    const step = last ? Math.max(0, now - last) : 0;
    last = now;
    if (stage.play?.suspended && !stage.carrier) {
      stage.journey?.frame(Math.min(step / 1000, .1));
      requestAnimationFrame(frame);
      return;
    }
    // Even a throttled preview should reach the selector in a few seconds.
    elapsed += revealing ? Math.min(1000, step) : step;
    stage.update(elapsed / 1000, elapsed);
    if (revealing) {
      const t = duration ? Math.min(1, elapsed / duration) : 1;
      const pose = matchFrame(stage.width, stage.height, t, stage.reduced, film.follow);
      opening?.update(pose);
      stage.render();
      film.dissolve(pose);
      if (t === 1) {
        revealing = false;
        film.dispose();
        film = null;
        canvas.removeAttribute('aria-hidden');
        if (opening) opening.activate();
        else startGame(stage);
      }
    } else {
      if (opening?.update()) {
        opening = null;
        startGame(stage);
      }
      stage.render();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.__CITADEL__ = { stage, data };
}
