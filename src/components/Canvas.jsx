import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { BUILTIN_TEXT_STYLES, bandTop, contentLayout, cornerRadius, sectionTop, inlineTokens, hasBox, isBand, itemStyle, mediaUrl, opensFullScreen, pageHeight, panPos, panShift, styleOf, unitFor } from "../lib/model.js";
import { useMedia } from "../lib/media.js";
import { createPortal } from "react-dom";
import { NavContext, pageHref } from "../lib/nav.js";
import { boxCss, boxMotionCss, hashString, jitterPoints, squarePoints } from "../lib/boxes.js";
import { alphaOutline, resampleHull } from "../lib/alphaHull.js";

// Height / width of a picture (1 until it loads). A texture needs it for its tile's height.
function useImageAspect(url) {
  const [aspect, setAspect] = useState(1);
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (live && img.naturalWidth) setAspect(img.naturalHeight / img.naturalWidth);
    };
    img.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return aspect;
}
import { ButtonItem, HoverGif, HoverVideo, PhoneContext } from "./Interactive.jsx";

// A colour: a palette number, or (older items) a colour role.
const colourOf = (v) => (typeof v === "number" || /^\d+$/.test(String(v)) ? `var(--color-${v})` : `var(--c-${v})`);

// The text styles in use on this tab (set by App).
export const TextStylesContext = createContext(BUILTIN_TEXT_STYLES);

// A run of text inside a box: its own colours, and a background that moves on its own.
function BoxRun({ itemId, n, bg, fg, seed, children }) {
  const name = `box-${itemId.replace(/[^a-zA-Z0-9]/g, "")}-${n}`;
  return (
    <span className={`tbox ${name}`} style={{ color: `var(--color-${fg})`, "--box-bg": `var(--color-${bg})`, "--box-seed": seed }}>
      {children}
    </span>
  );
}

function Text({ item }) {
  const style = styleOf(useContext(TextStylesContext), item.level);
  const Tag = style.tag || "p";
  const tokens = inlineTokens(item.text);
  const plain = (t, i) => {
    const run = (
      <span
        style={{
          color: t.color ? `var(--c-${t.color})` : undefined,
          fontWeight: t.bold ? 700 : undefined,
          fontStyle: t.italic ? "italic" : undefined,
        }}
      >
        {t.text}
      </span>
    );
    return t.href ? (
      <a key={i} href={t.href} target="_blank" rel="noopener noreferrer" className="text-link">
        {run}
      </a>
    ) : (
      <span key={i}>{run}</span>
    );
  };
  // Consecutive tokens of one box share one BoxRun.
  const parts = [];
  const boxes = [];
  tokens.forEach((t, i) => {
    if (!t.box) return parts.push(plain(t, i));
    const last = parts[parts.length - 1];
    if (last && last.box === t.box.n) {
      last.items.push(plain(t, i));
      last.text += t.text;
      return;
    }
    const group = { box: t.box.n, items: [plain(t, i)], text: t.text, meta: t.box, key: i };
    boxes.push(group);
    parts.push(group);
  });
  // Each box's seed: from its text and its place in this item, so its motion is stable.
  const seedOf = (g) => hashString(`${item.id}|${g.meta.n}|${g.text}`);
  const css = boxes.map((g) => boxCss(`box-${item.id.replace(/[^a-zA-Z0-9]/g, "")}-${g.meta.n}`, seedOf(g))).join("\n");
  return (
    <>
      {boxes.length > 0 && <style>{css}</style>}
      <Tag
        className={`text-body level-${Tag}`}
        style={{
          textAlign: item.align || "left",
          color: colourOf(item.color || style.colour),
          // The item's own font, else its style's font, else the site font.
          fontFamily: item.font
            ? `var(--font-${item.font})`
            : style.font
              ? `var(--font-${style.font})`
              : undefined,
          fontSize: `calc(${item.size || style.size} * var(--u, 1px))`,
        }}
      >
        {parts.map((p) =>
          p.items ? (
            <BoxRun key={p.key} itemId={item.id} n={p.meta.n} bg={p.meta.bg} fg={p.meta.fg} seed={seedOf(p)}>
              {p.items}
            </BoxRun>
          ) : (
            p
          ),
        )}
      </Tag>
    </>
  );
}

function Media({ item }) {
  const main = useMedia(item.type, item.file);
  const poster = useMedia("image", item.poster);
  // A picture with no file is a plain square of the chosen colour, with the same edges.
  if ((item.type === "image" || item.type === "gif" || item.type === "video") && !String(item.file || "").trim())
    return (
      <div
        className="media plain-square"
        style={{
          background: item.emptyColour ? `var(--color-${item.emptyColour})` : "#ddd",
          borderRadius: cornerRadius(item.radius),
        }}
      />
    );
  if (item.type === "image" && (item.scrollX || item.scrollY)) return <PannedImage item={item} />;
  if (item.type === "video")
    return <Video item={item} src={main.url || undefined} poster={poster.url || undefined} />;
  // Pinned to the left and right: tiled sideways at its own height, instead of stretched.
  if (item.tileX && item.h?.anchor === "stretch" && main.url && (item.type === "image" || item.type === "gif"))
    return (
      <div
        className="media tiled-x"
        role="img"
        aria-label={item.alt || ""}
        style={{
          backgroundImage: `url("${main.url}")`,
          backgroundRepeat: "repeat-x",
          backgroundSize: "auto 100%",
          backgroundPosition: "left center",
          borderRadius: cornerRadius(item.radius),
        }}
      />
    );
  return (
    <img
      className="media"
      src={main.url || undefined}
      alt={item.alt || ""}
      style={{ objectFit: item.fit || "contain", borderRadius: cornerRadius(item.radius) }}
    />
  );
}

// A picture that keeps its shape and pans inside its frame. Each panning axis either
// stops at the picture's edges (the room), or repeats endlessly (the picture tiles, and
// the pan wraps). Negative speed moves the other way.
function PannedImage({ item }) {
  const media = useMedia("image", item.file);
  const aspect = useImageAspect(media.url);
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const room = Math.max(0, Number(item.room ?? 20)) / 100;
  // The picture's size on screen (one tile when it repeats).
  const W = Math.max(box.w, box.h / aspect) * (1 + room);
  const H = W * aspect;
  const loopX = !!item.scrollX && !!item.loopX;
  const loopY = !!item.scrollY && !!item.loopY;
  const rangeX = Math.max(0, (W - box.w) / 2);
  const rangeY = Math.max(0, (H - box.h) / 2);
  // The inner layer: one picture across the frame, or one extra tile on each side when it repeats.
  const sizeX = loopX ? box.w + 2 * W : W;
  const sizeY = loopY ? box.h + 2 * H : H;
  // Position on one axis. Repeating: start one tile before the frame, then wrap the pan within a tile.
  // Not repeating: centred, moved by the pan, never past the room.
  const at = (loop, tile, range, offset, pan, speed) =>
    loop
      ? `calc(${-tile}px + ${panShift(offset, pan, speed, `${Math.max(1, tile)}px`)})`
      : `calc(${-range}px + clamp(${-range}px, ${panPos(offset, pan, speed)}, ${range}px))`;
  return (
    <div ref={ref} className="media animated" style={{ borderRadius: cornerRadius(item.radius) }}>
      <div
        className="panned-inner"
        role="img"
        aria-label={item.alt || ""}
        style={{
          width: sizeX,
          height: sizeY,
          backgroundImage: media.url ? `url("${media.url}")` : undefined,
          backgroundSize: `${W}px ${H}px`,
          backgroundRepeat: `${loopX ? "repeat" : "no-repeat"} ${loopY ? "repeat" : "no-repeat"}`,
          backgroundPosition: "0px 0px",
          transform: `translate3d(${at(loopX, W, rangeX, item.offsetX, item.scrollX, item.speedX)}, ${at(loopY, H, rangeY, item.offsetY, item.scrollY, item.speedY)}, 0)`,
          willChange: "transform",
        }}
      />
    </div>
  );
}

// A square box tiled with the image, like a section texture: tile size, offset,
// rotation, per-axis repeat and panning. The tiled layer is sized to the box's
// diagonal and rotated, so the box is always fully covered.
function Animated({ item }) {
  const media = useMedia("image", item.file);
  const ref = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const tile = Math.max(1, Number(item.tile) || 1);
  const diagonal = Math.ceil(Math.hypot(box.w, box.h));
  // A repeating axis moves by transform (wrapped to one tile); the element is one tile
  // bigger so the wrap never shows an edge. A non-repeating axis keeps the old position.
  const period = `calc(${tile} * var(--u, 1px))`;
  const shiftX = item.repeatX ? panShift(item.offsetX, item.scrollX, item.speedX, period) : "0px";
  const shiftY = item.repeatY ? panShift(item.offsetY, item.scrollY, item.speedY, period) : "0px";
  return (
    <div ref={ref} className="media animated">
      <div
        className="animated-tex"
        style={{
          width: `calc(${diagonal}px + ${2 * tile} * var(--u, 1px))`,
          height: `calc(${diagonal}px + ${2 * tile} * var(--u, 1px))`,
          backgroundImage: media.url ? `url("${media.url}")` : undefined,
          backgroundSize: `${period} ${period}`,
          backgroundRepeat: `${item.repeatX ? "repeat" : "no-repeat"} ${item.repeatY ? "repeat" : "no-repeat"}`,
          backgroundPosition: `${item.repeatX ? "0px" : panPos(item.offsetX, item.scrollX, item.speedX)} ${item.repeatY ? "0px" : panPos(item.offsetY, item.scrollY, item.speedY)}`,
          transform: `translate(-50%, -50%) rotate(${Number(item.textureRotate) || 0}deg) translate(${shiftX}, ${shiftY})`,
          willChange: "transform",
        }}
      />
    </div>
  );
}

// A pixel length from the layout, scaled with the screen (--ref, see App).
const R = (n) => `calc(${Number(n) || 0} * var(--ref, 1px))`;

// Background band: colour, then a tiled texture, then an overlay colour.
function BandBackground({ section, top, selected }) {
  const tex = section.texture || {};
  const overlay = section.overlay || {};
  const texture = useMedia("image", tex.file);
  const aspect = useImageAspect(texture.url);
  const size = Math.max(1, tex.size || 0);
  // Tiles: `size` wide, and as tall as the picture. Moved by transform, wrapped to one tile.
  const tileW = R(size);
  const tileH = `calc(${size * aspect} * var(--ref, 1px))`;
  return (
    <div
      id={`section-${section.id}`}
      className={`section ${selected ? "selected" : ""} ${section._hiddenOnPhone ? "phone-hidden" : ""}`}
      style={{
        top: R(top),
        height: R(section.height),
        background: `var(--color-${section.background})`,
      }}
    >
      {texture.url && (
        <div
          className="section-texture"
          style={{
            width: `calc(150cqmax + ${2 * size} * var(--ref, 1px))`,
            height: `calc(150cqmax + ${2 * size * aspect} * var(--ref, 1px))`,
            backgroundImage: `url("${texture.url}")`,
            backgroundSize: `${tileW} ${tileH}`,
            backgroundPosition: "0px 0px",
            transform: `translate(-50%, -50%) rotate(${tex.rotate || 0}deg) translate(${panShift(tex.offsetX, tex.scrollX, tex.speedX, tileW)}, ${panShift(tex.offsetY, tex.scrollY, tex.speedY, tileH)})`,
            willChange: "transform",
          }}
        />
      )}
      {overlay.colour && (
        <div
          className="section-overlay"
          style={{
            background: `var(--color-${overlay.colour})`,
            opacity: (overlay.opacity || 0) / 100,
          }}
        />
      )}
    </div>
  );
}

// The rough outline behind a picture. Points are in % of the picture's box; the growth
// (offset) pushes them out evenly, and the horizontal and vertical offsets shift the whole
// outline. Outline from transparency: the convex hull of the opaque pixels.
const hullCache = new Map();
function useAlphaOutline(url, n) {
  const [pts, setPts] = useState(null);
  useEffect(() => {
    setPts(null);
    if (!url) return undefined;
    const key = `${url}|${n}`;
    if (hullCache.has(key)) {
      setPts(hullCache.get(key));
      return undefined;
    }
    let live = true;
    const img = new Image();
    img.onload = () => {
      const outline = alphaOutline(img);
      const out = outline ? resampleHull(outline, n) : null;
      hullCache.set(key, out);
      if (live) setPts(out);
    };
    img.onerror = () => live && setPts(null);
    img.src = url;
    return () => {
      live = false;
    };
  }, [url, n]);
  return pts;
}

function RoughBox({ item, children }) {
  const detail = Math.min(40, Math.max(4, Math.round(Number(item.boxDetail) || 8)));
  const seed = hashString(item.id);
  const name = `rough-${item.id.replace(/[^a-zA-Z0-9]/g, "")}`;
  // Transparency needs a picture: videos keep the square outline.
  const fromAlpha = !!item.boxFromAlpha && item.type !== "video";
  const hull = useAlphaOutline(fromAlpha ? mediaUrl(item) : "", detail);
  let pts = fromAlpha && hull ? hull : squarePoints(detail, seed, !!item.boxNoise);
  if (fromAlpha && hull && item.boxNoise) pts = jitterPoints(pts, seed);
  // Outline offset pushes every point out from the picture (px; negative pulls in). Old boxes
  // stored it as boxPadding. The horizontal and vertical offsets move the whole outline.
  const grow = Number(item.boxGrow ?? item.boxPadding ?? 0) || 0;
  const sx = Number(item.boxOffsetX) || 0;
  const sy = Number(item.boxOffsetY) || 0;
  const PX = `calc(${grow} * var(--u, 1px))`;
  const PY = `calc(${grow} * var(--u, 1px))`;
  const shift = `translate(calc(${sx} * var(--u, 1px)), calc(${sy} * var(--u, 1px)))`;
  // The outline div already extends out by the offset (its inset is -P), so a point at (x, y)
  // % of the picture is simply x % of that div. (dx, dy) shift it by px for the wiggle.
  const toCss = (x, y, dx = 0, dy = 0) => {
    const jx = dx ? ` + ${dx.toFixed(2)} * var(--u, 1px)` : "";
    const jy = dy ? ` + ${dy.toFixed(2)} * var(--u, 1px)` : "";
    return `calc(${x.toFixed(4)}% ${jx}) calc(${y.toFixed(4)}% ${jy})`;
  };
  // Rotate and wiggle are separate. Boxes saved before wiggle existed used rotate for both.
  const rotate = !!item.boxRotate;
  const wiggle = item.boxWiggle ?? !!item.boxRotate;
  const maxMove = Number(item.boxMaxMove ?? 4);
  const moving = rotate || wiggle;
  const clip = `polygon(${pts.map(([x, y]) => toCss(x, y)).join(", ")})`;
  return (
    <>
      {moving && <style>{boxMotionCss(name, seed, pts, { rotate, wiggle, maxMove, pointCss: toCss, shift })}</style>}
      <div
        className={moving ? name : undefined}
        style={{
          position: "absolute",
          top: `calc(-1 * ${PY})`,
          bottom: `calc(-1 * ${PY})`,
          left: `calc(-1 * ${PX})`,
          right: `calc(-1 * ${PX})`,
          zIndex: -1,
          background: `var(--color-${Number(item.boxColour)})`,
          clipPath: clip,
          transform: moving ? undefined : shift,
          pointerEvents: "none",
        }}
      />
      {children}
    </>
  );
}

// The picture, video or GIF of an item (hover-only and button GIFs are handled apart).
function MediaBody({ item, editing }) {
  const phone = useContext(PhoneContext);
  const body = (
    <>
      {item.type === "gif" && item.hoverOnly && !item.button && <HoverGif item={item} />}
      {item.type === "video" && item.hoverOnly && <HoverVideo item={item} />}
      {(item.type === "image" || item.type === "gif" || item.type === "video") &&
        !(item.hoverOnly || item.button) && <Media item={item} />}
      {item.type === "video" && hasVideoLink(item) && <VideoLink link={item.link} />}
    </>
  );
  // Full screen: a click on the picture opens it large (not while editing, and not for links).
  // On phones there is no full screen: no zoom-in overlay here, and no native full-screen button (see Video).
  const zoomable =
    !editing &&
    !phone &&
    opensFullScreen(item) &&
    !item.button &&
    !hasVideoLink(item) &&
    (item.type === "image" || item.type === "gif" || item.type === "video");
  return zoomable ? <ZoomOnClick item={item}>{body}</ZoomOnClick> : body;
}

// Wraps a picture. A click opens it over a darker page, with its caption under it.
// Clicking the picture zooms in, then dragging moves it, and another click zooms out.
// Clicking the dark background or pressing Escape closes it. Videos play with controls.
function ZoomOnClick({ item, children }) {
  const [open, setOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef(null);
  const moved = useRef(false);
  const close = () => {
    setOpen(false);
    setZoomed(false);
    setPan({ x: 0, y: 0 });
  };
  useEffect(() => {
    if (!open) return;
    const key = (e) => e.key === "Escape" && close();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  const url = mediaUrl(item);
  const caption = String(item.caption || "").trim();
  const onDown = (e) => {
    if (!zoomed) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    moved.current = false;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) moved.current = true;
    setPan({ x: drag.current.px + dx, y: drag.current.py + dy });
  };
  const onUp = () => {
    drag.current = null;
  };
  return (
    <>
      <div className="zoomable" onClick={() => setOpen(true)}>
        {children}
      </div>
      {open &&
        createPortal(
          <div className="fullscreen-view" onClick={close} role="dialog" aria-modal="true">
            {item.type === "video" ? (
              <video src={url} controls autoPlay loop playsInline onClick={(e) => e.stopPropagation()} />
            ) : (
              <img
                src={url}
                alt={item.alt || ""}
                className={zoomed ? "zoomed" : ""}
                style={zoomed ? { transform: `translate(${pan.x}px, ${pan.y}px) scale(2.5)` } : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  if (moved.current) return;
                  setZoomed((z) => !z);
                  setPan({ x: 0, y: 0 });
                }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
                draggable={false}
              />
            )}
            {caption && (
              <p className="fullscreen-caption" onClick={(e) => e.stopPropagation()}>
                {caption}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

// A video can link somewhere: clicking it follows the link (it has no controls then).
const hasVideoLink = (item) => {
  const l = item.link;
  return !!l && ((l.kind === "url" && !!l.url) || (l.kind === "section" && !!l.section) || (l.kind === "page" && !!l.page));
};

// A transparent layer over the video: clicks reach the link, not the video.
function VideoLink({ link }) {
  const navigate = useContext(NavContext);
  const href = link.kind === "url" ? link.url : link.kind === "page" ? pageHref(link.page) : `#section-${link.section}`;
  const newTab = link.kind !== "section" && !!link.newTab;
  const follow = (e) => {
    if (link.kind === "section") {
      e.preventDefault();
      document.getElementById(`section-${link.section}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (link.kind === "page" && !newTab && !(e.metaKey || e.ctrlKey || e.shiftKey)) {
      e.preventDefault();
      navigate(link.page);
    }
  };
  return (
    <a
      className="video-link"
      href={href}
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noopener noreferrer" : undefined}
      onClick={follow}
    />
  );
}

// A video. Muted when it autoplays or when "always muted" is set: the element itself is
// muted before it can play, and it is put back to muted if anything unmutes it.
// An autoplaying video plays only while it is on screen and the tab is visible. Many
// autoplaying videos at once keep several decoders busy, which heats up phones.
function useViewportPlayback(ref, enabled, src) {
  useEffect(() => {
    const v = ref.current;
    if (!enabled || !v) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      v.play?.().catch(() => {});
      return undefined;
    }
    let visible = false;
    const sync = () => {
      if (visible && !document.hidden) v.play().catch(() => {});
      else v.pause();
    };
    const io = new IntersectionObserver(
      ([entry]) => {
        visible = !!entry?.isIntersecting;
        sync();
      },
      { rootMargin: "100px 0px", threshold: 0 },
    );
    io.observe(v);
    document.addEventListener("visibilitychange", sync);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", sync);
      v.pause();
    };
  }, [enabled, src]);
}

// On phones a video cannot go full screen: no controls (so no full-screen button), no
// picture-in-picture, and any attempt to enter full screen (iOS video or the browser) is undone.
function useNoFullScreen(ref, enabled) {
  useEffect(() => {
    const v = ref.current;
    if (!enabled || !v) return undefined;
    const stop = () => {
      if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
      if (v.webkitDisplayingFullscreen) v.webkitExitFullscreen?.();
    };
    v.addEventListener("webkitbeginfullscreen", stop);
    v.addEventListener("webkitpresentationmodechanged", stop);
    document.addEventListener("fullscreenchange", stop);
    return () => {
      v.removeEventListener("webkitbeginfullscreen", stop);
      v.removeEventListener("webkitpresentationmodechanged", stop);
      document.removeEventListener("fullscreenchange", stop);
    };
  }, [enabled, ref]);
}

function Video({ item, src, poster }) {
  const ref = useRef(null);
  const phone = useContext(PhoneContext);
  const forced = !!item.autoplay || !!item.mute;
  const linked = hasVideoLink(item);
  const force = (v) => {
    if (forced && v) {
      v.muted = true;
      v.defaultMuted = true;
    }
  };
  useLayoutEffect(() => force(ref.current), [forced, src]);
  useViewportPlayback(ref, !!item.autoplay, src);
  useNoFullScreen(ref, phone);
  return (
    <video
      ref={ref}
      className="media"
      src={src}
      poster={poster}
      preload={item.autoplay ? "metadata" : undefined}
      controls={!phone && !linked && item.controls !== false}
      controlsList={phone ? "nofullscreen noremoteplayback nodownload" : undefined}
      disablePictureInPicture={phone || undefined}
      loop={!!item.loop}
      autoPlay={false}
      muted={forced}
      playsInline
      onPlay={(e) => force(e.currentTarget)}
      onVolumeChange={(e) => {
        if (forced && !e.currentTarget.muted) force(e.currentTarget);
      }}
      style={{ borderRadius: cornerRadius(item.radius) }}
    />
  );
}

// A caption below, above or over the bottom of a picture. Without a caption the
// picture is rendered exactly as before.
function Captioned({ item, children }) {
  const text = String(item.caption || "").trim();
  const picture = item.type === "image" || item.type === "gif" || item.type === "video";
  if (!picture || item.button || !text) return <>{children}</>;
  const pos = item.captionPosition || "below";
  const automatic = item.captionColour === "" || item.captionColour == null;
  const colour = automatic ? (pos === "over" ? "#fff" : undefined) : `var(--color-${item.captionColour})`;
  const caption = (
    <div
      className={`caption caption-${pos}`}
      style={{ color: colour, "--caption-size": Number(item.captionSize) || 14 }}
    >
      {text}
    </div>
  );
  // Over the bottom: the caption sits inside the picture's own box, at its bottom edge.
  if (pos === "over")
    return (
      <div className="captioned">
        <div className="captioned-media">
          {children}
          {caption}
        </div>
      </div>
    );
  return (
    <div className="captioned">
      {pos === "above" && caption}
      <div className="captioned-media">{children}</div>
      {pos === "below" && caption}
    </div>
  );
}

/**
 * Layers, bottom to top: band backgrounds, band frames (items parented to a
 * band, clipped to it), the page items, then screen overlays fixed to the
 * viewport. A frame's percentages refer to that frame.
 */
export function Canvas({ page, editing, selectedId, onSelect, selectedSectionId, overlaysReady = true }) {
  const P = pageHeight(page);
  const layout = contentLayout(page.sections || []);
  const sections = page.sections || [];
  const bands = sections.filter(isBand);
  const fixed = sections.filter((s) => !isBand(s));
  const itemsIn = (parent) => page.items.filter((i) => (i.parent || "") === parent);
  const renderItem = (item) => {
    const boxed = hasBox(item);
    const isMedia = item.type === "image" || item.type === "gif" || item.type === "video";
    const media = <MediaBody item={item} editing={editing} />;
    const boxedMedia = boxed && isMedia ? <RoughBox item={item}>{media}</RoughBox> : media;
    return (
      <div
        key={item.id}
        data-item={item.id}
        className={`item item-${item.type} ${item.background && isMedia ? "item-behind" : ""} ${selectedId === item.id ? "selected" : ""} ${item._hiddenOnPhone ? "phone-hidden" : ""}`}
        style={{ ...itemStyle(item), "--u": unitFor(item, page.canvas) }}
        onClick={
          editing
            ? (e) => {
                e.stopPropagation();
                onSelect(item.id);
              }
            : undefined
        }
      >
        {item.type === "text" && <Text item={item} />}
        {item.type === "animated" && <Animated item={item} />}
        {(item.type === "button" || (item.type === "gif" && item.button)) && (
          <ButtonItem item={item} editing={editing} />
        )}
        <Captioned item={item}>{boxedMedia}</Captioned>
      </div>
    );
  };
  return (
    <>
      <main className={`canvas ${editing ? "editing" : ""}`} style={{ height: R(P) }}>
        {bands.map((s) => (
          <BandBackground
            key={s.id}
            section={s}
            top={sectionTop(s, P, layout.tops)}
            selected={editing && selectedSectionId === s.id}
          />
        ))}
        {/* Page items set to render behind: above the section backgrounds, below the section content. */}
        <div className="frame page-behind" style={{ height: R(P) }}>
          {itemsIn("").filter((i) => i.background).map(renderItem)}
        </div>
        {bands.map((s) => (
          <div
            key={`${s.id}-frame`}
            className="frame band-frame"
            style={{ top: R(sectionTop(s, P, layout.tops)), height: R(s.height) }}
          >
            {itemsIn(s.id).map(renderItem)}
          </div>
        ))}
        <div className="frame page-frame" style={{ height: R(P) }}>
          {itemsIn("").filter((i) => !i.background).map(renderItem)}
        </div>
      </main>
      {overlaysReady && fixed.map((s) => (
        <div
          key={`${s.id}-frame`}
          className={`frame fixed-frame ${editing && selectedSectionId === s.id ? "selected" : ""}`}
        >
          {itemsIn(s.id).map(renderItem)}
        </div>
      ))}
    </>
  );
}
