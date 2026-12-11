import { useEffect, useState } from "react";
import { mediaUrl } from "./model.js";

// Extensions tried, in order, when a path is typed without one.
export const CANDIDATES = {
  // Upper-case variants too: hosting is case-sensitive and many files are .JPEG/.PNG.
  image: ["png", "PNG", "jpeg", "JPEG", "jpg", "JPG", "webp", "WEBP"],
  gif: ["gif", "GIF", "webp", "WEBP", "png", "PNG"],
  video: ["mp4", "MP4", "webm", "WEBM"],
  // Y-hover and loading animations: a video, or an animated WebP, PNG or GIF.
  anim: ["mp4", "MP4", "webm", "WEBM", "webp", "WEBP", "png", "PNG", "gif", "GIF"],
  // A picture that may be a still or an animated GIF (card pictures).
  picture: ["png", "PNG", "jpeg", "JPEG", "jpg", "JPG", "webp", "WEBP", "gif", "GIF"],
};
const VIDEO_EXT = /\.(mp4|webm)$/i;
export const hasExt = (file = "") => /\.[a-z0-9]+$/i.test(file.split("/").pop());
const isUrl = (file) => /^https?:\/\//i.test(file);

// Works from the dev server, GitHub Pages and file:// (no fetch needed).
function loads(url, isVideo) {
  return new Promise((resolve) => {
    const done = (ok) => {
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => done(false), 8000);
    try {
      const el = isVideo ? document.createElement("video") : new Image();
      if (isVideo) {
        el.preload = "metadata";
        el.onloadedmetadata = () => done(true);
      } else el.onload = () => done(true);
      el.onerror = () => done(false);
      el.src = url;
    } catch {
      done(false);
    }
  });
}

// One probe per file and type: every button or card that names the same file shares it.
// A finished probe stays (found or not) so the next use does not ask the server again.
const probes = new Map();
export function findExtension(file, type) {
  const key = `${type}:${file}`;
  if (!probes.has(key)) {
    probes.set(
      key,
      (async () => {
        for (const ext of CANDIDATES[type] || []) {
          if (await loads(mediaUrl({ type, file: `${file}.${ext}` }), VIDEO_EXT.test(ext))) return ext;
        }
        return null;
      })(),
    );
  }
  return probes.get(key);
}

/**
 * Resolves a typed path. With no extension it probes the candidates and uses
 * the first file found; until then (or if none exists) it uses the default.
 */
export function useMedia(type, rawFile = "") {
  const file = String(rawFile ?? "").trim();
  const needsProbe = !!file && !hasExt(file) && !isUrl(file) && !!CANDIDATES[type];
  const key = `${type}:${file}`;
  const [found, setFound] = useState({ key: "", ext: null });
  useEffect(() => {
    if (!needsProbe) return;
    let live = true;
    const timer = setTimeout(() => {
      findExtension(file, type)
        .catch(() => null)
        .then((ext) => {
          if (live) setFound({ key, ext });
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, needsProbe]);
  const ext = needsProbe && found.key === key ? found.ext : null;
  return { url: mediaUrl({ type, file: ext ? `${file}.${ext}` : file }), ext };
}
