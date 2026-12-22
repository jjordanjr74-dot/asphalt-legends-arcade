#!/usr/bin/env python3
"""
Render assets/voice_human/*.mp3 from script.json with local Piper voices.

No network, no paid API. One line:
    python assets/voice_human/render.py --only box_hit
Everything:
    python assets/voice_human/render.py

Post chain per clip: trim leading silence to ~100 ms and trailing to ~120 ms,
pitch-shift the kid voice +15 % (formants included), clean up the bottom end,
compress + limit like a real VO chain, then iterate a static gain until the clip
measures -16 LUFS integrated with true peak at or under -1.5 dBTP.
Output: 44.1 kHz mono mp3, 112 kbps.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))

PIPER = r"C:/Users/marti/AppData/Local/Programs/Python/Python312/Scripts/piper.exe"
VOICE_DIR = r"C:/Users/marti/AppData/Local/hermes/cache/scratch/piper_voices"
TMP = r"C:/Users/marti/AppData/Local/hermes/cache/scratch/voicerender"

# speaker -> piper voice, prosody, and how the character is built
SPEAKERS = {
    "ash":     {"model": "en_US-ryan-high.onnx",  "length_scale": 1.03, "noise_scale": 0.667, "noise_w": 0.85, "pitch": 1.0, "sentence_silence": 0.10},
    "hype":    {"model": "en_US-amy-medium.onnx", "length_scale": 0.86, "noise_scale": 0.700, "noise_w": 0.85, "pitch": 1.0, "sentence_silence": 0.08},
    "oldhead": {"model": "en_US-joe-medium.onnx", "length_scale": 1.14, "noise_scale": 0.667, "noise_w": 0.90, "pitch": 1.0, "sentence_silence": 0.14},
    "kid":     {"model": "en_US-amy-medium.onnx", "length_scale": 0.93, "noise_scale": 0.720, "noise_w": 0.85, "pitch": 1.15, "sentence_silence": 0.08},
}

LEAD_S = 0.10       # silence kept in front of the first phoneme (spec: 80-150 ms)
TAIL_S = 0.12       # silence kept after the last one
TARGET_I = -16.0
LIMIT = 0.82        # linear limit ~= -1.72 dB, leaves headroom for mp3 true peak
BITRATE = "112k"
CHAIN = ("highpass=f=75,acompressor=threshold=-20dB:ratio=3:attack=6:release=150,"
         "volume={gain:.2f}dB,alimiter=limit={limit:.3f}:attack=5:release=80:level=disabled,"
         "aresample=44100")


def run(cmd, **kw):
    p = subprocess.run(cmd, capture_output=True, **kw)
    if p.returncode != 0:
        raise RuntimeError(f"command failed ({p.returncode}): {' '.join(cmd)}\n"
                           f"{p.stderr.decode('utf-8', 'replace')[-1200:]}")
    return p


def probe_rate(path):
    p = run(["ffprobe", "-v", "error", "-select_streams", "a:0",
             "-show_entries", "stream=sample_rate", "-of", "csv=p=0", path])
    return int(p.stdout.decode().strip())


def measure(path):
    """Integrated LUFS (EBU R128) and true peak in dBTP."""
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", path,
                        "-af", "ebur128=peak=true", "-f", "null", "-"],
                       capture_output=True)
    err = p.stderr.decode("utf-8", "replace")
    tail = err[err.rfind("Summary:"):]
    i = re.search(r"I:\s*(-?\d+\.\d+)\s*LUFS", tail)
    tp = re.search(r"Peak:\s*(-?\d+\.\d+)\s*dBFS", tail)
    if not i:
        raise RuntimeError(f"ebur128 gave no integrated loudness for {path}")
    return float(i.group(1)), (float(tp.group(1)) if tp else None)


def synth(text, model, cfg, out_wav):
    cmd = [PIPER, "--model", os.path.join(VOICE_DIR, model),
           "--output_file", out_wav,
           "--length_scale", str(cfg["length_scale"]),
           "--noise_scale", str(cfg["noise_scale"]),
           "--noise_w", str(cfg["noise_w"]),
           "--sentence_silence", str(cfg.get("sentence_silence", 0.12))]
    p = subprocess.run(cmd, input=text.encode("utf-8"), capture_output=True)
    if p.returncode != 0 or not os.path.exists(out_wav) or os.path.getsize(out_wav) < 2000:
        raise RuntimeError("piper produced nothing: " + p.stderr.decode("utf-8", "replace")[-600:])


def speech_bounds(wav, thr="-45dB", min_sil=0.05):
    """(start of the first phoneme, end of the last one) in seconds.

    Uses the ordered silencedetect event log: a leading gap is only trusted when it
    starts near the top of the file, and a trailing gap only when nothing follows it.
    Pauses in the middle of a line never become cut points.
    """
    p = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", wav,
                        "-af", f"silencedetect=noise={thr}:d={min_sil}", "-f", "null", "-"],
                       capture_output=True)
    e = p.stderr.decode("utf-8", "replace")
    ev = [(kind, float(t)) for kind, t in
          re.findall(r"(silence_start|silence_end):\s*([\d.]+)", e)]
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                "-of", "csv=p=0", wav], capture_output=True).stdout.decode().strip())

    first = 0.0
    if ev and ev[0][0] == "silence_start" and ev[0][1] < 0.45 and len(ev) > 1 and ev[1][0] == "silence_end":
        first = ev[1][1]
    last = dur
    if ev and ev[-1][0] == "silence_start" and ev[-1][1] > first + 0.25:
        last = ev[-1][1]
    if last <= first + 0.4:          # implausible cut, keep the whole file
        first, last = 0.0, dur
    return first, last


def clean(wav_in, wav_out, pitch):
    """Trim edges to ~100 ms lead / ~120 ms tail, optional pitch shift, resample 44.1k mono.

    silenceremove alone leaves pipe rumble and breaths in front of the first word, so the
    cut points are located with silencedetect and applied with atrim.
    """
    sr = probe_rate(wav_in)
    first, last = speech_bounds(wav_in)
    start = max(0.0, first - LEAD_S)
    end = last + TAIL_S
    # pad when the line starts dead on the first phoneme, so every clip gets the same 100 ms run-up
    pad_ms = max(0, int(round((LEAD_S - (first - start)) * 1000)))
    chain = f"atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS"
    # drop the residual hiss under the speech band, then (optionally) re-pitch
    chain += ",highpass=f=60"
    if pitch != 1.0:
        chain += f",asetrate={int(round(sr * pitch))},aresample={sr},atempo={1 / pitch:.6f}"
    chain += ",aresample=44100"
    if pad_ms:
        chain += f",adelay={pad_ms}:all=1"
    run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", wav_in,
         "-af", chain, "-ac", "1", "-ar", "44100", wav_out])


def normalize(wav_in, wav_out, mp3_out, iterations=4, target=TARGET_I, limit=LIMIT):
    """Static gain + limiter, iterated until `target` LUFS with peak <= -1.5 dBTP."""
    gain = 0.0
    last = None
    for _ in range(iterations):
        run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", wav_in,
             "-af", CHAIN.format(gain=gain, limit=limit), "-ac", "1", "-ar", "44100", wav_out])
        i, tp = measure(wav_out)
        last = (i, tp)
        if abs(i - target) <= 0.2 and tp is not None and tp <= -1.5:
            break
        gain += (target - i)
    encode(wav_out, mp3_out)
    return last


def encode(wav_in, mp3_out):
    run(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-i", wav_in,
         "-c:a", "libmp3lame", "-b:a", BITRATE, "-ac", "1", "-ar", "44100", mp3_out])


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


VOICES_META = [
    {"speaker": "ash", "model": "en_US-ryan-high", "role": "block announcer"},
    {"speaker": "hype", "model": "en_US-amy-medium", "role": "hype woman"},
    {"speaker": "oldhead", "model": "en_US-joe-medium", "role": "old-head narrator"},
    {"speaker": "kid", "model": "en_US-amy-medium+pitch1.15", "role": "rival kid"},
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", default=None, help="render just these keys")
    ap.add_argument("--no-manifest", action="store_true")
    ap.add_argument("--from-raw", action="store_true", help="reuse cached piper wavs, no synthesis")
    ap.add_argument("--manifest-only", action="store_true", help="re-probe the mp3s and rewrite the manifest")
    args = ap.parse_args()

    os.makedirs(TMP, exist_ok=True)
    script = json.load(open(os.path.join(HERE, "script.json"), encoding="utf-8"))
    by_key = {r["key"]: r for r in script}

    keys = args.only if args.only else [r["key"] for r in script]
    unknown = [k for k in keys if k not in by_key]
    if unknown:
        sys.exit(f"unknown keys: {unknown}")

    manifest_path = os.path.join(HERE, "manifest.json")
    old = {}
    if os.path.exists(manifest_path):
        try:
            old = json.load(open(manifest_path, encoding="utf-8"))
        except Exception:
            old = {}

    failed = []

    if args.manifest_only:
        for row in script:
            out = os.path.join(HERE, row["key"] + ".mp3")
            if not os.path.exists(out):
                failed.append((row["key"], "no mp3 on disk"))
                continue
            lufs, tp = measure(out)
            dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                                        "format=duration", "-of", "csv=p=0", out],
                                       capture_output=True).stdout.decode().strip())
            old[row["key"]] = {
                "file": row["key"] + ".mp3",
                "speaker": row["speaker"],
                "voice_model": str(SPEAKERS[row["speaker"]]["model"]).replace(".onnx", ""),
                "text": row["text"],
                "duration_s": round(dur, 3),
                "lufs": lufs,
                "true_peak_dbtp": tp,
                "sha256": sha256(out),
            }
        keys = []
        print(f"re-probed {len(old)} clips")

    for n, key in enumerate(keys, 1):
        row = by_key[key]
        spk = SPEAKERS[row["speaker"]]
        raw = os.path.join(TMP, key + ".raw.wav")
        cln = os.path.join(TMP, key + ".clean.wav")
        fin = os.path.join(TMP, key + ".norm.wav")
        out = os.path.join(HERE, key + ".mp3")
        t0 = time.time()
        try:
            if not args.from_raw or not os.path.exists(raw):
                synth(row["text"], str(spk["model"]), spk, raw)
            clean(raw, cln, float(spk["pitch"]))
            normalize(cln, fin, out)
            lufs, tp = measure(out)
            # mp3 encode costs ~0.5 dB on speech; trim the target once to compensate.
            if abs(lufs - TARGET_I) > 0.3:
                normalize(cln, fin, out, target=2 * TARGET_I - lufs)
                lufs, tp = measure(out)
            # true-peak guard: stricter limiter, re-normalised to the same loudness
            for _ in range(2):
                if tp is None or tp <= -1.5:
                    break
                normalize(cln, fin, out, limit=0.74)
                lufs, tp = measure(out)
            dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                                        "format=duration", "-of", "csv=p=0", out],
                                       capture_output=True).stdout.decode().strip())
            print(f"[{n:2d}/{len(keys)}] {key:<18} {dur:5.2f}s  {lufs:6.2f} LUFS  "
                  f"TP {tp:5.2f}  {time.time() - t0:4.1f}s  {row['speaker']}", flush=True)
            old[key] = {
                "file": key + ".mp3",
                "speaker": row["speaker"],
                "voice_model": str(spk["model"]).replace(".onnx", ""),
                "text": row["text"],
                "duration_s": round(dur, 3),
                "lufs": lufs,
                "true_peak_dbtp": tp,
                "sha256": sha256(out),
            }
        except Exception as e:
            failed.append((key, str(e)))
            print(f"[{n:2d}/{len(keys)}] {key:<18} FAILED: {e}", flush=True)

    if not args.no_manifest:
        clips = {r["key"]: old[r["key"]] for r in script if r["key"] in old}
        manifest = {
            "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
            "engine": "piper",
            "voices": VOICES_META,
            "count": len(clips),
        }
        manifest.update(clips)
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2, ensure_ascii=False)
            f.write("\n")

    if failed:
        print("\nFAILED LINES:")
        for k, e in failed:
            print(f"  {k}: {e}")
        return 1
    print(f"\nrendered {len(keys)} clips, 0 failures")
    return 0


if __name__ == "__main__":
    sys.exit(main())
