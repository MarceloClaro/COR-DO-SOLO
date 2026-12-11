"""Sintetiza a narração (Piper, voz pt_BR faber) fala por fala e grava as durações."""
import json, os, wave, sys
from piper import PiperVoice, SynthesisConfig
import roteiro

N = round(json.load(open("dados_mc.json"))["incerteza"]["estabilidade"] * 100)
EXT = {97: "noventa e sete", 96: "noventa e seis", 95: "noventa e cinco", 98: "noventa e oito", 94: "noventa e quatro"}
voz = PiperVoice.load(os.environ.get("PIPER_VOZ", "tts/pt_BR-faber-medium.onnx"))
cfg = SynthesisConfig(length_scale=1.04, noise_scale=0.62, noise_w_scale=0.8, sentence_silence=0.28)
dur = {}
for cena in roteiro.CENAS:
    for fid, leg, fala in cena["falas"]:
        leg = leg.replace("{N}", str(N))
        fala = (fala or roteiro.pronuncia(leg)).replace("{N_EXT}", EXT[N]).replace("{N}", str(N))
        with wave.open(f"voz/{fid}.wav", "wb") as w:
            voz.synthesize_wav(fala, w, syn_config=cfg)
        with wave.open(f"voz/{fid}.wav") as w:
            dur[fid] = {"seg": w.getnframes() / w.getframerate(), "legenda": leg, "fala": fala, "sr": w.getframerate()}
        print(fid, round(dur[fid]["seg"], 2), file=sys.stderr)
json.dump(dur, open("duracoes.json", "w"), ensure_ascii=False, indent=1)
print("total fala:", round(sum(d["seg"] for d in dur.values()), 1), "s")
