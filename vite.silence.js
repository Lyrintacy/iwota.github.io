// Build step: the videos are served without their audio tracks. The source files in
// public/images are left alone; only the copies in the build output are re-muxed.
// Needs ffmpeg on the PATH (or FFMPEG=/path/to/ffmpeg). Without it the videos are
// copied unchanged and a warning is printed.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const EXT = new Set([".mp4", ".webm"]);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXT.has(path.extname(e.name).toLowerCase())) out.push(p);
  }
  return out;
}

export default function silenceVideos() {
  return {
    name: "silence-videos",
    apply: "build",
    closeBundle() {
      const ffmpeg = process.env.FFMPEG || "ffmpeg";
      const probe = spawnSync(ffmpeg, ["-version"], { encoding: "utf8" });
      if (probe.error || probe.status !== 0) {
        console.warn("[silence-videos] ffmpeg not found: videos keep their audio tracks.");
        return;
      }
      const files = walk(path.resolve("build/images"));
      let done = 0, failed = 0, saved = 0;
      for (const file of files) {
        const tmp = file + ".silent.tmp" + path.extname(file);
        const before = fs.statSync(file).size;
        const r = spawnSync(ffmpeg, ["-y", "-v", "error", "-i", file, "-map", "0:v:0", "-c:v", "copy", "-an", "-sn", "-dn", "-movflags", "+faststart", tmp], { encoding: "utf8" });
        if (r.status === 0 && fs.existsSync(tmp)) {
          fs.renameSync(tmp, file);
          saved += before - fs.statSync(file).size;
          done++;
        } else {
          failed++;
          if (fs.existsSync(tmp)) fs.rmSync(tmp);
          console.warn(`[silence-videos] kept ${file}: ${r.stderr || r.error}`);
        }
      }
      console.log(`[silence-videos] ${done} silent, ${failed} unchanged, ${(saved / 1048576).toFixed(0)} MB smaller`);
    },
  };
}
