"""Confere a pronúncia: transcreve cada fala (faster-whisper) e compara com a legenda."""
import difflib
import json
import re
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel


def ler(caminho):
    """Áudio do WAV em float32, reamostrado para 16 kHz (a entrada do Whisper)."""
    with wave.open(caminho) as w:
        sr = w.getframerate()
        a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    n = int(len(a) * 16000 / sr)
    return np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)


def norm(s):
    """Minúsculas só com letras, números e espaços, para comparar a transcrição com a legenda."""
    return re.sub(r"[^a-z0-9à-ú ]", "", s.lower())


def main(ids):
    """Transcreve as falas pedidas (ou todas) e marca com <<< as que ficam abaixo de 90% de semelhança."""
    m = WhisperModel("small", device="cpu", compute_type="int8")
    with open("duracoes.json", encoding="utf-8") as fh:
        dur = json.load(fh)
    for fid in ids or dur:
        segs, _ = m.transcribe(ler(f"voz/{fid}.wav"), language="pt", beam_size=5)
        txt = " ".join(s.text.strip() for s in segs)
        r = difflib.SequenceMatcher(None, norm(txt), norm(dur[fid]["legenda"])).ratio()
        flag = "  <<<" if r < 0.9 else ""
        print(f"{fid} {r:.2f}{flag} | {txt}")


if __name__ == "__main__":
    main(sys.argv[1:])
