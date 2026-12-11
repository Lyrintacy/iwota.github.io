import { useEffect, useRef, useState } from "react";

// Animated GIF, WebP and PNG (APNG). A "play once" image plays its animation and then
// shows its last frame. The length comes from the file's own frame delays, which read
// in every browser. The frame to show is either a PNG the user gave (works everywhere)
// or, when none is given, the last frame read with ImageDecoder (Chrome and Edge only).
const cache = new Map();
const MIME = { gif: "image/gif", webp: "image/webp", png: "image/png" };

const u16le = (b, o) => b[o] | (b[o + 1] << 8);
const u24le = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u32be = (b, o) => ((b[o] << 24) >>> 0) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
const u16be = (b, o) => (b[o] << 8) | b[o + 1];
const fourcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

// Summary of frame delays (ms). Browsers treat a very short delay as 100 ms; so do we.
function summarise(frames) {
  const ms = frames.reduce((a, d) => a + d, 0);
  return { ms, last: frames[frames.length - 1] };
}

function gifTiming(b) {
  let p = 13;
  if (b[10] & 0x80) p += 3 * 2 ** ((b[10] & 7) + 1);
  const frames = [];
  let delay = 0;
  while (p < b.length) {
    const t = b[p++];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[p++];
      if (label === 0xf9 && b[p] === 4) delay = u16le(b, p + 2);
      while (p < b.length && b[p]) p += b[p] + 1;
      p++;
    } else if (t === 0x2c) {
      const packed = b[p + 8];
      p += 9;
      if (packed & 0x80) p += 3 * 2 ** ((packed & 7) + 1);
      p++;
      while (p < b.length && b[p]) p += b[p] + 1;
      p++;
      frames.push(delay <= 1 ? 100 : delay * 10);
      delay = 0;
    } else break;
  }
  return frames.length > 1 ? summarise(frames) : null;
}

function webpTiming(b) {
  const frames = [];
  let p = 12;
  while (p + 8 <= b.length) {
    const size = u32le(b, p + 4);
    // ANMF: frame X, Y, width, height (12 bytes), then the 3-byte frame duration.
    if (fourcc(b, p) === "ANMF") frames.push(u24le(b, p + 8 + 12) || 100);
    p += 8 + size + (size & 1);
  }
  return frames.length > 1 ? summarise(frames) : null;
}

function pngTiming(b) {
  const frames = [];
  let p = 8;
  while (p + 8 <= b.length) {
    const len = u32be(b, p);
    const id = fourcc(b, p + 4);
    // fcTL: sequence, size, offset (20 bytes), then delay numerator and denominator.
    if (id === "fcTL") {
      const num = u16be(b, p + 8 + 20);
      const den = u16be(b, p + 8 + 22);
      frames.push(Math.round((1000 * num) / (den || 100)) || 100);
    }
    if (id === "IEND") break;
    p += 12 + len;
  }
  return frames.length > 1 ? summarise(frames) : null;
}

async function bytesOf(url) {
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

// Length of an animation, from the file itself. Null for a still or an unknown file.
const timings = new Map();
export function animTiming(url) {
  if (!timings.has(url)) {
    timings.set(
      url,
      (async () => {
        const ext = (url.split(/[?#]/)[0].match(/\.(gif|webp|png)$/i) || [])[1]?.toLowerCase();
        if (!ext) return null;
        try {
          const b = await bytesOf(url);
          if (ext === "gif") return gifTiming(b);
          if (ext === "webp") return webpTiming(b);
          return pngTiming(b);
        } catch {
          return null;
        }
      })(),
    );
  }
  return timings.get(url);
}

// Last frame as a PNG, read by the browser. Chrome and Edge only; null elsewhere.
const autos = new Map();
export function animAuto(url) {
  if (!autos.has(url)) autos.set(url, readAuto(url));
  return autos.get(url);
}

async function readAuto(url) {
  const ext = (url.split(/[?#]/)[0].match(/\.(gif|webp|png)$/i) || [])[1]?.toLowerCase();
  if (!ext || typeof ImageDecoder === "undefined") return null;
  try {
    const dec = new ImageDecoder({ data: await bytesOf(url), type: MIME[ext] });
    await dec.tracks.ready;
    const n = dec.tracks.selectedTrack?.frameCount || 1;
    if (n <= 1) {
      dec.close();
      return { ms: 0, last: 0, still: url };
    }
    const frames = [];
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      const d = (image.duration ?? 100000) / 1000;
      frames.push(d <= 10 ? 100 : d);
      image.close();
    }
    const { image } = await dec.decode({ frameIndex: n - 1 });
    const canvas = document.createElement("canvas");
    canvas.width = image.displayWidth;
    canvas.height = image.displayHeight;
    canvas.getContext("2d").drawImage(image, 0, 0);
    image.close();
    dec.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    return { ...summarise(frames), still: blob ? URL.createObjectURL(blob) : null };
  } catch {
    return null;
  }
}

/**
 * An animated image that plays once, then shows `still` (a PNG of the last frame) or,
 * if none is given, the last frame the browser reads. The parent remounts it (via `key`)
 * to play again.
 */
export function PlayOnce({ url, still = "", className, style, onEnded }) {
  const [timing, setTiming] = useState(null);
  const [freeze, setFreeze] = useState("");
  const [done, setDone] = useState(false);
  const started = useRef(0);
  useEffect(() => {
    let live = true;
    started.current = performance.now();
    setTiming(null);
    setFreeze(still || "");
    setDone(false);
    animTiming(url).then((t) => {
      if (!live) return;
      // Not an animation (or its length is unknown): it is already at its end.
      if (t) setTiming(t);
      else setDone(true);
    });
    if (!still)
      animAuto(url).then((a) => {
        if (!live || !a) return;
        setFreeze(a.still || "");
        setTiming((t) => t || { ms: a.ms, last: a.last });
      });
    return () => {
      live = false;
    };
  }, [url, still]);
  useEffect(() => {
    if (!timing || !freeze) return;
    const left = timing.ms - timing.last - (performance.now() - started.current);
    const t = setTimeout(() => setDone(true), Math.max(0, left));
    return () => clearTimeout(t);
  }, [timing, freeze]);
  const endRef = useRef(onEnded);
  endRef.current = onEnded;
  useEffect(() => {
    if (done) endRef.current?.();
  }, [done]);
  const src = done && freeze ? freeze : url;
  return <img className={className} style={style} src={src} alt="" />;
}
