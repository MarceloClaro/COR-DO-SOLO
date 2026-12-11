"""Renderiza o vídeo em paralelo e monta master (alta qualidade) e versão web (<= 14,5 MB).

    python montar.py render    # quadros -> seg/*.mp4 -> video.mp4 (sem áudio)
    python montar.py master    # + mix.wav + legendas -> saida/GeoMaker_Solo_banca.mp4
    python montar.py web [crf] # versão leve para a página
"""
import json
import multiprocessing as mp
import pathlib
import re
import subprocess
import sys
import time

AQUI = pathlib.Path(__file__).resolve().parent
TL = json.loads((AQUI / "timeline.json").read_text())
FPS = TL["fps"]
N = int(round(TL["total"] * FPS))
SEG = AQUI / "seg"
SAIDA = AQUI / "saida"
COR = ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"]
VF = "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p"


def trabalhar(args):
    i, a, b = args
    import cenas
    out = SEG / f"seg_{i:02d}.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1280x720",
           "-r", str(FPS), "-i", "-", "-vf", VF, "-c:v", "libx264", "-preset", "medium", "-crf", "14",
           "-threads", "2", *COR, str(out)]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    t0 = time.time()
    for f in range(a, b):
        p.stdin.write(cenas.quadro(f / FPS).tobytes())
    p.stdin.close()
    p.wait()
    return i, b - a, time.time() - t0


def render():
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


def _ts(s, sep=","):
    h, r = divmod(s, 3600)
    m, r = divmod(r, 60)
    return f"{int(h):02d}:{int(m):02d}:{int(r):02d}{sep}{int(round((r - int(r)) * 1000)):03d}"


def _partes(texto, limite=84):
    """Divide a legenda em blocos de até ~84 caracteres (duas linhas), em pontuação quando possível."""
    if len(texto) <= limite:
        return [texto]
    pedacos = re.split(r"(?<=[.:;?!,])\s+", texto)
    blocos, atual = [], ""
    for p in pedacos:
        if atual and len(atual) + 1 + len(p) > limite:
            blocos.append(atual)
            atual = p
        else:
            atual = (atual + " " + p).strip()
    if atual:
        blocos.append(atual)
    final = []
    for b in blocos:
        while len(b) > limite:
            corte = b.rfind(" ", 0, limite)
            final.append(b[:corte])
            b = b[corte + 1:]
        final.append(b)
    return final


def _duas_linhas(texto, largura=42):
    if len(texto) <= largura:
        return texto
    meio = len(texto) // 2
    esq, dir_ = texto.rfind(" ", 0, meio + 1), texto.find(" ", meio)
    corte = esq if dir_ < 0 or (esq >= 0 and meio - esq <= dir_ - meio) else dir_
    return texto[:corte] + "\n" + texto[corte + 1:]


def legendas():
    cues = []
    for c in TL["cenas"]:
        for f in c["falas"]:
            ini, fim = c["ini"] + f["ini"], c["ini"] + f["fim"]
            blocos = _partes(f["legenda"])
            tot = sum(len(b) for b in blocos)
            t = ini
            for b in blocos:
                d = (fim - ini) * len(b) / tot
                cues.append((t, t + d, _duas_linhas(b)))
                t += d
    srt = "".join(f"{i + 1}\n{_ts(a)} --> {_ts(b)}\n{txt}\n\n" for i, (a, b, txt) in enumerate(cues))
    vtt = "WEBVTT\n\n" + "".join(f"{_ts(a, '.')} --> {_ts(b, '.')}\n{txt}\n\n" for a, b, txt in cues)
    SAIDA.mkdir(exist_ok=True)
    (SAIDA / "legendas_pt-BR.srt").write_text(srt)
    (SAIDA / "legendas_pt-BR.vtt").write_text(vtt)
    return SAIDA / "legendas_pt-BR.srt"


META = ["-metadata", "title=GeoMaker Solo: rigor, comparação e educação (apresentação à banca)",
        "-metadata", "artist=Prof. Marcelo Claro", "-metadata", "language=por",
        "-metadata:s:a:0", "language=por", "-metadata:s:s:0", "language=por", "-metadata:s:s:0", "title=Português (Brasil)"]


def master():
    srt = legendas()
    out = SAIDA / "GeoMaker_Solo_banca.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(AQUI / "video.mp4"), "-i", str(AQUI / "audio" / "mix.wav"),
                    "-i", str(srt), "-map", "0:v", "-map", "1:a", "-map", "2:s", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
                    "-c:s", "mov_text", *META, "-movflags", "+faststart", str(out)], check=True)
    print(out, out.stat().st_size / 1e6, "MB")


def web(crf="27"):
    srt = legendas()
    out = SAIDA / "GeoMaker_Solo_banca_web.mp4"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(AQUI / "video.mp4"), "-i", str(AQUI / "audio" / "mix.wav"),
                    "-i", str(srt), "-map", "0:v", "-map", "1:a", "-map", "2:s",
                    "-c:v", "libx264", "-preset", "veryslow", "-tune", "animation", "-crf", str(crf),
                    "-x264-params", "keyint=250:min-keyint=25", "-profile:v", "high", "-pix_fmt", "yuv420p", *COR,
                    "-c:a", "aac", "-b:a", "80k", "-c:s", "mov_text", *META, "-movflags", "+faststart", str(out)],
                   check=True)
    print(out, out.stat().st_size / 1e6, "MB")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "50.5", "-i", str(out), "-frames:v", "1", "-q:v", "3",
                    str(SAIDA / "capa.jpg")], check=True)


if __name__ == "__main__":
    etapa = sys.argv[1] if len(sys.argv) > 1 else "render"
    {"render": render, "master": master, "web": lambda: web(*sys.argv[2:3]), "legendas": legendas}[etapa]()
