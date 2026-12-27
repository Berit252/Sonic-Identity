import { filmZoom } from './framing.js';
import { Cover } from './cover.js';

// Choose once before buffering. A resize during the film must never restart it.
export function filmHeight(width, height, density, connection, local) {
  if (connection?.saveData || width <= 740) return 720;
  const mbps = local ? 0 : connection?.downlink;
  if (!local && (['slow-2g', '2g', '3g'].includes(connection?.effectiveType) || (mbps > 0 && mbps < 7)))
    return 720;
  const pixels = Math.min(width, height * 16 / 9) * density;
  return pixels > 1920 && (local || mbps >= 15) ? 1440 : 1080;
}

export function useFollow(width, height, touch) {
  return width <= 740 || width <= height || (touch && Math.min(width, height) <= 600);
}

// Keep the first play() in the original click. The film owns the soundtrack
// until its native ended event, including pauses, stalls and background tabs.
export class Prologue {
  constructor(allowEntry) {
    this.allowEntry = allowEntry;
    this.root = document.querySelector('#prologue');
    this.skip = document.querySelector('#skip-film');
    this.reel = document.querySelector('#reel');
    this.video = document.querySelector('#film');
    this.still = document.querySelector('#end-frame');
    this.button = document.querySelector('#sort');
    this.label = this.button.querySelector('.sort-label');
    this.abort = new AbortController();
    this.cover = new Cover(document.querySelector('#overture'), this.abort.signal);
    this.screening = new Promise((resolve) => {
      this.onScreen = resolve;
    });
    this.finished = new Promise((resolve) => {
      this.finish = resolve;
    });
    const options = { signal: this.abort.signal };
    const video = this.video;
    window.addEventListener(
      'resize',
      () => {
        this.cover?.resize();
        if (!this.done) this.zoom();
      },
      options
    );
    this.button.addEventListener('click', () => this.start(), options);
    this.skip.addEventListener('click', () => {
      if (this.done || this.entering) return;
      this.skipped = true;
      this.end();
      video.pause();
      this.onScreen();
    }, options);
    // A click or Space pauses the picture. Resume keeps the same time.
    video.addEventListener(
      'click',
      () => {
        if (!this.done && !video.paused) video.pause();
      },
      options
    );
    window.addEventListener(
      'keydown',
      (event) => {
        if (this.done || this.entering || event.repeat || event.altKey || event.ctrlKey || event.metaKey)
          return;
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.target.closest?.('button, dialog') || document.querySelector('dialog[open]')) return;
        event.preventDefault();
        if (!video.paused) video.pause();
        else if (!this.button.disabled) this.start();
      },
      options
    );
    video.addEventListener(
      'playing',
      () => {
        if (this.cover || video.paused || this.done) return;
        clearTimeout(this.busy);
        this.started = true;
        this.onScreen();
        this.root.classList.add('screening');
        this.root.classList.remove('paused', 'waiting');
        this.button.disabled = true;
        this.still.decode().catch(() => {}); // The last video frame is a fallback.
      },
      options
    );
    video.addEventListener(
      'pause',
      () => {
        if (!this.done && !video.ended && this.started) this.prompt('Resume');
      },
      options
    );
    video.addEventListener('error', () => this.failed(), options);
    video.addEventListener(
      'timeupdate',
      () => {
        if (!this.follow && video.currentTime >= 24 && video.currentTime < 26.3 && !this.raf && !video.paused && !this.done)
          this.track();
      },
      options
    );
    video.addEventListener('ended', () => this.end(), options);

    // Prune optional encodes before loading metadata. Keep the browser's
    // native AVC capability check and the WebM fallback.
    const height = filmHeight(
      this.root.clientWidth, this.root.clientHeight, window.devicePixelRatio,
      navigator.connection, ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
    );
    this.follow = useFollow(this.root.clientWidth, this.root.clientHeight, matchMedia('(pointer: coarse)').matches);
    for (const source of video.querySelectorAll('source')) {
      if (source.hasAttribute('data-follow') !== this.follow ||
          (source.dataset.height && Number(source.dataset.height) !== height)) source.remove();
    }
    this.still.src = this.follow ? this.still.dataset.follow : this.still.dataset.wide;
    video.preload = 'metadata';
    video.load();
    this.button.disabled = false;
    this.zoom();
  }

  prompt(message) {
    if (this.done || this.entering) return;
    clearTimeout(this.busy);
    this.button.disabled = false;
    this.label.textContent = message;
    this.root.classList.remove('screening');
    if (!this.cover) this.root.classList.add('paused');
  }

  // Run within the first touch, before a profile or IndexedDB operation.
  prime() {
    const video = this.video;
    video.preload = 'auto';
    video.play().catch(() => {});
    video.pause();
    this.primed = true;
  }

  async start() {
    if (this.done || this.entering || this.button.disabled) return;
    if (this.cover && this.allowEntry && !this.allowEntry()) return;
    const video = this.video;
    this.button.disabled = true;
    if (this.cover) {
      this.entering = true;
      this.root.classList.add('diving');
      // Unlock this element synchronously with the gesture. Immediately
      // pausing leaves the playhead at zero during the entire camera move.
      if (!this.primed) this.prime();
      await this.cover.enter();
      this.cover = null;
      this.entering = false;
      video.currentTime = 0;
      this.root.classList.remove('diving');
      this.root.classList.add('arrived');
      if (this.skip) this.skip.hidden = false;
    }
    if (video.error) video.load();
    // Avoid flashing a second label for a locally buffered first frame.
    clearTimeout(this.busy);
    this.busy = setTimeout(() => {
      if (this.button.disabled && !this.root.classList.contains('screening')) {
        this.root.classList.add('waiting');
        this.label.textContent = 'Loading';
      }
    }, 600);
    video.play().catch((error) => {
      if (this.done || !video.paused) return;
      if (error.name === 'NotAllowedError' || error.name === 'AbortError') {
        this.prompt(this.started ? 'Resume' : 'Play');
      } else this.failed();
    });
  }

  failed() {
    if (this.done) return;
    // A browser can advertise AVC and then fail to decode it. Retry the
    // same shot in WebM once, without unlocking the pattern controls early.
    const video = this.video;
    if (!this.retried && video.currentSrc.endsWith('.mp4') && video.canPlayType('video/webm')) {
      this.retried = true;
      const resume = video.currentTime;
      video.src = video.querySelector('source[type^="video/webm"]').src;
      if (resume > 0) video.currentTime = resume;
      if (!this.entering && (this.button.disabled || this.started)) {
        this.button.disabled = false;
        this.start();
      }
      return;
    }
    this.prompt('Try again');
  }

  zoom() {
    if (this.follow) return;
    const scale = filmZoom(this.root.clientWidth, this.root.clientHeight, this.video.currentTime);
    this.reel.style.transform = 'scale(' + scale + ')';
  }

  track() {
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.done || this.video.paused) return;
      this.zoom();
      if (this.video.currentTime < 26.3) this.track();
    });
  }

  end() {
    if (this.done) return;
    this.done = true;
    this.skip.hidden = true;
    clearTimeout(this.busy);
    this.button.disabled = true;
    this.zoom();
    this.root.classList.add('screening');
    if (this.skipped) this.root.hidden = true;
    if (this.still.naturalWidth) this.still.hidden = false;
    this.root.inert = true;
    this.finish();
  }

  dissolve({ scale, opacity }) {
    this.reel.style.transform = 'scale(' + scale + ')';
    this.root.style.opacity = opacity;
  }

  dispose() {
    this.abort.abort();
    clearTimeout(this.busy);
    cancelAnimationFrame(this.raf);
    this.root.remove();
    this.cover?.dispose();
    this.still.removeAttribute('src');
    this.video.removeAttribute('src');
    this.video.replaceChildren();
    this.video.load();
  }
}
