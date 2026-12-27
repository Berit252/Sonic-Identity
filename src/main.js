import { Prologue } from './prologue.js';
import { bindAccount } from './account.js';
import { Visit } from './visit.js';
import './style.css';
import './prologue.css';
import './account.css';
import './mobile.css';
import './editor.css';
import './palace.css';
import './carrier.css';
import './visit.css';

const allowEntry = bindAccount();
const film = new Prologue(() => visit.started);
const visit = new Visit(film, allowEntry);

// Load the tower during the film, after the glass renderer has been released.
requestAnimationFrame(() => requestAnimationFrame(async () => {
  try {
    await film.screening;
    const { run } = await import('./game.js');
    await run(film, visit);
  } catch (error) {
    console.error(error);
    await film.finished;
    const loader = document.querySelector('#loader');
    const retry = document.createElement('button');
    retry.textContent = 'Reload';
    retry.addEventListener('click', () => location.reload());
    loader.replaceChildren(retry);
    document.body.classList.remove('is-ready');
    film.dispose();
  }
}));
