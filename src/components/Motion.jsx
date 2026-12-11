import React from "react";
import { PlayOnce } from "../lib/anim.jsx";

// A video file (MP4 or WebM) is the fastest, smallest way to show an animation.
export const VIDEO_RE = /\.(mp4|webm)(\?|#|$)/i;

/**
 * An animation: a muted video when the file is MP4/WebM, else an image (GIF, WebP or PNG).
 * `loop` false plays once and then holds the last frame: a video does this natively; an
 * image shows `still` (a PNG of its last frame) if given.
 */
// `onEnded` fires when a play-once animation reaches its last frame.
export function Motion({ url, still, className, style, loop = true, onEnded }) {
  if (!url) return null;
  if (VIDEO_RE.test(url))
    return (
      <video
        className={className}
        style={style}
        src={url}
        autoPlay
        muted
        loop={loop}
        playsInline
        preload="auto"
        onEnded={onEnded}
      />
    );
  if (!loop)
    return (
      <PlayOnce url={url} still={still} className={className} style={style} onEnded={onEnded} />
    );
  return <img className={className} style={style} src={url} alt="" />;
}
