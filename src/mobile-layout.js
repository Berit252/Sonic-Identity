// One coordinate system for the camera, six sample buttons and draggable area.
export function phoneLayout(width, headerBottom, controlsTop) {
  const pitch = Math.min(width / 6, 88);
  const y = controlsTop - 19 - pitch * 0.51;
  const top = Math.round(headerBottom + 3);
  const bottom = Math.round(y - pitch * 0.55 - 8);
  return { pitch, y, top, bottom, center: (top + bottom) / 2, height: Math.max(1, bottom - top) };
}

export function phoneSamples(width, layout) {
  const { pitch, y } = layout;
  return Array.from({ length: 6 }, (_, i) => ({
    x: width / 2 + pitch * (i - 2.5),
    y,
    depth: 37.8 + 0.45 * (i % 3),
    size: pitch * 0.75
  }));
}

// Keep the loose block above the controls, with a reachable centre after rotation.
export function limitY(y, height, layout) {
  if (!layout) return y;
  const inset = Math.min(20, layout.height / 5);
  return Math.max(1 - 2 * (layout.bottom - inset) / height,
    Math.min(1 - 2 * (layout.top + inset) / height, y));
}

export function soundY(y, height, layout) {
  if (!layout) return y;
  const max = limitY(1, height, layout);
  const min = limitY(-1, height, layout);
  return Math.max(-1, Math.min(1, (y - min) * 2 / (max - min) - 1));
}
