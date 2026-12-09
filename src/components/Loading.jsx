import React from "react";
import { useMedia } from "../lib/media.js";

/**
 * The loading screen: the chosen colour, a looping GIF, a line of text and a progress bar
 * while the pictures load. It hides itself at 100% (the app decides). The skip button
 * (optional) hides it at once, even before everything has loaded.
 */
export function LoadingScreen({ cfg, colours, font, progress, onDismiss }) {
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
        <div className="loading-fill" style={{ width: `${progress}%`, background: colours.bar }} />
      </div>
      {skip.on && (
        <button
          type="button"
          className="loading-skip"
          style={{ color: colours.skipText, borderColor: colours.skipBorder }}
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
        >
          {skip.text || "Skip"}
        </button>
      )}
    </div>
  );
}
