"""Confere a pronúncia: transcreve cada fala (faster-whisper) e compara com a legenda."""
import json, sys, difflib, re, wave, numpy as np
from faster_whisper import WhisperModel
m = WhisperModel("small", device="cpu", compute_type="int8")
dur = json.load(open("duracoes.json"))
def ler(f):
    with wave.open(f) as w:
        sr = w.getframerate(); a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    n = int(len(a) * 16000 / sr)
    return np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)
norm = lambda s: re.sub(r"[^a-z0-9à-ú ]", "", s.lower())
for fid in (sys.argv[1:] or dur):
    segs, _ = m.transcribe(ler(f"voz/{fid}.wav"), language="pt", beam_size=5)
    txt = " ".join(s.text.strip() for s in segs)
    r = difflib.SequenceMatcher(None, norm(txt), norm(dur[fid]["legenda"])).ratio()
    flag = "  <<<" if r < 0.9 else ""
    print(f"{fid} {r:.2f}{flag} | {txt}")
