"""Monta o vídeo narrado (docs/demo.mp4) e o GIF (docs/demo.gif) do README.

As cenas ficam em demo_cenas.py (aplicativo, laudo e cartões de texto) e demo_graficos.py (infográficos com os números
do exemplo); a fala, em narracao_demo.py. Aqui estão a ordem das cenas, as passagens de uma para a outra e a gravação.

    python gerar_demo.py --telas telas --narracao voz --mp4 ../../../docs/demo.mp4
    python gerar_demo.py --telas telas --narracao voz --gif ../../../docs/demo.gif --capa ../../../site/video/capa.jpg

A pasta das telas vem de telas_demo.js (uma visita real no celular, com o laudo) e de telas_navegador.js; o passo a
passo está no README.md desta pasta. Os quadros são desenhados em paralelo e vão direto para o ffmpeg. Junto com o vídeo
ficam exemplo.json e falas.json, os números e as falas que ele traz: os testes, o roteiro comentado e a página do site
saem deles.
"""
import argparse
import functools
import json
import multiprocessing as mp
import os
import pathlib
import shutil
import subprocess
import threading

from PIL import Image, ImageFilter

import demo_cenas as K
import demo_graficos as D
import legendas as LG
import narracao_demo as N
from demo_base import H, W, Cena, lerp, na_frase, suave

EXEMPLO = pathlib.Path(__file__).resolve().parent / "exemplo.json"  # números do exemplo mostrados no vídeo publicado
CHICOTE, FOCO = 5, 12  # quadros do chicote em cada cena; quadros da passagem por foco
ROTEIRO_NARRADO = [  # cena de narracao_demo.CENAS, função que a desenha e passagem de chegada
    ("gancho", K.cena_gancho, None),
    ("dor", K.cena_dor, "foco"),
    ("titulo", K.cena_titulo, "foco"),
    ("folha", D.cena_folha, "chicote"),
    ("entrada", K.cena_entrada, "foco"),
    ("dolly", K.cena_dolly, "foco"),
    ("classificacao", K.cena_classificacao, "chicote"),
    ("acerto", D.cena_acerto, "foco"),
    ("montecarlo", D.cena_montecarlo, "foco"),
    ("sensibilidade", K.cena_sensibilidade, "foco"),
    ("territorio", K.cena_territorio, "chicote"),
    ("agua", D.cena_agua, "foco"),
    ("imovel", D.cena_imovel, "foco"),
    ("integrada", D.cena_integrada, "foco"),
    ("culturas", K.cena_culturas, "foco"),
    ("contas", D.cena_contas, "chicote"),
    ("laudo", K.cena_laudo, "foco"),
    ("desktop", K.cena_desktop, "chicote"),
    ("aparelhos", K.cena_aparelhos, "foco"),
    ("escola", K.cena_escola, "foco"),
    ("oferta", K.cena_oferta, "chicote"),
    ("convite", K.cena_convite, "foco"),
    ("final", K.cena_final, "foco"),
]

GIF_FPS, GIF_WH = 10, (720, 405)
ROTEIRO_GIF = [  # cena, segundos no GIF e o trecho mostrado, do começo ao fim: (frase, fração da frase)
    ("titulo", 2.2, (0, 0.2), (1, 1.0)),
    ("folha", 3.2, (1, 0.1), (2, 0.8)),
    ("entrada", 2.6, (0, 0.3), (1, 0.6)),
    ("dolly", 2.8, (0, 0.4), (1, 1.0)),
    ("acerto", 2.6, (1, 0.1), (2, 1.0)),
    ("agua", 3.0, (0, 0.1), (2, 0.8)),
    ("imovel", 2.8, (0, 0.2), (1, 1.0)),
    ("laudo", 2.6, (0, 0.2), (1, 0.95)),
    ("final", 2.6, (0, 0.0), (0, 0.9)),
]


def planejar(info):
    """Cada cena com a passagem de chegada, o instante em que começa, a duração, os quadros e os tempos das frases."""
    return [{"nome": nome, "cena": cena, "chegada": chegada, "t0": t0, "seg": t1 - t0, "n": round((t1 - t0) * N.FPS),
             "frases": N.tempos(info, nome)}
            for (nome, cena, chegada), (t0, t1) in zip(ROTEIRO_NARRADO, N.capitulos(info))]


# --------------------------------------------------------------- passagens --
def _chicote(a, b, u):
    """A câmera corre da cena a para a b (u de 0 a 1), com o borrão da velocidade."""
    passo = 0.5 / (2 * CHICOTE + 1)
    pano = Image.new("RGB", (2 * W, H))
    pano.paste(a, (0, 0))
    pano.paste(b, (W, 0))
    pano = pano.filter(ImageFilter.BoxBlur((W * (suave(u + passo) - suave(u - passo)) / 2, 0)))
    x = round(W * suave(u))
    return pano.crop((x, 0, x + W, H))


def _foco(a, b, u):
    """A cena a perde o foco e some enquanto a b fica nítida (u de 0 a 1)."""
    return Image.blend(a.filter(ImageFilter.GaussianBlur(2 + 12 * u)), b.filter(ImageFilter.GaussianBlur(10 * (1 - u))),
                       suave(u))


# ------------------------------------------------------------------- vídeo --
_OBRA = {}  # a Cena e o plano, herdados pelos processos que desenham (fork)


def _quadro(i, k):
    """Quadro k da cena i, sem a passagem."""
    c, p = _OBRA["c"], _OBRA["plano"][i]
    c.seg, c.frases = p["seg"], p["frases"]
    return p["cena"](c, k / (p["n"] - 1)).convert("RGB")


@functools.lru_cache(maxsize=4)
def _ponta(i, fim):
    """Último (fim) ou primeiro quadro da cena i, para as passagens."""
    return _quadro(i, _OBRA["plano"][i]["n"] - 1 if fim else 0)


def _montado(i, k):
    """Quadro k da cena i como aparece no vídeo, com as passagens de chegada e de saída."""
    p, img = _OBRA["plano"][i], _quadro(i, k)
    if p["chegada"] == "chicote" and k < CHICOTE:
        return _chicote(_ponta(i - 1, True), img, (CHICOTE + 1 + k) / (2 * CHICOTE + 1))
    if p["chegada"] == "foco" and k < FOCO:
        return _foco(_ponta(i - 1, True), img, (k + 1) / (FOCO + 1))
    falta = p["n"] - k  # quadros até a próxima cena
    if falta <= CHICOTE and i + 1 < len(_OBRA["plano"]) and _OBRA["plano"][i + 1]["chegada"] == "chicote":
        return _chicote(img, _ponta(i + 1, False), (CHICOTE + 1 - falta) / (2 * CHICOTE + 1))
    return img


def _trecho(tarefa):
    """Quadros k0 a k1 - 1 da cena i, em RGB cru."""
    i, k0, k1 = tarefa
    return b"".join(_montado(i, k).tobytes() for k in range(k0, k1))


def _desenhar(plano, destino, processos):
    """Desenha o vídeo inteiro em paralelo e escreve os quadros, em ordem, no destino."""
    vagas = threading.BoundedSemaphore(3 * processos)  # quadros prontos à espera do ffmpeg não enchem a memória

    def tarefas():
        for i, p in enumerate(plano):
            for k in range(0, p["n"], 8):
                vagas.acquire()  # pylint: disable=consider-using-with  # quem libera é o laço que grava
                yield i, k, min(k + 8, p["n"])

    with mp.get_context("fork").Pool(processos) as pool:
        for n, trecho in enumerate(pool.imap(_trecho, tarefas())):
            destino.write(trecho)
            vagas.release()
            if n % 120 == 119:
                print(f"  {(n + 1) * 8 // N.FPS} s desenhados", flush=True)


def _som(plano, info, voz):
    """Mistura da voz com a trilha: uma camada a mais por parte do roteiro, e impacto no título, na oferta e no fim."""
    em = {p["nome"]: p["t0"] for p in plano}
    oferta = next(p for p in plano if p["nome"] == "oferta")
    cortes = [(p["t0"], "whoosh") for p in plano if p["chegada"] == "chicote"]
    cortes += [(em["titulo"] + 0.5, "impacto"), (em["oferta"] + oferta["frases"][1]["ini"] + 1.0, "impacto"),
               (em["final"] + 0.2, "impacto")]
    camadas = {"arpejo": [(em["titulo"], em["final"] + 60, 1.0)],
               "pulso": [(em["folha"], em["escola"], 0.6), (em["oferta"], em["convite"], 1.0)],
               "brilho": [(em["oferta"], em["final"] + 3, 1.0)]}
    return N.mixar(info, cortes, voz, camadas)


def gravar_mp4(c, voz, saida, processos):
    """Vídeo narrado, com a trilha e as legendas embutidas (e em .srt, ao lado). Devolve a duração em segundos."""
    info = json.loads((voz / "falas.json").read_text(encoding="utf-8"))
    plano, srt = planejar(info), saida.with_suffix(".srt")
    _OBRA.update(c=c, plano=plano)
    for i, p in enumerate(plano):  # um quadro de cada cena enche os caches antes de dividir o trabalho
        _quadro(i, p["n"] // 2)
    mix = _som(plano, info, voz)
    srt.write_text(LG.srt(N.legendas(info)), encoding="utf-8")
    cor = ("-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709")
    comando = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
               "-r", str(N.FPS), "-i", "-", "-i", str(mix), "-i", str(srt), "-map", "0:v", "-map", "1:a", "-map", "2:s",
               "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p", *cor, "-c:v", "libx264", "-crf", "25",
               "-preset", "slow", "-x264-params", "aq-mode=3", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000",
               "-c:a", "aac", "-b:a", "112k", "-c:s", "mov_text", "-metadata:s:a:0", "language=por",
               "-metadata:s:s:0", "language=por", "-movflags", "+faststart", str(saida)]
    with subprocess.Popen(comando, stdin=subprocess.PIPE) as ff:
        _desenhar(plano, ff.stdin, processos)
        ff.stdin.close()
        if ff.wait():
            raise RuntimeError("o ffmpeg falhou")
    shutil.copyfile(c.pasta / "exemplo.json", EXEMPLO)
    shutil.copyfile(voz / "falas.json", N.FALAS_DO_VIDEO)
    return N.capitulos(info)[-1][1]


# --------------------------------------------------------------------- GIF --
def quadros_gif(c, info):
    """Quadros do GIF: trechos acelerados das mesmas cenas, com uma parada no fim de cada um para dar tempo de ler."""
    funcoes, anterior = {nome: cena for nome, cena, _ in ROTEIRO_NARRADO}, None
    for nome, seg, de, ate in ROTEIRO_GIF:
        c.seg = N.duracao_cena(info, nome)
        c.frases = [dict(f, aula=None) for f in N.tempos(info, nome)]  # o selo "Na aula" é da voz, que aqui não há
        t0, t1, n = na_frase(c, *de), na_frase(c, *ate), round(seg * GIF_FPS)
        for j in range(n):
            ts = lerp(t0, t1, min(1.0, j / (0.72 * n)))
            img = funcoes[nome](c, ts / c.seg).convert("RGB")
            if anterior is not None and j < 2:
                img = _foco(anterior, img, (j + 1) / 3)
            yield img.resize(GIF_WH, Image.LANCZOS)
        anterior = img


def gravar_gif(c, voz, saida):
    """GIF curto e sem som. Devolve a duração em segundos."""
    info = json.loads((voz / "falas.json").read_text(encoding="utf-8"))
    filtro = ("split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];"
              "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle")
    comando = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
               "-s", f"{GIF_WH[0]}x{GIF_WH[1]}", "-r", str(GIF_FPS), "-i", "-", "-vf", filtro, "-loop", "0", str(saida)]
    n = 0
    with subprocess.Popen(comando, stdin=subprocess.PIPE) as ff:
        for n, img in enumerate(quadros_gif(c, info), 1):
            ff.stdin.write(img.tobytes())
        ff.stdin.close()
        if ff.wait():
            raise RuntimeError("o ffmpeg falhou")
    return n / GIF_FPS


def main():
    """Grava o que for pedido: o vídeo, o GIF e a capa."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--telas", type=pathlib.Path, required=True, help="pasta das capturas e do laudo")
    ap.add_argument("--narracao", type=pathlib.Path, required=True, help="pasta gravada por narracao_demo.py")
    ap.add_argument("--mp4", type=pathlib.Path, help="vídeo narrado a gravar")
    ap.add_argument("--gif", type=pathlib.Path, help="GIF a gravar")
    ap.add_argument("--capa", type=pathlib.Path, help="capa do vídeo a gravar (JPEG)")
    ap.add_argument("--processos", type=int, default=os.cpu_count())
    a = ap.parse_args()
    c = Cena(a.telas)
    for saida, gravar in ((a.mp4, lambda: gravar_mp4(c, a.narracao, a.mp4, a.processos)),
                          (a.gif, lambda: gravar_gif(c, a.narracao, a.gif))):
        if saida:
            print(f"{saida}: {gravar():.1f} s, {saida.stat().st_size / 1e6:.1f} MB")
    if a.capa:
        K.capa(c).save(a.capa, quality=88, optimize=True, progressive=True)


if __name__ == "__main__":
    main()
