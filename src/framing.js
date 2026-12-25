// Reserve the lower part for the editor, or the right half on a short phone.
export function editorFrame(w, h) {
  const side = w > h && h <= 540;
  return {
    width: Math.max(1, side ? Math.min(w * .41, h * .81) : Math.min(w * .82, h * .74)),
    x: side ? .245 : .5,
    y: side ? .5 : Math.min(.35, .27 + (h - 500) / 3200)
  };
}

export function previewWidth(width, height) {
  return editorFrame(width, height).width;
}

export function ease(t, a, b) {
  const x = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return x * x * x * (x * (6 * x - 15) + 10);
}

const fittedWidth = (w, h) => Math.max(1, Math.min(w, h * 16 / 9));
export function filmZoom(w, h, seconds) {
  const crop = Math.min(1.33, Math.max(1, previewWidth(w, h) / (0.375 * fittedWidth(w, h))));
  return 1 + (crop - 1) * ease(seconds, 24.78, 26.3);
}

// Original 60 mm camera with a 36 mm gate. The GLB has the same aspect
// ratio as the 9.60 × 3.24 × 2.018 case in the closing Blender shot.
export const pitch = 34.5 * Math.PI / 180;
export const yaw = -27.5 * Math.PI / 180;
const dx = -0.105, dy = 0.208;
const x = dx * Math.cos(yaw);
const y = dy * Math.cos(pitch) + dx * Math.sin(yaw) * Math.sin(pitch);
const z = dy * Math.sin(pitch) - dx * Math.sin(yaw) * Math.cos(pitch);
const range = 34.35 - z;
export const filmCenter = { x: x / 9.6, y: y / 9.6, distance: range / 9.6 };

// Frame 720 of the Follow camera. The Blender box centre (0,0,-3.652)
// relative to the camera target (.282,.149,-3.85), in glTF Y-up axes.
export const followPitch = 39.8 * Math.PI / 180;
export const followYaw = -50.25 * Math.PI / 180;
const sx = Math.sin(followPitch), cx = Math.cos(followPitch);
const sy = Math.sin(followYaw), cy = Math.cos(followYaw);
const along = .282 * sy + .149 * cy;
export const followCenter = {
  x: (-.282 * cy + .149 * sy) / 9.6,
  y: (.198 * cx - along * sx) / 9.6,
  distance: (28.96 - (.198 * sx + along * cx)) / 9.6
};

export function matchFrame(w, h, t, reduced = false, follow = false) {
  const zoom = follow ? 1 : filmZoom(w, h, 27);
  const target = previewWidth(w, h);
  const shotWidth = follow
    ? Math.min(w, h * 720 / 1566) * (28.96 / 11.13) / followCenter.distance
    : fittedWidth(w, h) * zoom * (60 / 36) / filmCenter.distance;
  const fade = follow ? .33 : .54;
  const width = reduced ? target : shotWidth + (target - shotWidth) * ease(t, follow ? fade : 0, 1);
  return {
    follow,
    width,
    scale: reduced ? zoom : zoom * (width / shotWidth),
    opacity: 1 - ease(t, 0.025, reduced ? 1 : fade),
    // Both silhouettes must still match for the entire dissolve.
    release: reduced ? 1 : ease(t, fade, 1)
  };
}
