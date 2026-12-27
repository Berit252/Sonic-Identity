import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { coverLayout, divePose, eye } from '../src/cover.js';
import { Prologue } from '../src/prologue.js';

test('the cover shares the game font and has one entrance', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const layer = html.slice(html.indexOf('<div id="overture">'), html.indexOf('<canvas id="stage"'));
  assert.match(layer, /aria-label="Sonic Identity"/);
  assert.match(layer, /data-echo="Shanghainese"/);
  assert.equal(layer.match(/<button /g).length, 1);
  assert.match(layer, />Resume</);
  const picker=html.match(/<dialog id="arrival" open[^]*?<\/dialog>/)?.[0];
  assert.ok(picker);
  assert.match(picker, /id="another-sound"/);
  assert.match(picker, /id="visit-add"[^>]*>start to collect</);
  assert.doesNotMatch(picker, /Record|visit-mic|Add sound/i);
  const css = readFileSync(new URL('../src/prologue.css', import.meta.url), 'utf8');
  for (const selector of ['#wordmark', '.sort-label']) {
    const rule = css.split(selector + ' {')[1].split('}')[0];
    assert.match(rule, /font:[^;]*var\(--grid\)/);
  }
  const font = '/fonts/bitcount-grid-double-latin.woff2';
  assert.ok(html.includes(font));
  assert.equal(readFileSync(new URL('../public' + font, import.meta.url)).toString('ascii', 0, 4), 'wOF2');
});

test('the wordmark stacks in the near-square space above or beside the sound card',()=>{
  assert.equal(coverLayout(390,408).portrait,true);
  assert.equal(coverLayout(442,390).portrait,true);
  assert.equal(coverLayout(320,214).portrait,false);
});

test('projection follows the cover radius across narrow, rotated and wide viewports', () => {
  for (const [w, h] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [1206, 515],
    [1024, 768],
    [1920, 1080]
  ]) {
    const frame = coverLayout(w, h);
    assert.equal(frame.portrait, w < h);
    assert.ok(Math.abs((frame.focal * h) / Math.sqrt(eye * eye - 1) - frame.radius) < 1e-6);
    assert.ok(frame.radius * 1.27 < w / 2);
    assert.ok(frame.axis * h > frame.radius * 1.15);
    assert.ok((frame.caption - frame.axis) * h > frame.radius * 1.15);
    assert.ok((1 - frame.caption) * h >= 22);
  }
});

test('the camera advances through the front surface and reaches black before the film', () => {
  let last = divePose(0);
  assert.equal(last.z, eye);
  assert.equal(last.iris + last.black, 0);
  for (let n = 1; n <= 100; n++) {
    const next = divePose(n / 100);
    assert.ok(next.z < last.z);
    assert.ok(next.iris >= last.iris && next.black >= last.black);
    if (next.black > 0) assert.equal(next.iris, 1);
    last = next;
  }
  assert.ok(last.z > 0 && last.z < 1);
  assert.equal(last.black, 1);
});

test('the film stays parked during entry, double activation is ignored and resume keeps time', async () => {
  let arrive;
  const arrival = new Promise((resolve) => {
    arrive = resolve;
  });
  const starts = [];
  const video = {
    currentTime: 0,
    paused: true,
    async play() {
      this.paused = false;
      starts.push(this.currentTime);
    },
    pause() {
      this.paused = true;
    }
  };
  const player = Object.assign(Object.create(Prologue.prototype), {
    root: { classList: { add() {}, remove() {} } },
    button: { disabled: false },
    cover: {
      enter() {
        return arrival;
      }
    },
    video
  });
  try {
    const entry = player.start();
    await player.start();
    assert.ok(video.paused && player.entering && player.button.disabled);
    assert.deepEqual(starts, [0]);
    arrive();
    await entry;
    assert.equal(video.paused, false);
    assert.deepEqual(starts, [0, 0]);
    video.pause();
    video.currentTime = 11.3;
    player.button.disabled = false;
    await player.start();
    assert.deepEqual(starts, [0, 0, 11.3]);
  } finally {
    clearTimeout(player.busy);
  }
});
