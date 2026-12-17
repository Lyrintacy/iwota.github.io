// The outline of a transparent picture: the convex hull of its opaque pixels, resampled to
// a number of points. Coordinates are % of the picture's box (0-100).

/** Convex hull of integer points (monotone chain), counter-clockwise. */
export function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** n points spaced evenly along the hull's outline (by length). */
export function resampleHull(hull, n) {
  if (hull.length < 3) return hull;
  const count = Math.max(3, Math.round(n));
  const ring = [...hull, hull[0]];
  const lens = [];
  let total = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const d = Math.hypot(ring[i + 1][0] - ring[i][0], ring[i + 1][1] - ring[i][1]);
    lens.push(d);
    total += d;
  }
  const out = [];
  for (let k = 0; k < count; k++) {
    let target = (k / count) * total;
    let i = 0;
    while (i < lens.length - 1 && target > lens[i]) {
      target -= lens[i];
      i++;
    }
    const t = lens[i] ? target / lens[i] : 0;
    const x = ring[i][0] + (ring[i + 1][0] - ring[i][0]) * t;
    const y = ring[i][1] + (ring[i + 1][1] - ring[i][1]) * t;
    out.push([Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  }
  return out;
}

/** Outline of a loaded picture's opaque pixels, in % of its box (null if there are none). */
export function alphaOutline(img, maxSide = 96) {
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  if (!w0 || !h0) return null;
  const scale = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(2, Math.round(w0 * scale));
  const h = Math.max(2, Math.round(h0 * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const opaque = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 127) opaque.push([x, y]);
  if (opaque.length < 3) return null;
  return convexHull(opaque).map(([x, y]) => [(x / w) * 100, (y / h) * 100]);
}
