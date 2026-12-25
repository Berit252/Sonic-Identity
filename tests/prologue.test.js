import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { OrthographicCamera, Quaternion, Scene, Vector2, Vector3, Vector4 } from 'three';
import { filmZoom, matchFrame, previewWidth } from '../src/framing.js';
import { matchCamera, previewPose } from '../src/film-camera.js';
import { filmHeight, useFollow } from '../src/prologue.js';
import { SoundField } from '../src/monitor.js';

const sizes = [[320, 568], [390, 844], [703, 899], [1280, 720], [1920, 1080], [2560, 1080]];

test('mobile playback selects the matching MP4, WebM and closing still', () => {
  for (const [w,h,touch] of [[390,844,true],[932,430,true],[320,568,false],[768,1024,true]]) {
    assert.equal(useFollow(w,h,touch), true);
  }
  assert.equal(useFollow(1440,900,false), false);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const ext of ['mp4','webm','webp']) {
    const path = '/intro/Echo-07-iPhone-Follow.' + ext;
    assert.ok(html.includes(path));
    const data = readFileSync(new URL('../public' + path, import.meta.url));
    if (ext === 'webp') {
      assert.equal(data.readUInt16LE(26), 720);
      assert.equal(data.readUInt16LE(28), 1566);
    } else {
      assert.ok(data.length > 1e6 && data.length < 20e6);
      if (ext === 'mp4') {
        assert.ok(data.indexOf('moov') > 0 && data.indexOf('moov') < data.indexOf('mdat'));
        const avc = data.indexOf('avcC');
        assert.ok(avc > 0 && html.includes('avc1.' + data.toString('hex', avc + 5, avc + 8)));
      }
    }
  }
});

test('Follow frame 720 matches the lid and body in portrait and after rotation', () => {
  // Six bevel intersections projected by the source Blender camera at 1206 x 2622.
  const corners = [
    [-4.8, 1.009, -1.62, 394.666, 914.672], [-4.8, 1.009, 1.62, 125.919, 1031.117],
    [4.8, 1.009, -1.62, 1083.713, 1394.001], [4.8, 1.009, 1.62, 797.635, 1568.186],
    [4.8, -1.009, 1.62, 787.943, 1742.923], [-4.8,-1.009, 1.62, 145.414, 1196.455]
  ];
  for (const [w,h] of [[320,568],[390,844],[430,932],[844,390],[1206,2622]]) {
    const aspect = w/h;
    const cam = new OrthographicCamera(-9*aspect, 9*aspect, 9, -9, .1, 120);
    cam.position.set(22, 21, 30);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const fit = Math.min(w / 720, h / 1566);
    for (const t of [0,.1,.25,.32]) {
      const pose = matchFrame(w, h, t, false, true);
      assert.equal(pose.release, 0);
      assert.equal(pose.scale, 1);
      const position = new Vector3(), rotation = new Quaternion();
      const length = pose.width * 2 * cam.right / w;
      cam.updateProjectionMatrix();
      matchCamera(cam, length, 1, true);
      previewPose(cam, length, .3, new Quaternion(), 1, position, rotation, true);
      for (const [x,y,z,u,v] of corners) {
        const vertex = new Vector3(x,y,z).multiplyScalar(length/9.6);
        vertex.applyQuaternion(rotation).add(position).project(cam);
        const dx = vertex.x*w/2 - (u - 603)*720/1206*fit;
        const dy = vertex.y*h/2 - (1311 - v)*1566/2622*fit;
        assert.ok(Math.hypot(dx, dy) < .75, 'corner error ' + Math.hypot(dx, dy));
        assert.ok(Math.abs(vertex.z) < 1);
      }
    }
    const end = matchFrame(w,h,1,false,true);
    assert.equal(end.release,1);
    assert.equal(end.opacity,0);
    assert.ok(Math.abs(end.width-previewWidth(w,h)) < 1e-6);
  }
});

test('the opening uses a single appropriate resolution before playback', () => {
  const slow = { downlink: 5, effectiveType: '4g' };
  assert.equal(filmHeight(390, 844, 3, undefined, true), 720);
  assert.equal(filmHeight(2560, 1440, 1, { saveData: true }, true), 720);
  assert.equal(filmHeight(1920, 1080, 1, slow, false), 720);
  assert.equal(filmHeight(1920, 1080, 1, undefined, true), 1080);
  assert.equal(filmHeight(2560, 1080, 1, undefined, true), 1080);
  assert.equal(filmHeight(2560, 1440, 1, undefined, false), 1080);
  assert.equal(filmHeight(1280, 720, 2, { downlink: 20 }, false), 1440);
  assert.equal(filmHeight(2560, 1440, 1, slow, true), 1440);
});

test('Echo-07 ships streamable MP4s, a WebM fallback and the matching last frame', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const film = html.match(/<video id="film"[^>]*>/)[0];
  assert.match(film, /playsinline/);
  assert.doesNotMatch(film, /\b(?:muted|autoplay|loop)\b/);
  assert.match(html, /<section id="opening"[^>]*hidden>/);
  assert.doesNotMatch(html, /Echo-04/);
  assert.match(film, /preload="none"/);
  for (const [suffix, maxMB] of [['-light.mp4', 8], ['.mp4', 18], ['-2K.mp4', 40], ['.webm', 18], ['.webp', 0.4]]) {
    const path = '/intro/Echo-07' + suffix;
    assert.ok(html.includes(path));
    const file = new URL('../public' + path, import.meta.url);
    const bytes = statSync(file).size;
    assert.ok(bytes > 100000 && bytes < maxMB * 1e6);
    if (suffix.endsWith('.mp4')) {
      const data = readFileSync(file);
      const index = data.indexOf('moov');
      assert.ok(index > 0 && index < data.indexOf('mdat'));
      const avc = data.indexOf('avcC');
      assert.ok(avc > 0 && html.includes('avc1.' + data.toString('hex', avc + 5, avc + 8)));
    }
    if (suffix === '.webp') {
      const data = readFileSync(file);
      assert.equal(data.toString('ascii', 8, 12), 'WEBP');
      assert.equal(data.readUInt16LE(26), 2560);
      assert.equal(data.readUInt16LE(28), 1440);
    }
  }
});

test('the wide shot only reframes after the lid closes and scales smoothly to the editor', () => {
  for (const [w, h] of sizes) {
    assert.equal(filmZoom(w, h, 24.5), 1);
    const zoom = filmZoom(w, h, 27);
    const start = matchFrame(w, h, 0);
    const end = matchFrame(w, h, 1);
    const direction = Math.sign(end.width - start.width);
    assert.equal(start.scale, zoom);
    assert.equal(start.opacity, 1);
    assert.equal(end.opacity, 0);
    assert.equal(end.release, 1);
    assert.ok(Math.abs(end.width - previewWidth(w, h)) < 1e-6);
    let prev = start;
    for (let n = 1; n <= 100; ++n) {
      const p = matchFrame(w, h, n / 100);
      assert.ok((p.width - prev.width) * direction >= 0 && p.opacity <= prev.opacity);
      assert.ok(Math.abs(p.scale / p.width - start.scale / start.width) < 1e-6);
      if (p.opacity > 0) assert.equal(p.release, 0);
      prev = p;
    }
    assert.equal(matchFrame(w, h, 0.5, true).width, previewWidth(w, h));
  }
});

test('the GLB corners project onto the closing shot under the moving game camera', () => {
  // Corner intersections before rounding, measured in pixels in the 1080p shot.
  const corners = [
    [-4.8, 1.009, -1.62, 646, 270], [-4.8, 1.009, 1.62, 485, 403],
    [4.8, 1.009, -1.62, 1436, 483], [4.8, 1.009, 1.62, 1316, 648],
    [-4.8, -1.009, 1.62, 500, 557], [4.8, -1.009, 1.62, 1303, 812]
  ];
  for (const [w, h] of sizes) {
    const a = w / h;
    const cam = new OrthographicCamera(-9 * a, 9 * a, 9, -9, 0.1, 120);
    cam.position.set(24, 20, 31);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    for (const t of [0, 0.25, 0.5]) {
      const pose = matchFrame(w, h, t);
      const length = pose.width * 2 * cam.right / w;
      const position = new Vector3(), rotation = new Quaternion();
      cam.updateProjectionMatrix();
      matchCamera(cam, length, 1);
      previewPose(cam, length, 0.05, new Quaternion(), 1, position, rotation);
      const fit = Math.min(w / 1920, h / 1080) * pose.scale;
      for (const [x, y, z, u, v] of corners) {
        const vertex = new Vector3(x, y, z).multiplyScalar(length / 9.6);
        vertex.applyQuaternion(rotation).add(position).project(cam);
        assert.ok(Math.abs(vertex.x * w / 2 - (u - 960) * fit) < 1);
        assert.ok(Math.abs(vertex.y * h / 2 - (540 - v) * fit) < 1);
        assert.ok(Math.abs(vertex.z) < 1);
      }
    }
  }
});

test('the background and sweep share the reveal, pointer and block depth across aspect ratios', () => {
  const uniforms = {
    uDepth: { value: null }, uOpen: { value: 0 }, uResolution: { value: new Vector2() },
    uTilt: {}, uImprint: {}, uLines: {}, uSpectra: {},
    uLeft: { value: new Vector4() }, uRight: { value: new Vector4() }
  };
  const stage = {
    smoothPointer: new Vector2(), gradePass: { uniforms }, foregroundDustScene: new Scene()
  };
  const field = new SoundField(stage, new Uint8Array(240 * 4));
  const mesh = field.scope.mesh;
  const lens = mesh.material.uniforms;
  assert.equal(mesh.parent, stage.foregroundDustScene);
  assert.equal(lens.uTilt.value, stage.smoothPointer);
  assert.equal(lens.uDepth, uniforms.uDepth);
  assert.equal(lens.uOpen, uniforms.uOpen);
  assert.equal(lens.uOpen.value, 0);
  uniforms.uOpen.value = 1;
  assert.equal(lens.uOpen.value, 1);
  assert.equal(mesh.material.depthWrite, false);
  assert.equal(field.lines.image.data, field.raster.lines);
  assert.equal(field.spectra.image.data, field.raster.spectra);
  const idleVersions = [field.lines.version, field.spectra.version, field.scope.edge.version];
  for (const [w, h] of sizes) {
    for (const dpr of [0.85, 1, 1.5]) {
      const width = w * dpr, height = h * dpr;
      uniforms.uResolution.value.set(width, height);
      field.scope.resize(w, h, w <= h, dpr);
      const half = lens.uSize.value;
      assert.ok(half.x > 0 && half.y > 0);
      assert.ok(2 * half.x < width && 2 * half.y < height);
      field.update(null, 1 / 60, false, false);
    }
  }
  assert.deepEqual([field.lines.version, field.spectra.version, field.scope.edge.version], idleVersions);
});
