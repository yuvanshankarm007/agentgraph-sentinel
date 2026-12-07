"""Mix your own human voice recording into the 1080p AgentGraph Sentinel demo video.

Usage:
  python demo/merge_voiceover.py path/to/your_recording.m4a
"""
import subprocess
import sys
from pathlib import Path
import imageio_ffmpeg


def main() -> None:
    if len(sys.argv) < 2:
        print("Usage: python demo/merge_voiceover.py <path-to-your-voice-file>")
        sys.exit(1)

    voice_path = Path(sys.argv[1]).resolve()
    if not voice_path.exists():
        raise FileNotFoundError(f"Voice file not found: {voice_path}")

    demo_dir = Path(__file__).resolve().parent
    visuals = demo_dir / "AgentGraph_Sentinel_Visuals_NoAI.mp4"
    out_mp4 = demo_dir / "AgentGraph_Sentinel_Human_Demo.mp4"
    ff = imageio_ffmpeg.get_ffmpeg_exe()

    subprocess.run(
        [
            ff, "-y",
            "-i", str(visuals),
            "-i", str(voice_path),
            "-filter_complex",
            "[0:a]volume=0.25[pad];[1:a]loudnorm=I=-16:TP=-1.5:LRA=11[vo];"
            "[vo][pad]amix=inputs=2:duration=first:dropout_transition=2[aout]",
            "-map", "0:v", "-map", "[aout]",
            "-c:v", "copy",
            "-c:a", "aac", "-b:a", "192k",
            "-shortest", "-movflags", "+faststart",
            str(out_mp4),
        ],
        check=True,
    )
    print(f"Created human-narrated demo: {out_mp4}")


if __name__ == "__main__":
    main()
