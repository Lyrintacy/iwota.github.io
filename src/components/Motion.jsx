import React from "react";

// A video file (MP4 or WebM) is the fastest, smallest way to show an animation. A GIF still works.
export const VIDEO_RE = /\.(mp4|webm)(\?|#|$)/i;

/**
 * A looping (or one-time) animation: a muted video when the file is MP4/WebM, else an image.
 * `onEnded` fires when a video finishes (not for a GIF, which the caller times itself).
 */
export function Motion({ url, className, style, loop = true, onEnded }) {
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
  return <img className={className} style={style} src={url} alt="" />;
}
