import React from "react";
import { useMedia } from "../lib/media.js";
import { boxCss, hashString } from "../lib/boxes.js";

// The skip button is drawn like a text box: its edge is the box's wobbly, moving outline.
const SKIP_BOX = "loading-skip-box";
const SKIP_CSS = boxCss(SKIP_BOX, hashString(SKIP_BOX));

/**
 * The loading screen: the chosen colour, a looping GIF, a line of text and a progress bar
 * while the pictures load. It hides itself at 100% (the app decides). The skip button
 * (optional) hides it at once, even before everything has loaded.
 */
export function LoadingScreen({ cfg, colours, font, skipFont, progress, onDismiss }) {
  const gif = useMedia("gif", cfg.gif || "");
  const skip = cfg.skip || {};

  return (
    <div className="loading-screen" role="dialog" aria-label="Loading" style={{ background: colours.background }}>
      {gif.url && (
        <img
          className="loading-gif"
          src={gif.url}
          alt=""
          style={{
            width: `${Number(cfg.gifSize) || 240}px`,
            left: `${Number(cfg.gifX) || 0}%`,
            top: `${Number(cfg.gifY) || 0}%`,
          }}
        />
      )}
      <p
        className="loading-text"
        style={{
          fontFamily: font,
          fontSize: `${Number(cfg.textSize) || 24}px`,
          color: colours.text,
        }}
      >
        {`${cfg.text || "Loading"} ${Math.round(progress)}%`}
      </p>
      <div className="loading-bar" aria-hidden="true">
        <div className="loading-fill" style={{ width: `${progress}%`, backgroundColor: colours.bar }} />
      </div>
      {skip.on && (
        <>
          <style>{SKIP_CSS}</style>
          <button
            type="button"
            className={`loading-skip ${SKIP_BOX}`}
            style={{
              color: colours.skipText,
              fontFamily: skipFont,
              "--box-bg": colours.skipBorder,
              "--box-inner-bg": colours.background,
              "--box-inset": "3px",
            }}
            onClick={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
          >
            <span className="box-inner" aria-hidden="true" />
            <span className="loading-skip-text">{skip.text || "Skip"}</span>
          </button>
        </>
      )}
    </div>
  );
}
