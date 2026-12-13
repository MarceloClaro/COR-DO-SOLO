"""Renderiza o vídeo em paralelo e monta master (alta qualidade) e versão web (<= 14,5 MB).

    python montar.py render    # quadros -> seg/*.mp4 -> video.mp4 (sem áudio)
    python montar.py master    # + mix.wav + legendas -> saida/GeoMaker_Solo_banca.mp4
    python montar.py web [crf] # versão leve para a página
"""
import json
import multiprocessing as mp
import pathlib
import subprocess
import sys
import time

import legendas as leg

AQUI = pathlib.Path(__file__).resolve().parent
TL = json.loads((AQUI / "timeline.json").read_text(encoding="utf-8"))
FPS = TL["fps"]
N = int(round(TL["total"] * FPS))
SEG = AQUI / "seg"
SAIDA = AQUI / "saida"
COR = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]
VF = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"


def trabalhar(args):
    """Renderiza os quadros a..b-1 e os codifica em seg/seg_<i>.mp4 (um processo por segmento)."""
    i, a, b = args
    import cenas  # pylint: disable=import-outside-toplevel  # pesado (fontes, capturas): só o render precisa
    out = SEG / f"seg_{i:02d}.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1280x720",
           "-r", str(FPS), "-i", "-", "-vf", VF, "-c:v", "libx264", "-preset", "medium", "-crf", "14",
           "-threads", "2", *COR, str(out)]
    t0 = time.time()
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as p:  # ao sair, fecha a entrada e espera o ffmpeg
        for f in range(a, b):
            p.stdin.write(cenas.quadro(f / FPS).tobytes())
    return i, b - a, time.time() - t0


def render():
    """Renderiza o vídeo em 12 segmentos (4 processos) e os junta em video.mp4, sem áudio."""
    SEG.mkdir(exist_ok=True)
    partes = 12
    lim = [round(N * k / partes) for k in range(partes + 1)]
    tarefas = [(i, lim[i], lim[i + 1]) for i in range(partes)]
    t0 = time.time()
    with mp.Pool(4) as pool:
        for i, n, dt in pool.imap_unordered(trabalhar, tarefas):
            print(f"segmento {i:02d}: {n} quadros em {dt:.0f} s", flush=True)
    lista = SEG / "lista.txt"
    lista.write_text("".join(f"file 'seg_{i:02d}.mp4'\n" for i in range(partes)))
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lista),
                    "-c", "copy", str(AQUI / "video.mp4")], check=True)
    print(f"render: {N} quadros em {time.time() - t0:.0f} s")


def legendas():
    """Grava as legendas em SRT e VTT na pasta saida/ e devolve o caminho do SRT."""
    cues = leg.cues_da_timeline(TL)
    SAIDA.mkdir(exist_ok=True)
    (SAIDA / "legendas_pt-BR.srt").write_text(leg.srt(cues), encoding="utf-8")
    (SAIDA / "legendas_pt-BR.vtt").write_text(leg.vtt(cues), encoding="utf-8")
    return SAIDA / "legendas_pt-BR.srt"


META = [
    "-metadata",
    "title=GeoMaker Solo: rigor, comparação e educação (apresentação à banca)",
    "-metadata",
    "artist=Prof. Marcelo Claro",
    "-metadata",
    "language=por",
    "-metadata:s:a:0",
    "language=por",
    "-metadata:s:s:0",
    "language=por",
    "-metadata:s:s:0",
    "title=Português (Brasil)",
]


def master():
    """Versão master: vídeo sem recompressão, mix.wav em AAC 192k e legendas embutidas."""
    srt = legendas()
    out = SAIDA / "GeoMaker_Solo_banca.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(AQUI / "video.mp4"),
            "-i",
            str(AQUI / "audio" / "mix.wav"),
            "-i",
            str(srt),
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-map",
            "2:s",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-c:s",
            "mov_text",
            *META,
            "-movflags",
            "+faststart",
            str(out),
        ],
        check=True,
    )
    print(out, out.stat().st_size / 1e6, "MB")


def web(crf="27"):
    """Versão leve para a página (H.264 veryslow, AAC 80k) e a capa em JPEG."""
    srt = legendas()
    out = SAIDA / "GeoMaker_Solo_banca_web.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(AQUI / "video.mp4"),
            "-i",
            str(AQUI / "audio" / "mix.wav"),
            "-i",
            str(srt),
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-map",
            "2:s",
            "-c:v",
            "libx264",
            "-preset",
            "veryslow",
            "-tune",
            "animation",
            "-crf",
            str(crf),
            "-x264-params",
            "keyint=250:min-keyint=25",
            "-profile:v",
            "high",
            "-pix_fmt",
            "yuv420p",
            *COR,
            "-c:a",
            "aac",
            "-b:a",
            "80k",
            "-c:s",
            "mov_text",
            *META,
            "-movflags",
            "+faststart",
            str(out),
        ],
        check=True,
    )
    print(out, out.stat().st_size / 1e6, "MB")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "50.5", "-i", str(out), "-frames:v", "1", "-q:v", "3",
                    str(SAIDA / "capa.jpg")], check=True)


if __name__ == "__main__":
    etapa = sys.argv[1] if len(sys.argv) > 1 else "render"
    {"render": render, "master": master, "web": lambda: web(*sys.argv[2:3]), "legendas": legendas}[etapa]()
