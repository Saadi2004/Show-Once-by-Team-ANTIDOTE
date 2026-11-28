import hashlib
import json
import subprocess
from pathlib import Path
from typing import Dict, Any

from config.settings import ALLOWED_EXTENSIONS, MAX_VIDEO_MB, MAX_VIDEO_SECONDS, TARGET_HEIGHT


def compute_file_hash(file_path: Path) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()[:16]


def validate_upload_metadata(filename: str, size_bytes: int) -> None:
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        allowed_str = ", ".join(sorted(ALLOWED_EXTENSIONS)).upper()
        raise ValueError(f"Unsupported file format '{ext or 'unknown'}'. Please upload {allowed_str}.")
    size_mb = size_bytes / (1024 * 1024)
    if size_mb > MAX_VIDEO_MB:
        raise ValueError(f"Video is {size_mb:.1f} MB. Maximum allowed size is {MAX_VIDEO_MB} MB.")


def probe_video(file_path: Path) -> Dict[str, Any]:
    cmd = [
        "ffprobe",
        "-v", "quiet",
        "-print_format", "json",
        "-show_format",
        "-show_streams",
        str(file_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise ValueError("Could not read video metadata. Please upload a valid MP4 or MOV file.")

    data = json.loads(res.stdout or "{}")
    streams = data.get("streams", [])
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    if not video_stream:
        raise ValueError("No video stream found in the uploaded file.")

    has_audio = any(s.get("codec_type") == "audio" for s in streams)
    raw_duration = data.get("format", {}).get("duration") or video_stream.get("duration") or 0
    duration = float(raw_duration)
    if duration <= 0:
        raise ValueError("Could not determine video duration.")
    if duration > MAX_VIDEO_SECONDS + 1.5:
        raise ValueError(
            f"Video is {duration:.0f} seconds long. Maximum allowed duration is {MAX_VIDEO_SECONDS} seconds."
        )

    return {
        "duration": duration,
        "width": int(video_stream.get("width") or 1280),
        "height": int(video_stream.get("height") or 720),
        "has_audio": has_audio,
    }


def compress_video(input_path: Path, output_path: Path) -> None:
    """Compress video to ~720p H.264 MP4 while keeping audio."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        "ffmpeg",
        "-y",
        "-i", str(input_path),
        "-vf", f"scale=-2:'min({TARGET_HEIGHT},ih)',setsar=1",
        "-c:v", "libx264",
        "-profile:v", "baseline",
        "-level", "3.0",
        "-preset", "fast",
        "-crf", "26",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        "-b:a", "96k",
        "-movflags", "+faststart",
        str(output_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg compression failed: {res.stderr[-400:]}")
