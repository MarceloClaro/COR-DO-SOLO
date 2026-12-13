"""Legendas SRT/VTT a partir da linha do tempo da narração.

Regras de legibilidade:
- no máximo 2 linhas por legenda, cada uma com até 42 caracteres;
- a fala é quebrada primeiro nas frases, depois nas vírgulas e só então entre palavras;
- nenhuma legenda fica com uma sobra curta, como uma ou duas palavras soltas;
- o tempo de cada fala é dividido entre as legendas na proporção do texto.
"""
import re

LARGURA = 42
MINIMO = 16  # caracteres: abaixo disso a legenda pisca rápido demais


def tempo(seg, sep=","):
    """Tempo em segundos no formato das legendas: 00:01:02,345 (SRT) ou 00:01:02.345 (VTT)."""
    ms = int(round(seg * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}{sep}{ms:03d}"


def _linhas(texto, largura=LARGURA):
    """Uma linha, ou duas linhas equilibradas; None se não couber em duas."""
    if len(texto) <= largura:
        return [texto]
    pal = texto.split()
    melhor, menor_custo = None, None
    for i in range(1, len(pal)):
        a, b = " ".join(pal[:i]), " ".join(pal[i:])
        if len(a) <= largura and len(b) <= largura:
            custo = abs(len(a) - len(b))
            if menor_custo is None or custo < menor_custo:
                melhor, menor_custo = [a, b], custo
    return melhor


def _cabe(texto, largura=LARGURA):
    return _linhas(texto, largura) is not None


def _pedacos(texto, largura):
    pedacos = []
    for frase in re.split(r"(?<=[.!?:;])\s+", texto.strip()):
        if _cabe(frase, largura):
            pedacos.append(frase)
            continue
        atual = ""
        for parte in re.split(r"(?<=,)\s+", frase):
            cand = f"{atual} {parte}".strip()
            if _cabe(cand, largura):
                atual = cand
                continue
            for palavra in parte.split():
                cand = f"{atual} {palavra}".strip()
                if _cabe(cand, largura):
                    atual = cand
                else:
                    pedacos.append(atual)
                    atual = palavra
        if atual:
            pedacos.append(atual)
    return [p for p in pedacos if p]


def _sem_sobras(pedacos, largura, minimo):
    """Junta ou reequilibra legendas curtas demais com a vizinha."""
    i = 0
    while len(pedacos) > 1 and i < len(pedacos):
        if len(pedacos[i]) >= minimo:
            i += 1
            continue
        j = i - 1 if i > 0 else i + 1
        a, b = sorted((i, j))
        junto = f"{pedacos[a]} {pedacos[b]}"
        if _cabe(junto, largura):
            pedacos[a:b + 1] = [junto]
            i = max(0, a - 1)
            continue
        esq, dir_ = pedacos[a].split(), pedacos[b].split()
        if j < i:  # passa palavras do fim da anterior para a curta
            while len(" ".join(dir_)) < minimo and len(esq) > 1 and _cabe(" ".join([esq[-1]] + dir_), largura):
                dir_.insert(0, esq.pop())
        else:      # passa palavras do começo da seguinte para a curta
            while len(" ".join(esq)) < minimo and len(dir_) > 1 and _cabe(" ".join(esq + [dir_[0]]), largura):
                esq.append(dir_.pop(0))
        pedacos[a], pedacos[b] = " ".join(esq), " ".join(dir_)
        i += 1
    return pedacos


def blocos(texto, largura=LARGURA, minimo=MINIMO):
    """Divide o texto em legendas de até duas linhas (separadas por \\n)."""
    return ["\n".join(_linhas(p, largura)) for p in _sem_sobras(_pedacos(texto, largura), largura, minimo)]


def cues_da_fala(ini, fim, texto, largura=LARGURA):
    """Legendas (início, fim, texto) de uma fala, com o tempo dividido na proporção do texto."""
    bs = blocos(texto, largura)
    pesos = [len(b.replace("\n", " ")) for b in bs]
    total = sum(pesos)
    cues, t = [], ini
    for k, (b, w) in enumerate(zip(bs, pesos)):
        d = fim - t if k == len(bs) - 1 else (fim - ini) * w / total
        cues.append((t, t + d, b))
        t += d
    return cues


def cues_da_timeline(tl):
    """Legendas de todas as falas da linha do tempo, em segundos desde o início do vídeo."""
    cues = []
    for c in tl["cenas"]:
        for f in c["falas"]:
            cues += cues_da_fala(c["ini"] + f["ini"], c["ini"] + f["fim"], f["legenda"])
    return cues


def srt(cues):
    """Legendas no formato SubRip (.srt)."""
    return "".join(f"{i}\n{tempo(a)} --> {tempo(b)}\n{txt}\n\n" for i, (a, b, txt) in enumerate(cues, 1))


def vtt(cues):
    """Legendas no formato WebVTT (.vtt)."""
    return "WEBVTT\n\n" + "".join(f"{tempo(a, '.')} --> {tempo(b, '.')}\n{txt}\n\n" for a, b, txt in cues)
