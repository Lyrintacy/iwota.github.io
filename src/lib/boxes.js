// Procedural motion for text boxes ({box<bg>-<fg>:...} in the text markup).
// Each box has a seed; its wander, tilt and edge shape come from that seed, so every
// box moves its own way and the same text always moves the same way.
// The motion is CSS keyframes: a transform on the box and a clip-path on its background.

const PERIOD_MS = [3200, 6400]; // a box's loop length, chosen by its seed
const POINTS = 8; // corners and edge midpoints of the box's outline

// A small seeded random generator (mulberry32). Same seed, same numbers.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number from a string (FNV-1a). Used for a box's seed. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * The keyframes of one box. `name` is a unique class name for the box.
 * Returns CSS text: a move keyframe set, a shape keyframe set, and the rules that use them.
 */
export function boxCss(name, seed) {
  const r = rng(seed);
  const period = Math.round(PERIOD_MS[0] + r() * (PERIOD_MS[1] - PERIOD_MS[0]));
  const frames = 4; // keyframes at 0, 1/3, 2/3 of the loop, then back to the first
  const moves = [];
  const shapes = [];
  for (let f = 0; f <= frames; f++) {
    const at = (f / frames) * 100;
    const dx = (r() * 2 - 1) * 2.2; // px in text units, moves slightly
    const dy = (r() * 2 - 1) * 1.6;
    const rot = (r() * 2 - 1) * 2.2; // degrees
    moves.push(`${at.toFixed(1)}% { transform: translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) rotate(${rot.toFixed(2)}deg); }`);
    // The outline: corners and edge midpoints, each pushed a little in or out, so the edges are uneven.
    const pts = [];
    const base = [
      [0, 0], [50, 0], [100, 0], [100, 50], [100, 100], [50, 100], [0, 100], [0, 50],
    ];
    for (let k = 0; k < POINTS; k++) {
      const [bx, by] = base[k];
      const jx = (r() * 2 - 1) * 4;
      const jy = (r() * 2 - 1) * 6;
      // Points on the edge stay on it; corners and midpoints move in both directions.
      const x = Math.min(100, Math.max(0, bx + (bx === 0 ? Math.abs(jx) : bx === 100 ? -Math.abs(jx) : jx)));
      const y = Math.min(100, Math.max(0, by + (by === 0 ? Math.abs(jy) : by === 100 ? -Math.abs(jy) : jy)));
      pts.push(`${x.toFixed(1)}% ${y.toFixed(1)}%`);
    }
    shapes.push(`${at.toFixed(1)}% { clip-path: polygon(${pts.join(", ")}); }`);
  }
  return [
    `@keyframes ${name}-move { ${moves.join(" ")} }`,
    `@keyframes ${name}-shape { ${shapes.join(" ")} }`,
    `.${name} { animation: ${name}-move ${period}ms ease-in-out infinite alternate; }`,
    `.${name}::before { animation: ${name}-shape ${period}ms ease-in-out infinite alternate; }`,
    // An inner fill with the same moving outline: a box with a border looks like a wobbly edge.
    `.${name} > .box-inner { position: absolute; inset: var(--box-inset, 0px); z-index: -1; background: var(--box-inner-bg, transparent); animation: ${name}-shape ${period}ms ease-in-out infinite alternate; }`,
  ].join("\n");
}

/**
 * The rough outline behind a picture: points around the box (in % of the box), joined in
 * order. `n` is the level of detail. The four corners are always points. With `noise`, each
 * point moves on its own (seeded), like the text boxes' uneven edges.
 */
export function roughPoints(n = 8, seed = 1, noise = false) {
  const r = rng(seed);
  const want = Math.max(4, Math.round(Number(n) || 8));
  const angles = new Set([45, 135, 225, 315]);
  for (let k = 0; k < want; k++) angles.add(Math.round((k * 360) / want) % 360);
  const pts = [...angles].sort((a, b) => a - b).map((deg) => {
    const rad = (deg * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    // Where the ray from the centre meets the box's edge.
    const t = Math.min(Math.abs(dx) > 1e-9 ? 50 / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-9 ? 50 / Math.abs(dy) : Infinity);
    let x = 50 + dx * t;
    let y = 50 + dy * t;
    if (noise) {
      x += (r() * 2 - 1) * 4;
      y += (r() * 2 - 1) * 4;
    }
    return [Math.min(100, Math.max(0, x)), Math.min(100, Math.max(0, y))];
  });
  return pts.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

/**
 * Keyframes that wiggle the rough outline: it turns a little and shifts, and its points
 * move (the same number of points in every frame, so the shape animates smoothly).
 */
export function roughCss(name, seed, pts, toCss = (x, y) => `${x.toFixed(1)}% ${y.toFixed(1)}%`) {
  const r = rng(seed ^ 0x9e3779b9);
  const period = Math.round(PERIOD_MS[0] + r() * (PERIOD_MS[1] - PERIOD_MS[0]));
  const frames = 4;
  const moves = [];
  const shapes = [];
  for (let f = 0; f <= frames; f++) {
    const at = (f / frames) * 100;
    const rot = (r() * 2 - 1) * 2;
    const dx = (r() * 2 - 1) * 1.5;
    const dy = (r() * 2 - 1) * 1.5;
    moves.push(`${at.toFixed(1)}% { transform: translate(${dx.toFixed(2)}%, ${dy.toFixed(2)}%) rotate(${rot.toFixed(2)}deg); }`);
    const frame = pts.map(([x, y]) => {
      const jx = Math.min(100, Math.max(0, x + (r() * 2 - 1) * 2.5));
      const jy = Math.min(100, Math.max(0, y + (r() * 2 - 1) * 2.5));
      return toCss(jx, jy);
    });
    shapes.push(`${at.toFixed(1)}% { clip-path: polygon(${frame.join(", ")}); }`);
  }
  return [
    `@keyframes ${name}-move { ${moves.join(" ")} }`,
    `@keyframes ${name}-shape { ${shapes.join(" ")} }`,
    `.${name} { animation: ${name}-move ${period}ms ease-in-out infinite alternate, ${name}-shape ${period}ms ease-in-out infinite alternate; }`,
  ].join("\n");
}

/** Jitter each point on its own (seeded), as the point noise of the text boxes does. */
export function jitterPoints(pts, seed) {
  const r = rng(seed);
  return pts.map(([x, y]) => [
    Math.min(100, Math.max(0, x + (r() * 2 - 1) * 4)),
    Math.min(100, Math.max(0, y + (r() * 2 - 1) * 4)),
  ]);
}
