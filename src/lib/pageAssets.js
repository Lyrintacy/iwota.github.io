import { findExtension, hasExt } from "./media.js";
import { cardsOf, mediaUrl } from "./model.js";

// Every file a page needs: pictures, GIFs, thumbnails, posters, textures, button cards,
// hover animations, the loading GIF and the site's font files. Names without an extension
// are resolved to the file that exists. Videos are not listed: the browser streams them
// when they play, so they are never downloaded whole before the page shows.
const VIDEO_FILE = /\.(mp4|webm)$/i;

// The first screen: the first two sections, plus items that are not in a section (side
// pictures, shown beside every section). Everything else loads in the background.
const FIRST_SECTIONS = 2;

function fileList(page, site, loadingGif) {
  const out = []; // { file, type, first }
  const firstSections = new Set((page.sections || []).slice(0, FIRST_SECTIONS).map((s) => s.id));
  const add = (file, type, first) => {
    const f = String(file || "").trim();
    if (!f || /^https?:\/\//i.test(f) || type === "video") return;
    out.push({ file: f, type, first });
  };
  for (const it of page.items || []) {
    const first = !it.parent || firstSections.has(it.parent);
    const main = it.type === "video" ? "video" : it.type === "gif" ? "gif" : "image";
    add(it.file, main, first);
    add(it.thumbnail, "image", first);
    add(it.poster, "image", first);
    if (it.yHover?.on) {
      add(it.yHover.open, "anim", false);
      add(it.yHover.close, "anim", false);
      add(it.yHover.openStill, "image", false);
      add(it.yHover.closeStill, "image", false);
    }
    for (const c of cardsOf(it.fx)) {
      add(c.file, VIDEO_FILE.test(c.file || "") ? "video" : "picture", false);
      add(c.thumbnail, "image", false);
    }
  }
  for (const s of page.sections || []) add(s.texture?.file, "image", firstSections.has(s.id));
  add(loadingGif, "anim", true);
  return out;
}

// Font files (public/fonts) of the site.
function fontUrls(site) {
  return (site.fonts || [])
    .filter((f) => f.file)
    .map((f) => `fonts/${encodeURI(String(f.file).replace(/^\/+/, "").replace(/^fonts\//, ""))}`);
}

/**
 * The files a page needs, split into { first, rest } (both lists of URLs, without
 * duplicates: a picture used several times is listed once).
 */
export async function pageAssetPlan(page, site, loadingGif = "") {
  const first = new Set(fontUrls(site));
  const rest = new Set();
  for (const { file, type, first: isFirst } of fileList(page, site, loadingGif)) {
    let name = file;
    if (!hasExt(name)) {
      const ext = await findExtension(name, type).catch(() => null);
      if (!ext) continue;
      name = `${name}.${ext}`;
    }
    const u = mediaUrl({ type, file: name });
    if (!u) continue;
    (isFirst ? first : rest).add(u);
  }
  for (const u of first) rest.delete(u);
  return { first: [...first], rest: [...rest] };
}

/** Every URL the page needs (first screen and rest), without duplicates. */
export async function pageAssetUrls(page, site, loadingGif = "") {
  const { first, rest } = await pageAssetPlan(page, site, loadingGif);
  return [...new Set([...first, ...rest])];
}

/**
 * Whether a file has to load: it exists on the site and is not in the browser's cache.
 * A file that is missing (404) does not count, since waiting for it would never end.
 */
export async function needsLoad(url) {
  if (/^https?:\/\//i.test(url)) return false;
  const cached = await fetch(url, { cache: "only-if-cached", mode: "same-origin" }).then(
    (r) => {
      r.body?.cancel().catch(() => {});
      return r.ok;
    },
    () => false,
  );
  if (cached) return false;
  return fetch(url, { method: "HEAD", mode: "same-origin", cache: "no-store" }).then(
    (r) => r.ok,
    () => false,
  );
}

/** Loads a site file fully, so the browser keeps it in its cache. Resolves when done. */
export function loadFile(url) {
  if (/^https?:\/\//i.test(url)) return new Promise((resolve) => {
    const im = new Image();
    im.onload = im.onerror = () => resolve();
    im.src = url;
  });
  return fetch(url).then((r) => r.blob()).then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Loads a list of files, a few at a time (batched, so the browser is not flooded).
 * onProgress(done, total) runs after each file. Resolves when all are loaded.
 */
export function loadAll(urls, limit = 6, onProgress = () => {}) {
  const list = [...new Set(urls)];
  return new Promise((resolve) => {
    if (list.length === 0) {
      resolve();
      return;
    }
    let next = 0;
    let active = 0;
    let done = 0;
    const pump = () => {
      while (active < limit && next < list.length) {
        const u = list[next++];
        active++;
        loadFile(u).then(() => {
          active--;
          done++;
          onProgress(done, list.length);
          if (done === list.length) resolve();
          else pump();
        });
      }
    };
    pump();
  });
}
