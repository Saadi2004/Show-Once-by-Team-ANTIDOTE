import subprocess
from pathlib import Path
from typing import List, Tuple
import cv2


def extract_frame(
    video_path: Path,
    timestamp_sec: float,
    output_path: Path,
    max_duration: float = 0.0,
) -> Path:
    """Extract a single JPEG frame at timestamp_sec using FFmpeg."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    safe_ts = max(0.0, timestamp_sec)
    if max_duration > 0.2:
        safe_ts = min(safe_ts, max_duration - 0.1)

    cmd = [
        "ffmpeg",
        "-y",
        "-ss", f"{safe_ts:.2f}",
        "-i", str(video_path),
        "-frames:v", "1",
        "-q:v", "2",
        str(output_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if res.returncode != 0 or not output_path.exists():
        raise RuntimeError(f"FFmpeg frame extraction failed at {safe_ts:.2f}s.")
    return output_path


def is_frame_too_blurry_or_dark(image_path: Path) -> Tuple[bool, str]:
    """Optional OpenCV quality check to help catch dark or blurry frames."""
    img = cv2.imread(str(image_path))
    if img is None:
        return True, "Could not read extracted frame."
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    brightness = float(gray.mean())
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if brightness < 25.0:
        return True, "Frame is too dark to inspect clearly."
    if sharpness < 18.0:
        return True, "Frame is too blurry to inspect clearly."
    return False, ""


def create_slideshow_mp4(slides: List[Tuple[Path, float]], output_path: Path) -> None:
    """Create a playable MP4 demo video from static step images using FFmpeg."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    list_file = output_path.with_suffix(".txt")
    lines = []
    for img_path, dur in slides:
        escaped = str(img_path).replace("'", "'\\''")
        lines.append(f"file '{escaped}'")
        lines.append(f"duration {dur:.2f}")
    if slides:
        last_escaped = str(slides[-1][0]).replace("'", "'\\''")
        lines.append(f"file '{last_escaped}'")
    list_file.write_text("\n".join(lines), encoding="utf-8")

    try:
        cmd = [
            "ffmpeg",
            "-y",
            "-f", "concat",
            "-safe", "0",
            "-i", str(list_file),
            "-vf", "scale=960:720:force_original_aspect_ratio=decrease,pad=960:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p",
            "-c:v", "libx264",
            "-profile:v", "baseline",
            "-level", "3.0",
            "-pix_fmt", "yuv420p",
            "-an",
            "-movflags", "+faststart",
            str(output_path),
        ]
        subprocess.run(cmd, capture_output=True, text=True, check=True)
    finally:
        if list_file.exists():
            list_file.unlink()
