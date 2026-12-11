import { useEffect, useRef, useState } from "react";

// Animated GIF, WebP and PNG (APNG). A "play once" image plays its animation and then
// stays on its last frame. Chrome and Edge read the frames with ImageDecoder. Where
// that is missing the image just keeps its own animation.
const MIME = { gif: "image/gif", webp: "image/webp", png: "image/png" };
const cache = new Map();

// Total length (ms), length of the last frame, and a still PNG of that frame.
export function animInfo(url) {
  if (!cache.has(url)) cache.set(url, readAnim(url));
  return cache.get(url);
}

async function readAnim(url) {
  const ext = (url.split(/[?#]/)[0].match(/\.(gif|webp|png)$/i) || [])[1]?.toLowerCase();
  if (!ext || typeof ImageDecoder === "undefined") return null;
  try {
    const data = await (await fetch(url)).arrayBuffer();
    const dec = new ImageDecoder({ data, type: MIME[ext] });
    await dec.tracks.ready;
    const n = dec.tracks.selectedTrack?.frameCount || 1;
    if (n <= 1) {
      dec.close();
      return { ms: 0, last: 0, still: url };
    }
    // Browsers treat a GIF delay under 10 ms as 100 ms; the same rule keeps the timing equal.
    const frameMs = (i, image) => {
      const d = (image.duration ?? 100000) / 1000;
      return d <= 10 ? 100 : d;
    };
    let ms = 0;
    let last = 0;
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      last = frameMs(i, image);
      ms += last;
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
    return { ms, last, still: blob ? URL.createObjectURL(blob) : url };
  } catch {
    return null;
  }
}

/**
 * An animated image that plays once. It shows its last frame from the moment that
 * frame starts. The parent remounts it (via `key`) to play again.
 */
export function PlayOnce({ url, className, style }) {
  const [info, setInfo] = useState(null);
  const [done, setDone] = useState(false);
  const started = useRef(0);
  useEffect(() => {
    let live = true;
    started.current = performance.now();
    setInfo(null);
    setDone(false);
    animInfo(url).then((r) => {
      if (live && r) setInfo(r);
    });
    return () => {
      live = false;
    };
  }, [url]);
  useEffect(() => {
    if (!info) return;
    const left = info.ms - info.last - (performance.now() - started.current);
    const t = setTimeout(() => setDone(true), Math.max(0, left));
    return () => clearTimeout(t);
  }, [info]);
  const src = done && info ? info.still : url;
  return <img className={className} style={style} src={src} alt="" />;
}
