"""Decode any media file to mono 48 kHz float64 with ffmpeg (shared by the reference-analysis helpers)."""
import subprocess, numpy as np
def load(path, start=0.0, dur=None, rate=48000):
    cmd = ["ffmpeg", "-v", "error", "-ss", str(start)] + (["-t", str(dur)] if dur else []) + ["-i", path, "-ac", "1", "-ar", str(rate), "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, dtype=np.float32).astype(np.float64), rate
