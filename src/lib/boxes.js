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
 * The default outline: a square with a few points. The four corners are always points; the
 * other points (n - 4) are spread along the sides. With `noise`, each point moves on its own
 * (seeded), like the text boxes' uneven edges. Coordinates are % of the picture's box.
 */
export function squarePoints(n = 8, seed = 1, noise = false) {
  const r = rng(seed);
  const want = Math.max(4, Math.round(Number(n) || 8));
  const extra = want - 4;
  const C = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const pts = [];
  for (let s = 0; s < 4; s++) {
    const [ax, ay] = C[s];
    const [bx, by] = C[(s + 1) % 4];
    pts.push([ax, ay]);
    const k = Math.floor(extra / 4) + (s < extra % 4 ? 1 : 0);
    for (let j = 1; j <= k; j++) {
      const t = j / (k + 1);
      pts.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
  }
  const out = pts.map(([x, y]) => {
    if (noise) {
      x += (r() * 2 - 1) * 4;
      y += (r() * 2 - 1) * 4;
    }
    return [Math.min(100, Math.max(0, x)), Math.min(100, Math.max(0, y))];
  });
  return out.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

/**
 * Motion for the outline. `rotate` turns it back and forth by up to `maxMove` degrees.
 * `wiggle` moves each point by up to `maxMove` px from where it sits. `pointCss(x, y, dx, dy)`
 * gives the CSS for a point at (x, y) % of the picture, shifted by dx, dy px. `shift` is a CSS
 * transform that moves the whole outline (the horizontal and vertical offsets); it is kept while rotating.
 */
export function boxMotionCss(name, seed, pts, { rotate = false, wiggle = false, maxMove = 4, pointCss, shift = "" }) {
  const r = rng(seed ^ 0x9e3779b9);
  const period = Math.round(PERIOD_MS[0] + r() * (PERIOD_MS[1] - PERIOD_MS[0]));
  const m = Math.max(0, Number(maxMove) || 0);
  const frames = 4;
  const moves = [];
  const shapes = [];
  for (let f = 0; f <= frames; f++) {
    const at = ((f / frames) * 100).toFixed(1);
    if (rotate) {
      const a = (r() * 2 - 1) * m;
      moves.push(`${at}% { transform: ${shift} rotate(${a.toFixed(2)}deg); }`);
    }
    if (wiggle) {
      const frame = pts.map(([x, y]) => pointCss(x, y, (r() * 2 - 1) * m, (r() * 2 - 1) * m));
      shapes.push(`${at}% { clip-path: polygon(${frame.join(", ")}); }`);
    }
  }
  const out = [];
  const anims = [];
  if (rotate) {
    out.push(`@keyframes ${name}-move { ${moves.join(" ")} }`);
    anims.push(`${name}-move ${period}ms ease-in-out infinite alternate`);
  }
  if (wiggle) {
    out.push(`@keyframes ${name}-shape { ${shapes.join(" ")} }`);
    anims.push(`${name}-shape ${period}ms ease-in-out infinite alternate`);
  }
  if (anims.length) out.push(`.${name} { animation: ${anims.join(", ")}; }`);
  return out.join("\n");
}

/** Jitter each point on its own (seeded), as the point noise of the text boxes does. */
export function jitterPoints(pts, seed) {
  const r = rng(seed);
  return pts.map(([x, y]) => [
    Math.min(100, Math.max(0, x + (r() * 2 - 1) * 4)),
    Math.min(100, Math.max(0, y + (r() * 2 - 1) * 4)),
  ]);
}
