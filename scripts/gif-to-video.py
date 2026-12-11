#!/usr/bin/env python3
"""Convert animated GIFs to MP4 (H.264, fast start) for the loading screen and Y-hover GIFs.

    python3 scripts/gif-to-video.py public/images/Some/loop.gif [more.gif ...] [--crf 26] [--force]

Writes loop.mp4 next to each GIF and keeps the GIF. Needs ffmpeg on the PATH.
MP4 has no transparency: a GIF with transparent edges should stay a GIF.
"""
import argparse
import pathlib
import shutil
import subprocess
import sys


def convert(src: pathlib.Path, crf: int, force: bool) -> bool:
    dst = src.with_suffix(".mp4")
    if dst.exists() and not force:
        print(f"skip {dst} (exists; use --force)")
        return True
    cmd = [
        "ffmpeg", "-y", "-v", "error", "-i", str(src),
        "-an",  # no sound
        "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",  # even sizes for H.264
        "-c:v", "libx264", "-preset", "slow", "-crf", str(crf),
        "-pix_fmt", "yuv420p", "-movflags", "+faststart",
        str(dst),
    ]
    result = subprocess.run(cmd)
    if result.returncode != 0:
        print(f"failed: {src}", file=sys.stderr)
        return False
    print(f"{src} -> {dst.name} ({src.stat().st_size} -> {dst.stat().st_size} bytes)")
    return True


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("gifs", nargs="+", type=pathlib.Path)
    parser.add_argument("--crf", type=int, default=26, help="quality (lower is better, bigger; 18-28 is typical)")
    parser.add_argument("--force", action="store_true", help="overwrite existing MP4 files")
    args = parser.parse_args()
    if shutil.which("ffmpeg") is None:
        print("ffmpeg was not found on the PATH", file=sys.stderr)
        return 1
    ok = all(convert(g, args.crf, args.force) for g in args.gifs)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
