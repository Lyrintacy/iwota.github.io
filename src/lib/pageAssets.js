import { findExtension, hasExt } from "./media.js";
import { cardsOf, mediaUrl } from "./model.js";

// Every file a page needs: pictures, GIFs, videos, thumbnails, posters, textures,
// button cards (their pictures and videos), hover animations, the loading GIF and the
// site's font files. Names without an extension are resolved to the file that exists.
const VIDEO_FILE = /\.(mp4|webm)$/i;

function fileList(page, site, loadingGif) {
  const out = []; // { file, type }
  const add = (file, type) => {
    const f = String(file || "").trim();
    if (f && !/^https?:\/\//i.test(f)) out.push({ file: f, type });
  };
  for (const it of page.items || []) {
    const main = it.type === "video" ? "video" : it.type === "gif" ? "gif" : "image";
    add(it.file, main);
    add(it.thumbnail, "image");
    add(it.poster, "image");
    if (it.yHover?.on) {
      add(it.yHover.open, "anim");
      add(it.yHover.close, "anim");
      add(it.yHover.openStill, "image");
      add(it.yHover.closeStill, "image");
    }
    for (const c of cardsOf(it.fx)) {
      add(c.file, VIDEO_FILE.test(c.file || "") ? "video" : "picture");
      add(c.thumbnail, "image");
    }
  }
  for (const s of page.sections || []) add(s.texture?.file, "image");
  add(loadingGif, "anim");
  return out;
}

// Font files (public/fonts) of the site.
function fontUrls(site) {
  return (site.fonts || [])
    .filter((f) => f.file)
    .map((f) => `fonts/${encodeURI(String(f.file).replace(/^\/+/, "").replace(/^fonts\//, ""))}`);
}

/** The URLs (relative to the site) of everything the page needs, without duplicates. */
export async function pageAssetUrls(page, site, loadingGif = "") {
  const urls = new Set(fontUrls(site));
  for (const { file, type } of fileList(page, site, loadingGif)) {
    let name = file;
    if (!hasExt(name)) {
      const ext = await findExtension(name, type).catch(() => null);
      if (!ext) continue;
      name = `${name}.${ext}`;
    }
    const u = mediaUrl({ type, file: name });
    if (u) urls.add(u);
  }
  return [...urls];
}

/**
 * Whether a file has to load: it exists on the site and is not in the browser's cache.
 * A file that is missing (404) does not count, since waiting for it would never end.
 * Another site's files cannot be checked, so they count as loaded.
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
