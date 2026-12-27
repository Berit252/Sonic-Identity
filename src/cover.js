import { ease } from './framing.js';

// Glass and typography share a single frame, including the touch target.
// The resting sphere's radius is one world unit.
export const eye = 4.8;
export const paperZ = -2.4;
// The sound picker leaves a near-square area for the title on phones.
export const stackedAspect = 1.16;
export function coverLayout(width, height) {
  const portrait = width / height < stackedAspect;
  const radius = portrait ? Math.min(0.349 * width, 0.188 * height) : Math.min(0.19 * width, 0.353 * height);
  return {
    width,
    height,
    radius,
    portrait,
    axis: portrait ? 0.482 : 0.469,
    caption: portrait ? 0.912 : 0.895,
    focal: (radius * Math.sqrt(eye * eye - 1)) / height
  };
}

export function divePose(t) {
  const travel = ease(t, -0.075, 1.12);
  const start = ease(0, -0.075, 1.12);
  const k = (travel - start) / (ease(1, -0.075, 1.12) - start);
  return { z: eye - (eye - 0.46) * k, iris: ease(t, 0.645, 0.83), black: ease(t, 0.84, 1) };
}

// Draw the lettering only on a resize or font swap. The very same pixels
// appear in the background, inside the lens and in the smaller droplets.
export function paintCover(canvas, layout) {
  const { width: w, height: h, axis, radius, portrait } = layout;
  const dpr = Math.min(
    2,
    Math.max(1.45, devicePixelRatio),
    4096 / Math.max(w, h),
    Math.sqrt(5200000 / (w * h))
  );
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const c = canvas.getContext('2d', { alpha: false });
  c.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  c.fillStyle = '#09090e';
  c.fillRect(0, 0, w, h);
  const wash = (x, y, rx, ry, color) => {
    c.save();
    c.translate(x * w, y * h);
    c.scale(rx * w, ry * h);
    const light = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    light.addColorStop(0, color);
    light.addColorStop(1, 'transparent');
    c.fillStyle = light;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  };
  c.globalCompositeOperation = 'lighter';
  wash(0.81, 0.04, 0.6, 0.96, '#111822');
  wash(0.31, 0.53, 0.58, 0.99, '#130c0d');
  wash(0.5, axis, 0.39, 0.72, '#161216');
  wash(0.24, 0.98, 0.4, 0.49, '#090507');
  c.globalCompositeOperation = 'source-over';
  for (const ring of [1.42, 1.73, 2.19, 2.54]) {
    c.beginPath();
    c.arc(w / 2, axis * h, radius * ring, 0, Math.PI * 2);
    c.lineWidth = 0.78;
    c.strokeStyle = ring < 2 ? '#d5bdc315' : '#d5bdc30b';
    c.stroke();
  }
  let seed = 417;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < Math.min(540, (w * h) / 2800); i++) {
    const x = rand() * w,
      y = rand() * h,
      light = rand() ** 6;
    c.fillStyle = 'rgba(255,240,231,' + (0.045 + light * 0.27) + ')';
    c.beginPath();
    c.arc(x, y, 0.28 + light * 0.66, 0, 2 * Math.PI);
    c.fill();
  }
  const [first, second] = canvas.getAttribute('aria-label').split(' ');
  c.font = getComputedStyle(canvas).font;
  c.textBaseline = 'alphabetic';
  c.letterSpacing = '-4px';
  const cap = c.measureText('S').actualBoundingBoxAscent;
  const ink = c.createLinearGradient(0, -cap, 0, 0);
  ink.addColorStop(0, '#faf7ef');
  ink.addColorStop(1, '#e3dcd3');
  c.fillStyle = ink;

  // Centre by the visible pixels, including the dot grid's side bearings.
  const word = (value, width, capHeight, center, left = (w - width) / 2) => {
    const m = c.measureText(value);
    const actual = m.actualBoundingBoxRight + m.actualBoundingBoxLeft;
    c.save();
    c.translate(left, center * h + capHeight * 0.46);
    c.scale(width / actual, capHeight / cap);
    c.fillText(value, m.actualBoundingBoxLeft, 0);
    c.restore();
  };
  if (portrait) {
    const width = Math.min(0.88 * w, 0.69 * h);
    word(first, width * 0.78, width * 0.22, 0.196);
    word(second, width, width * 0.176, 0.76);
  } else {
    // Leave the play triangle clear even when the glass magnifies the type.
    const gap = radius * 0.38;
    const height = Math.min(0.2 * h, 0.076 * w);
    const half = w / 2 - gap;
    word(second, half - 0.035 * w, height, axis, w / 2 + gap);
    c.letterSpacing = '28px';
    word(first, half - 0.051 * w, height, axis, w * 0.051);
  }
}

// A small independent mask lets the faint word move without repainting
// the full cover. The same mask also passes through the glass.
export function paintEcho(paper, mask) {
  mask.width = 1536;
  mask.height = 256;
  const c = mask.getContext('2d');
  c.font = '310 190px ' + getComputedStyle(paper).fontFamily;
  c.letterSpacing = '6px';
  c.fillStyle = '#fff';
  const word = paper.dataset.echo;
  const m = c.measureText(word);
  c.translate(mask.width / 2, mask.height / 2);
  c.scale(
    mask.width * 0.94 / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight),
    mask.height * 0.77 / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)
  );
  c.fillText(word, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
    (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
}

export class Cover {
  constructor(root, signal) {
    this.root = root;
    this.paper = root.querySelector('#wordmark');
    this.canvas = root.querySelector('#glass');
    this.account = document.getElementById('account');
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.pointer = [0, 0];
    this.resize();
    const redraw = () => {
      if (this.closed) return;
      paintCover(this.paper, this.layout);
      this.art?.refresh(true);
      if (this.art && this.reduced) this.art.draw(0, 0, 0, 0);
    };
    document.fonts
      .load(getComputedStyle(this.paper).font, this.paper.getAttribute('aria-label'))
      .then(redraw, redraw);
    root.addEventListener(
      'pointermove',
      (e) => {
        this.pointer[0] = (2 * e.clientX) / this.layout.width - 1;
        this.pointer[1] = 1 - (2 * e.clientY) / this.layout.height;
      },
      { signal }
    );
    root.addEventListener('pointerleave', () => this.pointer.fill(0), { signal });
    this.ready = import('./intro-glass.js')
      .then(({ LiquidGlass }) => {
        if (this.closed) return;
        this.art = new LiquidGlass(this.canvas, this.paper, this.layout);
        this.art.draw(0, 0, 0, 0);
        root.classList.add('rendered');
        if (!this.reduced) this.tick();
      })
      .catch((error) => {
        this.art?.dispose();
        this.art = null;
        root.classList.remove('rendered');
        console.warn('Using the static cover.', error);
      });
  }

  resize() {
    if (this.closed) return;
    const w = Math.max(1, this.root.clientWidth),
      h = Math.max(1, this.root.clientHeight);
    const frame = (this.layout = coverLayout(w, h));
    this.root.classList.toggle('stacked-title',frame.portrait);
    const expand=Math.max(innerWidth/w,innerHeight/h)*1.24;
    this.root.style.setProperty('--expand',expand);
    this.root.style.setProperty('--diameter', frame.radius * 2 + 'px');
    this.root.style.setProperty('--axis', frame.axis * 100 + '%');
    this.root.style.setProperty('--label-offset', (frame.caption - frame.axis) * h + 'px');
    paintCover(this.paper, frame);
    this.art?.resize(frame);
    if (this.art && this.reduced) this.art.draw(0, 0, 0, 0);
  }

  tick() {
    const art = this.art;
    let previous = 0,
      time = 0,
      x = 0,
      y = 0;
    const draw = (now) => {
      if (this.account.open) {
        previous = 0;
        this.raf = requestAnimationFrame(draw);
        return;
      }
      const dt = previous ? Math.min(1, (now - previous) / 1000) : 0;
      const entering = this.begin !== undefined;
      if (!entering && previous && now - previous < 1000 / 42) {
        this.raf = requestAnimationFrame(draw);
        return;
      }
      previous = now;
      time += dt;
      const progress = entering ? Math.min(1, Math.max(0, (now - this.begin) / 1720)) : 0;
      const follow = 1 - Math.exp(-dt * 5.1);
      const k = 1 - ease(progress, 0, 0.59);
      x += (this.pointer[0] * k - x) * follow;
      y += (this.pointer[1] * k - y) * follow;
      art.draw(time, x, y, progress);
      if (progress === 1) this.arrive();
      else this.raf = requestAnimationFrame(draw);
    };
    this.raf = requestAnimationFrame(draw);
  }

  async enter() {
    await this.ready;
    if (this.art && !this.reduced) {
      await new Promise((resolve) => {
        this.arrive = resolve;
        this.begin = performance.now();
      });
    } else {
      await this.root.animate(
        [{ opacity: 1 }, { opacity: 0, transform: this.reduced ? 'none' : 'scale(2.7)' }],
        { duration: this.reduced ? 180 : 740, easing: 'ease-in' }
      ).finished;
    }
    this.dispose();
  }

  dispose() {
    if (this.closed) return;
    this.closed = true;
    cancelAnimationFrame(this.raf);
    this.art?.dispose();
    this.art = null;
    for (const name of ['--diameter', '--axis', '--label-offset']) this.root.style.removeProperty(name);
    this.paper.width = this.canvas.width = 1;
    this.paper.height = this.canvas.height = 1;
  }
}
