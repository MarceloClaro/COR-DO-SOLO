"""Trilha original (sintetizada aqui, sem direitos de terceiros), efeitos e mixagem com a narração.

Saída: audio/mix.wav (48 kHz, estéreo). A trilha abaixa sozinha (ducking) quando a voz fala.
"""
import json
import os
import wave

import numpy as np
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt

SR = 48000
rng = np.random.default_rng(7)

# Abertura e problema: Si menor, suspensa e escura (tensão). Acordes em MIDI: Bm(add9) G A F#m.
MENOR = [[47, 54, 59, 62, 66], [43, 50, 55, 59, 62], [45, 52, 57, 61, 64], [42, 49, 54, 57, 61]]
# Da revelação ao fim: Ré maior, I–V–vi–IV (D A Bm G), 80 bpm; compasso de 3 s.
MAIOR = [[50, 57, 62, 66, 69], [45, 52, 57, 61, 64], [47, 54, 59, 62, 66], [43, 50, 55, 59, 62]]
BAR = 3.0
INTENSIDADE = {"solucao": 1.0, "pipeline": 0.55, "montecarlo": 0.6, "validacao": 0.5, "comparacao": 0.45,
               "banca": 0.8, "escola": 0.75, "sequencia": 0.85, "futuro": 1.0, "convite": 1.0}


def hz(m):
    """Frequência (Hz) da nota MIDI m, com Lá 4 = 440 Hz."""
    return 440.0 * 2 ** ((m - 69) / 12)


def lp(x, f, ordem=2):
    """Passa-baixas Butterworth com corte em f Hz."""
    return sosfilt(butter(ordem, f, "low", fs=SR, output="sos"), x, axis=0)


def bp(x, f1, f2):
    """Passa-faixa Butterworth de segunda ordem entre f1 e f2 Hz."""
    return sosfilt(butter(2, [f1, f2], "band", fs=SR, output="sos"), x, axis=0)


def env_adsr(n, a, r):
    """Envelope de n amostras com ataque de a segundos e soltura de r segundos."""
    e = np.ones(n)
    na, nr = int(a * SR), int(r * SR)
    e[:na] = np.linspace(0, 1, na) ** 1.5
    e[-nr:] *= np.linspace(1, 0, nr) ** 2
    return e


def pad(notas, t0, dur, vol=0.08):
    """Acorde de pad: parciais com leve desafinação e pan, ataque e soltura lentos."""
    n = int((dur + 1.6) * SR)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for m in notas:
        f = hz(m)
        for det, pan in ((-7, 0.25), (0, 0.5), (7, 0.75)):
            fd = f * 2 ** (det / 1200)
            s = sum(np.sin(2 * np.pi * fd * k * t + rng.uniform(0, 6.28)) / k ** 1.6 for k in range(1, 6))
            out[:, 0] += s * (1 - pan)
            out[:, 1] += s * pan
    out *= env_adsr(n, 1.2, 1.6)[:, None] * vol / len(notas)
    return t0, out


def pluck(m, t0, vol=0.05, tau=0.42, pan=0.5):
    """Nota dedilhada: três harmônicos com decaimento exponencial (constante tau)."""
    n = int(1.4 * SR)
    t = np.arange(n) / SR
    f = hz(m)
    s = (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t))
    s *= np.exp(-t / tau) * np.minimum(1, t / 0.004)
    return t0, np.stack([s * (1 - pan), s * pan], 1) * vol


def baixo(m, t0, dur, vol=0.07):
    """Nota de baixo sustentada por dur segundos."""
    n = int((dur + 0.6) * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * hz(m) * t) + 0.2 * np.sin(4 * np.pi * hz(m) * t)
    s *= env_adsr(n, 0.08, 0.6)
    return t0, np.stack([s, s], 1) * vol


def ruido(dur):
    """Ruído branco gaussiano de dur segundos."""
    return rng.standard_normal(int(dur * SR))


def whoosh(tc, vol=0.05, dur=0.9):
    """Varredura de ruído centrada em tc, para as trocas de cena."""
    n = int(dur * SR)
    x = ruido(dur)
    saida = np.zeros(n)
    blocos = 24
    for i in range(blocos):  # varredura de filtro passa-faixa, do agudo ao grave
        a, b = i * n // blocos, (i + 1) * n // blocos
        fc = 5000 * (0.12 ** (i / blocos))
        saida[a:b] = bp(x[a:b], max(80, fc * 0.6), min(20000, fc * 1.4))
    saida *= np.sin(np.linspace(0, np.pi, n)) ** 2
    p = np.linspace(0.2, 0.8, n)
    return tc - dur / 2, np.stack([saida * (1 - p), saida * p], 1) * vol * 3


def riser(t0, dur, vol=0.05):
    """Ruído que sobe de frequência e de volume até a revelação."""
    n = int(dur * SR)
    x = ruido(dur)
    saida = np.zeros(n)
    blocos = 30
    for i in range(blocos):
        a, b = i * n // blocos, (i + 1) * n // blocos
        fc = 300 * (25 ** (i / blocos))
        saida[a:b] = bp(x[a:b], fc * 0.7, min(20000, fc * 1.3))
    saida *= np.linspace(0, 1, n) ** 2.5
    return t0, np.stack([saida, saida], 1) * vol * 3


def impacto(t0, vol=0.22):
    """Golpe grave com queda de altura e um pouco de ruído filtrado."""
    n = int(2.5 * SR)
    t = np.arange(n) / SR
    f = 70 * np.exp(-t * 1.5) + 38
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2)
    s += lp(ruido(2.5), 900) * np.exp(-t * 9) * 0.5
    return t0, np.stack([s, s], 1) * vol


def soma(trilha, item, ganho=1.0):
    """Mistura um efeito (t0, amostras) na trilha a partir de t0, cortando o que passar do fim."""
    t0, x = item
    a = int(t0 * SR)
    if a < 0:
        x, a = x[-a:], 0
    b = min(len(trilha), a + len(x))
    trilha[a:b] += x[: b - a] * ganho


def cena_em(tl, tt):
    """Id da cena da timeline que está no ar no instante tt (o convite depois do fim)."""
    for c in tl["cenas"]:
        if c["ini"] <= tt < c["ini"] + c["dur"]:
            return c["id"]
    return "convite"


def arranjo(tl, n):
    """Compõe a trilha seca de n amostras: tensão em Si menor, revelação e Ré maior até o fim."""
    trilha = np.zeros((n, 2))
    cena = {c["id"]: c for c in tl["cenas"]}
    # Abertura e problema, crescendo até a revelação.
    t_rev = cena["solucao"]["ini"] + cena["solucao"]["falas"][0]["ini"]
    t, k = 0.0, 0
    while t < t_rev - 0.5:
        d = 6.0
        soma(trilha, pad(MENOR[k % 4], t, d, vol=0.10))
        soma(trilha, baixo(MENOR[k % 4][0] - 12, t, d, vol=0.05))
        for j, m in enumerate((MENOR[k % 4][2] + 12, MENOR[k % 4][3] + 12)):
            soma(trilha, pluck(m, t + 1.5 + j * 2.2, vol=0.035, tau=0.9, pan=0.3 + 0.4 * j))
        t += d
        k += 1
    soma(trilha, riser(t_rev - 4.0, 4.0, vol=0.06))
    soma(trilha, impacto(t_rev - 0.05))

    # Da revelação ao fim.
    t, k = t_rev, 0
    fim_musica = tl["total"] - 1.0
    while t < fim_musica - 2.0:
        ac = MAIOR[k % 4]
        nivel = INTENSIDADE.get(cena_em(tl, t), 0.7)
        soma(trilha, pad(ac, t, BAR * 2, vol=0.085), 0.5)
        soma(trilha, baixo(ac[0] - 12, t, BAR, vol=0.06 * (0.6 + 0.4 * nivel)))
        # arpejo em colcheias; nos trechos técnicos fica mais esparso
        padrao = [ac[1] + 12, ac[2] + 12, ac[3] + 12, ac[4] + 12, ac[3] + 12, ac[2] + 12]
        passo = BAR / 8
        for j in range(8):
            if nivel < 0.6 and j % 2:
                continue
            soma(trilha, pluck(padrao[j % len(padrao)], t + j * passo, vol=0.03 * nivel, tau=0.35,
                               pan=0.3 + 0.4 * (j % 2)))
        if nivel >= 0.95:  # leve pulso de percussão (ruído curto filtrado) nos tempos 2 e 4
            for j in (1, 3):
                nb = int(0.12 * SR)
                x = bp(ruido(0.12), 4000, 12000) * np.exp(-np.arange(nb) / SR / 0.03)
                soma(trilha, (t + j * BAR / 4, np.stack([x, x], 1) * 0.02))
        t += BAR
        k += 1
    # acorde final (Ré maior com nona) sustentado
    soma(trilha, pad([50, 57, 62, 64, 66, 69], fim_musica - 2.0, 4.0, vol=0.11))
    soma(trilha, baixo(38, fim_musica - 2.0, 3.0, vol=0.06))

    # whooshes nas trocas de cena (menos na revelação, que já tem impacto)
    for c in tl["cenas"][1:]:
        if c["id"] != "solucao":
            soma(trilha, whoosh(c["ini"], vol=0.045))
    return trilha


def reverb(trilha):
    """Reverberação por convolução com uma resposta ao impulso sintética de 2,6 s."""
    n = len(trilha)
    ir_n = int(2.6 * SR)
    ir_t = np.arange(ir_n) / SR
    ir = np.stack([rng.standard_normal(ir_n), rng.standard_normal(ir_n)], 1) * np.exp(-ir_t / 0.55)[:, None]
    ir = lp(ir, 5000) / np.sqrt(np.sum(ir ** 2, axis=0))
    molhado = np.stack([fftconvolve(trilha[:, i], ir[:, i])[:n] for i in range(2)], 1)
    return lp(trilha * 0.75 + molhado * 0.55, 9000)


def narracao(tl, n):
    """Posiciona as falas (voz/<id>.wav, reamostradas a 48 kHz); devolve a voz e a máscara de fala a 100 Hz."""
    voz = np.zeros(n)
    ativo = np.zeros(int(tl["total"] * 100) + 200)
    for c in tl["cenas"]:
        for f in c["falas"]:
            with wave.open(f"voz/{f['id']}.wav") as w:
                x = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float64) / 32768
                sr = w.getframerate()
            x = resample_poly(x, 320, 147) if sr == 22050 else resample_poly(x, SR, sr)
            a = int(f["abs"] * SR)
            voz[a:a + len(x)] += x[: n - a]
            ativo[int(f["abs"] * 100): int((f["abs"] + len(x) / SR) * 100)] = 1
    voz = sosfilt(butter(2, 80, "high", fs=SR, output="sos"), voz)
    voz *= 0.92 / max(1e-9, np.max(np.abs(voz)))
    return voz, ativo


def ducking(trilha, ativo):
    """Trilha a 35% durante a fala e 100% nas pausas (ataque rápido, soltura lenta), com pico em 0,42."""
    g = np.empty_like(ativo, dtype=float)
    nivel = 1.0
    for i, a in enumerate(ativo):
        alvo = 0.35 if a else 1.0
        nivel += (alvo - nivel) * (0.25 if alvo < nivel else 0.035)
        g[i] = nivel
    ganho = np.interp(np.arange(len(trilha)) / SR, np.arange(len(g)) / 100, g)
    trilha = trilha * ganho[:, None]
    return trilha * (0.42 / np.max(np.abs(trilha)))


def gravar(caminho, sinal):
    """Grava um sinal estéreo em [-1, 1] como WAV PCM de 16 bits a 48 kHz."""
    # O pylint deduz Wave_read para wave.open(); no modo "wb" o objeto é um Wave_write.
    # pylint: disable=no-member
    with wave.open(caminho, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((sinal * 32767).astype(np.int16).tobytes())


def main():
    """Lê timeline.json e voz/, compõe a trilha e grava audio/mix.wav e audio/trilha.wav."""
    with open("timeline.json", encoding="utf-8") as fh:
        tl = json.load(fh)
    total = tl["total"]
    n = int(total * SR) + SR
    trilha = reverb(arranjo(tl, n))
    voz, ativo = narracao(tl, n)
    trilha = ducking(trilha, ativo)

    fade = np.ones(n)
    nf = int(3.0 * SR)
    fim = int((total - 0.2) * SR)
    fade[fim - nf:fim] = np.linspace(1, 0, nf)
    fade[fim:] = 0
    mix = np.clip((trilha + voz[:, None]) * fade[:, None], -1, 1)
    os.makedirs("audio", exist_ok=True)
    gravar("audio/mix.wav", mix)
    gravar("audio/trilha.wav", np.clip(trilha * fade[:, None], -1, 1))
    print("ok", round(total, 1), "s; pico voz", round(np.max(np.abs(voz)), 2),
          "pico trilha", round(np.max(np.abs(trilha)), 2))


if __name__ == "__main__":
    main()
