"""Sintetiza a narração (Piper, voz pt_BR faber) fala por fala e grava as durações."""
import json
import os
import sys
import wave

from piper import PiperVoice, SynthesisConfig

import roteiro

EXT = {97: "noventa e sete", 96: "noventa e seis", 95: "noventa e cinco", 98: "noventa e oito", 94: "noventa e quatro"}


def estabilidade_pct():
    """Estabilidade do Monte Carlo da demonstração, em %, lida de dados_mc.json."""
    with open("dados_mc.json", encoding="utf-8") as fh:
        return round(json.load(fh)["incerteza"]["estabilidade"] * 100)


def main():
    """Grava voz/<id>.wav de cada fala do roteiro e as durações em duracoes.json."""
    n = estabilidade_pct()
    voz = PiperVoice.load(os.environ.get("PIPER_VOZ", "tts/pt_BR-faber-medium.onnx"))
    cfg = SynthesisConfig(length_scale=1.04, noise_scale=0.62, noise_w_scale=0.8, sentence_silence=0.28)
    dur = {}
    for cena in roteiro.CENAS:
        for fid, leg, fala in cena["falas"]:
            leg = leg.replace("{N}", str(n))
            fala = (fala or roteiro.pronuncia(leg)).replace("{N_EXT}", EXT[n]).replace("{N}", str(n))
            with wave.open(f"voz/{fid}.wav", "wb") as w:
                voz.synthesize_wav(fala, w, syn_config=cfg)
            with wave.open(f"voz/{fid}.wav") as w:
                dur[fid] = {"seg": w.getnframes() / w.getframerate(), "legenda": leg, "fala": fala,
                            "sr": w.getframerate()}
            print(fid, round(dur[fid]["seg"], 2), file=sys.stderr)
    with open("duracoes.json", "w", encoding="utf-8") as fh:
        json.dump(dur, fh, ensure_ascii=False, indent=1)
    print("total fala:", round(sum(d["seg"] for d in dur.values()), 1), "s")


if __name__ == "__main__":
    main()
