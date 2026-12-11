"""Gera o GIF de demonstração do README (docs/demo.gif) a partir de capturas de tela.

Efeitos de câmera feitos com Pillow + NumPy: profundidade de campo (fundo desfocado
com paralaxe), aparelho em perspectiva 3D, dolly-in até o resultado, whip-pan com
desfoque de movimento, páginas do laudo em leque, rack focus entre dois aparelhos e
cartões de título/créditos. A versão do cartão final vem de dados/autor.json.

    python ferramentas/gerar_demo.py --telas pasta_das_capturas --saida ../docs/demo.gif --mp4 ../docs/demo.mp4

Capturas esperadas na pasta (celular 390x844 a 2x, desktop 1280x720 a 1,5x), feitas por
ferramentas/capturar_telas.js (Playwright): web_pagina.png (página inteira do app offline,
cabeçalho estático), web_barra.png (barra fixa do resultado), web_escuro.png,
web_historico.png, st_topo.png, st_resumo.png, st_mapa.png, st_validacao.png e
posicoes.json (posições em px CSS: topo, horizonte, resultado). Mais três páginas do laudo
em PDF (`pdftoppm -r 130 -png -singlefile`): laudo_capa.png, laudo_mapa.png e
laudo_tabela.png.
Requer ffmpeg no PATH para montar o GIF (e o MP4 opcional).
"""
import argparse
import json
import math
import pathlib
import shutil
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

RAIZ = pathlib.Path(__file__).resolve().parents[1]
W, H = 1280, 720            # resolução de trabalho
SAIDA_WH = (720, 405)       # resolução do GIF
FPS = 10
BARRA = 34                  # faixas "cinemascope"
ACENTO = (176, 74, 28)
FONTES = pathlib.Path("/usr/share/fonts/opentype/inter")


def fonte(peso, tam):
    for nome in (f"InterDisplay-{peso}.otf", f"Inter-{peso}.otf"):
        p = FONTES / nome
        if p.exists():
            return ImageFont.truetype(str(p), tam)
    return ImageFont.truetype("DejaVuSans-Bold.ttf" if peso in ("Bold", "SemiBold") else "DejaVuSans.ttf", tam)


# ------------------------------------------------------------------ utilidades --
def suave(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * t * (t * (6 * t - 15) + 10)


def entre(t, a, b):
    return min(max((t - a) / (b - a), 0.0), 1.0) if b > a else float(t >= b)


def lerp(a, b, t):
    return a + (b - a) * t


def coeficientes(destino, origem):
    """Coeficientes de Image.PERSPECTIVE que levam a saída (destino) à textura (origem)."""
    A, B = [], []
    for (x, y), (X, Y) in zip(destino, origem):
        A += [[x, y, 1, 0, 0, 0, -X * x, -X * y], [0, 0, 0, x, y, 1, -Y * x, -Y * y]]
        B += [X, Y]
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()


def projetar(w, h, cx, cy, escala, rx=0.0, ry=0.0, rz=0.0, f=1900.0):
    """Cantos de um plano w x h girado em 3D e projetado com câmera de distância focal f."""
    rx, ry, rz = map(math.radians, (rx, ry, rz))
    Rx = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
    Ry = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
    Rz = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
    R = Rz @ Ry @ Rx
    pts = []
    for x, y in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)):
        X, Y, Z = R @ np.array([x * escala, y * escala, 0.0])
        k = f / (f + Z)
        pts.append((cx + X * k, cy + Y * k))
    return pts


def camada(tex, cx, cy, escala, rx=0.0, ry=0.0, rz=0.0):
    """Textura RGBA posta em perspectiva numa tela W x H transparente."""
    fator = min(1.0, escala * 1.25)
    if fator < 0.98:  # reduz antes (filtro de área) para o texto não serrilhar
        tex = tex.resize((max(1, round(tex.width * fator)), max(1, round(tex.height * fator))), Image.LANCZOS)
        escala /= fator
    tw, th = tex.size
    dst = projetar(tw, th, cx, cy, escala, rx, ry, rz)
    c = coeficientes(dst, [(0, 0), (tw, 0), (tw, th), (0, th)])
    return tex.transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC, fillcolor=(0, 0, 0, 0))


def com_sombra(tela, lay, raio=28, dx=18, dy=30, forca=0.55, desfoque=0.0):
    if desfoque > 0.3:
        lay = lay.filter(ImageFilter.GaussianBlur(desfoque))
    a = lay.getchannel("A").filter(ImageFilter.GaussianBlur(raio)).point(lambda v: int(v * forca))
    sombra = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sombra.putalpha(ImageChops.offset(a, dx, dy))
    tela.alpha_composite(sombra)
    tela.alpha_composite(lay)


def arredondar(img, raio):
    m = Image.new("L", img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, img.width - 1, img.height - 1), raio, fill=255)
    out = img.convert("RGBA")
    out.putalpha(ImageChops.multiply(out.getchannel("A"), m))
    return out


def desfoque_movimento(img, intensidade, direcao=1):
    """Whip-pan: média de cópias deslocadas na horizontal."""
    if intensidade < 2:
        return img
    a = np.asarray(img.convert("RGB"), np.float32)
    passos = max(14, int(intensidade / 5))
    acc = np.zeros_like(a)
    for i in range(passos):
        acc += np.roll(a, int(direcao * intensidade * i / passos), axis=1)
    return Image.fromarray((acc / passos).astype(np.uint8))


# -------------------------------------------------------------------- cenário --
class Cena:
    def __init__(self, telas):
        self.t = telas
        solo = Image.open(RAIZ.parent / "imagens" / "solo3.jpg").convert("RGB")
        sw, sh = solo.size
        self.solo = solo.crop((int(sw * 0.24), int(sh * 0.22), int(sw * 0.84), int(sh * 0.86))).resize((1700, 1180), Image.LANCZOS)
        y, x = np.mgrid[0:H, 0:W]
        d = np.sqrt(((x - W / 2) / (W / 2)) ** 2 + ((y - H / 2) / (H / 2)) ** 2)
        self.vinheta = np.clip(1.08 - 0.42 * d ** 2, 0.45, 1.0)[..., None].astype(np.float32)
        self.pos = json.loads((telas / "posicoes.json").read_text())
        # celular: página inteira reduzida para a largura da tela do aparelho
        pag = Image.open(telas / "web_pagina.png").convert("RGB")
        self.k = 520 / pag.width
        self.pagina = pag.resize((520, round(pag.height * self.k)), Image.LANCZOS)
        self.cab = round(self.pos["topo"] * 2 * self.k)
        self.escuro = Image.open(telas / "web_escuro.png").convert("RGB").resize((520, 1126), Image.LANCZOS)
        self.historico = Image.open(telas / "web_historico.png").convert("RGB").resize((520, 1126), Image.LANCZOS)
        self.desk = {n: Image.open(telas / f"st_{n}.png").convert("RGB").resize((1152, 648), Image.LANCZOS)
                     for n in ("topo", "resumo", "mapa", "validacao")}
        self.icone = Image.open(RAIZ / "web" / "icone.png").convert("RGBA")
        barra = telas / "web_barra.png"
        self.barra = None
        if barra.exists():
            b = Image.open(barra).convert("RGB")
            self.barra = b.resize((520, round(b.height * 520 / b.width)), Image.LANCZOS)
        self.paginas = {n: arredondar(Image.open(telas / f"laudo_{n}.png").convert("RGB"), 10)
                        for n in ("capa", "mapa", "tabela")}
        self.versao = json.loads((RAIZ / "dados" / "autor.json").read_text(encoding="utf-8"))["versao"]
        self._cache = {}

    # fundo de solo com profundidade de campo (e Ken Burns/paralaxe onde a câmera anda).
    # Fundo parado nas cenas de interface: o GIF só regrava a área que muda e fica leve.
    def fundo(self, zoom=1.0, px=0.0, py=0.0, desfoque=18.0, brilho=0.55):
        chave = tuple(round(v, 2) for v in (zoom, px, py, desfoque, brilho))
        if chave not in self._cache:
            if len(self._cache) > 8:
                self._cache.clear()
            self._cache[chave] = self._fundo(*chave)
        return self._cache[chave].copy()

    def _fundo(self, zoom, px, py, desfoque, brilho):
        sw, sh = self.solo.size
        cw, ch = 1280 / zoom * 1.25, 720 / zoom * 1.25
        cx, cy = sw / 2 + px, sh / 2 + py
        img = self.solo.crop((int(cx - cw / 2), int(cy - ch / 2), int(cx + cw / 2), int(cy + ch / 2))).resize((W // 2, H // 2), Image.BILINEAR)
        if desfoque > 0.3:
            img = img.filter(ImageFilter.GaussianBlur(desfoque / 2))
        a = np.asarray(img.resize((W, H), Image.BICUBIC), np.float32) * brilho
        a *= np.array([1.04, 0.97, 0.9], np.float32)  # gradação quente
        return Image.fromarray(np.clip(a * self.vinheta, 0, 255).astype(np.uint8)).convert("RGBA")

    def tela_celular(self, rolagem_css):
        """Recorte da página com o cabeçalho fixo (como no aparelho)."""
        y = round(rolagem_css * 2 * self.k)
        y = max(0, min(y, self.pagina.height - 1126))
        tela = Image.new("RGB", (520, 1126))
        tela.paste(self.pagina.crop((0, self.cab + y, 520, 1126 + y)), (0, self.cab))
        tela.paste(self.pagina.crop((0, 0, 520, self.cab)), (0, 0))
        # barra fixa ("Laudo (PDF)", "Compartilhar", "Seções") no pé da tela enquanto o resultado aparece
        if self.barra is not None:
            topo_resultado = (self.pos["resultado"] * 2 * self.k) - y
            if topo_resultado + self.barra.height < 1126:
                tela.paste(self.barra, (0, 1126 - self.barra.height))
        return tela

    @staticmethod
    def celular(tela):
        bz = 20
        corpo = Image.new("RGBA", (520 + 2 * bz, 1126 + 2 * bz), (0, 0, 0, 0))
        d = ImageDraw.Draw(corpo)
        d.rounded_rectangle((0, 0, corpo.width - 1, corpo.height - 1), 76, fill=(16, 16, 18, 255), outline=(70, 70, 76, 255), width=3)
        corpo.alpha_composite(arredondar(tela, 58), (bz, bz))
        d.rounded_rectangle((corpo.width / 2 - 52, bz + 14, corpo.width / 2 + 52, bz + 44), 15, fill=(5, 5, 6, 255))
        return corpo

    def navegador(self, conteudo):
        barra = 46
        jan = Image.new("RGBA", (1152, 648 + barra), (0, 0, 0, 0))
        d = ImageDraw.Draw(jan)
        d.rounded_rectangle((0, 0, jan.width - 1, jan.height - 1), 18, fill=(36, 33, 31, 255))
        for i, c in enumerate(((237, 106, 94), (245, 191, 79), (98, 197, 84))):
            d.ellipse((20 + 24 * i, 16, 34 + 24 * i, 30), fill=c)
        d.rounded_rectangle((380, 10, 772, 36), 13, fill=(58, 54, 51, 255))
        f = fonte("Medium", 16)
        txt = "🔒 geomaker-solo.streamlit.app".replace("🔒 ", "")
        d.text((576, 23), txt, font=f, fill=(225, 220, 214), anchor="mm")
        jan.paste(conteudo, (0, barra))
        return arredondar(jan, 18)


def legenda(tela, texto, t, sub=None, cima=False):
    """Legenda (terço inferior, ou superior) que desliza e aparece com o tempo t (0..1 da cena)."""
    a = suave(entre(t, 0.08, 0.28)) * (1 - suave(entre(t, 0.86, 1.0)))
    if a <= 0.01:
        return
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    f1, f2 = fonte("SemiBold", 30), fonte("Regular", 21)
    x = 58 - 30 * (1 - a)
    y = BARRA + 34 if cima else H - BARRA - (112 if sub else 84)
    w1 = d.textlength(texto, font=f1)
    w2 = d.textlength(sub, font=f2) if sub else 0
    d.rounded_rectangle((x - 18, y - 14, x + max(w1, w2) + 22, y + (78 if sub else 48)), 16, fill=(14, 12, 10, 175))
    d.rectangle((x - 18, y - 14, x - 12, y + (78 if sub else 48)), fill=ACENTO + (255,))
    d.text((x, y), texto, font=f1, fill=(255, 250, 244, 255))
    if sub:
        d.text((x, y + 42), sub, font=f2, fill=(226, 214, 200, 255))
    lay.putalpha(lay.getchannel("A").point(lambda v: int(v * a)))
    tela.alpha_composite(lay)


def faixas(tela, abertura=1.0):
    h = int(BARRA + (H / 2 - BARRA) * (1 - abertura))
    d = ImageDraw.Draw(tela)
    d.rectangle((0, 0, W, h), fill=(0, 0, 0, 255))
    d.rectangle((0, H - h, W, H), fill=(0, 0, 0, 255))


def texto_centro(tela, texto, y, f, cor, alfa, dy=0.0, espac=0):
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    if espac:
        larg = sum(d.textlength(ch, font=f) for ch in texto) + espac * (len(texto) - 1)
        x = (W - larg) / 2
        for ch in texto:
            d.text((x, y + dy), ch, font=f, fill=cor, anchor="lm")
            x += d.textlength(ch, font=f) + espac
    else:
        d.text((W / 2, y + dy), texto, font=f, fill=cor, anchor="mm")
    lay.putalpha(lay.getchannel("A").point(lambda v: int(v * alfa)))
    tela.alpha_composite(lay)


# --------------------------------------------------------------------- cenas --
def cena_titulo(c, t):
    tela = c.fundo(zoom=1.06, px=-20, desfoque=lerp(28, 9, suave(entre(t, 0.0, 0.5))), brilho=0.48)
    a = suave(entre(t, 0.12, 0.45))
    texto_centro(tela, "GeoMaker Solo", H / 2 - 38, fonte("Bold", 92), (255, 250, 243, 255), a,
                 dy=18 * (1 - a), espac=int(lerp(14, 2, a)))
    b = suave(entre(t, 0.35, 0.65))
    texto_centro(tela, "Classificação de solos por imagem · critérios SiBCS / Embrapa", H / 2 + 44,
                 fonte("Medium", 28), (236, 218, 198, 255), b, dy=10 * (1 - b))
    g = suave(entre(t, 0.5, 0.8))
    texto_centro(tela, "APK offline  ·  Streamlit  ·  laudo nas normas ABNT, IBGE e Embrapa", H / 2 + 92,
                 fonte("Regular", 22), (205, 186, 166, 255), g)
    faixas(tela, suave(entre(t, 0.0, 0.35)))
    preto = 1 - suave(entre(t, 0.0, 0.25))
    if preto > 0:
        tela = Image.blend(tela, Image.new("RGBA", (W, H), (0, 0, 0, 255)), preto)
    return tela


def cena_celular(c, t):
    """Aparelho entra em perspectiva; a tela rola da foto ao horizonte e ao resultado."""
    p = c.pos
    marcos = [(0.0, 0.0), (0.22, 0.0), (0.5, p["horizonte"] - 330), (0.66, p["horizonte"] - 330),
              (0.92, p["resultado"] - p["topo"] - 6), (1.0, p["resultado"] - p["topo"] - 6)]
    for (t0, y0), (t1, y1) in zip(marcos, marcos[1:]):
        if t <= t1:
            rol = lerp(y0, y1, suave(entre(t, t0, t1)))
            break
    tela = c.fundo(zoom=1.06, px=-20, desfoque=lerp(9, 22, suave(entre(t, 0, 0.3))), brilho=lerp(0.48, 0.5, suave(entre(t, 0, 0.3))))
    e = suave(entre(t, 0.0, 0.32))
    ry = lerp(-38, -14, e) + 6 * suave(entre(t, 0.4, 1.0))
    cx = lerp(W + 260, W * 0.69, e) - 25 * t
    lay = camada(c.celular(c.tela_celular(rol)), cx, H / 2 + 2, 0.49, rx=4, ry=ry, rz=lerp(4, 0, e))
    com_sombra(tela, lay)
    if t < 0.5:
        legenda(tela, "Foto, GPS, umidade, textura e horizonte", entre(t, 0.0, 0.5), "Recorte, balanço de branco e máscaras de sombra/vegetação")
    else:
        legenda(tela, "Classe SiBCS com incerteza", entre(t, 0.5, 1.0), "Monte Carlo: 1000 simulações do erro de cor da câmera")
    faixas(tela)
    texto_titulo_pequeno(tela, 1 - suave(entre(t, 0, 0.25)))
    return tela


def texto_titulo_pequeno(tela, a):
    if a > 0.01:
        texto_centro(tela, "GeoMaker Solo", H / 2 - 38, fonte("Bold", 92), (255, 250, 243, 255), a, espac=2)


def cena_dolly(c, t):
    """Dolly-in: a câmera avança até o cartão do resultado; o fundo perde ainda mais o foco."""
    p = c.pos
    rol = p["resultado"] - p["topo"] - 6
    e = suave(entre(t, 0.0, 0.8))
    tela = c.fundo(zoom=1.06 + 0.3 * e, px=-20 - 60 * e, desfoque=lerp(22, 40, e), brilho=lerp(0.5, 0.42, e))
    esc = lerp(0.49, 1.18, e)
    alvo = (280, 20 + 72 + 330)  # ponto do cartão (textura do aparelho) que vai ao centro
    cx = lerp(W * 0.69 - 25, W / 2 - (alvo[0] - 280) * esc, e)
    cy = lerp(H / 2 + 2, H / 2 + 40 - (alvo[1] - 583) * esc, e)
    lay = camada(c.celular(c.tela_celular(rol)), cx, cy, esc, rx=lerp(4, 0, e), ry=lerp(-8, 3, e), rz=lerp(0, -1.5, e))
    com_sombra(tela, lay, raio=36, dx=24, dy=40)
    legenda(tela, "Munsell seca e úmida, estabilidade e intervalo de 90%", entre(t, 0.1, 1.0), cima=True)
    faixas(tela)
    return tela


def cena_desktop(c, t):
    """Navegador em perspectiva com troca de telas do Streamlit (amostra, mapa e lote)."""
    seq = [("topo", 0.0), ("resumo", 0.24), ("mapa", 0.5), ("validacao", 0.75)]
    conteudo = c.desk["topo"]
    for (n0, t0), (n1, t1) in zip(seq, seq[1:]):
        if t >= t1 - 0.05:
            conteudo = c.desk[n1] if t >= t1 + 0.05 else Image.blend(c.desk[n0], c.desk[n1], entre(t, t1 - 0.05, t1 + 0.05))
    e = suave(t)
    tela = c.fundo(zoom=1.08, px=30, py=-40, desfoque=20, brilho=0.46)
    lay = camada(c.navegador(conteudo), W / 2 + lerp(50, 20, e), H / 2 - 10, lerp(0.84, 0.9, e), rx=lerp(7, 3, e), ry=lerp(16, 7, e))
    com_sombra(tela, lay, raio=34, dy=36)
    if t < 0.72:  # a legenda do lote só entra com a tela de validação
        legenda(tela, "App Streamlit: laudo, mapa dos biomas (IBGE)", entre(t, 0.0, 0.72), "geomaker-solo.streamlit.app")
    else:
        legenda(tela, "Lote e validação científica", entre(t, 0.72, 1.0), "Exemplo com 6 amostras de teste · IC 95%, kappa, matriz de confusão, ΔE2000")
    faixas(tela)
    return tela


def cena_laudo(c, t):
    """Três páginas do laudo em PDF abrem em leque; a câmera avança devagar."""
    e = suave(entre(t, 0.0, 0.45))
    z = suave(t)
    tela = c.fundo(zoom=1.1 + 0.04 * z, px=-40, py=20, desfoque=22, brilho=0.44)
    abre = e
    for nome, lado in (("mapa", -1), ("tabela", 1)):
        lay = camada(c.paginas[nome], W / 2 + lado * lerp(40, 310, abre) + lado * 8 * z, H / 2 - 34 + lerp(8, 16, abre),
                     lerp(0.3, 0.28, abre), rx=3, ry=-lado * lerp(4, 24, abre), rz=lado * lerp(1, 3, abre))
        com_sombra(tela, lay, raio=26, dx=16 * lado, dy=26, forca=0.5)
    capa = camada(c.paginas["capa"], W / 2, H / 2 - 40 - 6 * z, lerp(0.3, 0.315, z), rx=lerp(6, 2, e), ry=lerp(-8, 0, e))
    com_sombra(tela, capa, raio=30, dx=0, dy=34, forca=0.6)
    legenda(tela, "Laudo em PDF nas normas ABNT, IBGE e Embrapa", t,
            "Capa com autor e ORCID · tabelas do IBGE · classes do SiBCS · mapas do ponto")
    faixas(tela)
    return tela


def cena_aparelhos(c, t):
    """Dois aparelhos em profundidades diferentes; rack focus do fundo para a frente."""
    e = suave(t)
    tela = c.fundo(zoom=1.15, px=0, py=30, desfoque=24, brilho=0.44)
    foco = suave(entre(t, 0.25, 0.7))
    tras = camada(c.celular(c.historico), lerp(W * 0.37, W * 0.35, e), H / 2 - 4, 0.42, rx=3, ry=lerp(20, 16, e), rz=-2)
    com_sombra(tela, tras, raio=26, forca=0.45, desfoque=lerp(0, 5, foco))
    frente = camada(c.celular(c.escuro), lerp(W * 0.63, W * 0.65, e), H / 2 + 4, 0.49, rx=4, ry=lerp(-16, -12, e), rz=1.5)
    com_sombra(tela, frente, raio=32, dx=26, dy=38, desfoque=lerp(5, 0, foco))
    legenda(tela, "APK Android 100% offline", t, "Histórico no aparelho · CSV e GeoJSON para o QGIS", cima=True)
    faixas(tela)
    return tela


def cena_final(c, t):
    tela = c.fundo(zoom=1.04, px=0, desfoque=26, brilho=0.36)
    a = suave(entre(t, 0.0, 0.25))
    ic = c.icone.resize((96, 96), Image.LANCZOS)
    ic.putalpha(ic.getchannel("A").point(lambda v: int(v * a)))
    tela.alpha_composite(ic, (W // 2 - 48, int(H / 2 - 196 + 12 * (1 - a))))
    texto_centro(tela, "GeoMaker Solo", H / 2 - 62, fonte("Bold", 64), (255, 250, 243, 255), a, dy=12 * (1 - a))
    b = suave(entre(t, 0.15, 0.4))
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    f = fonte("SemiBold", 30)
    url = "geomaker-solo.streamlit.app"
    lw = d.textlength(url, font=f)
    d.rounded_rectangle((W / 2 - lw / 2 - 26, H / 2 - 20, W / 2 + lw / 2 + 26, H / 2 + 32), 26, fill=ACENTO + (255,))
    d.text((W / 2, H / 2 + 6), url, font=f, fill=(255, 255, 255, 255), anchor="mm")
    lay.putalpha(lay.getchannel("A").point(lambda v: int(v * b)))
    tela.alpha_composite(lay)
    g = suave(entre(t, 0.3, 0.55))
    texto_centro(tela, f"APK offline v{c.versao} em SOIL/dist  ·  código aberto", H / 2 + 74, fonte("Medium", 24), (236, 218, 198, 255), g)
    h = suave(entre(t, 0.42, 0.67))
    texto_centro(tela, "Prof. Marcelo Claro  ·  ORCID 0000-0001-8996-2887  ·  WhatsApp (88) 98158-7145",
                 H / 2 + 116, fonte("Regular", 22), (214, 198, 180, 255), h)
    faixas(tela)
    preto = suave(entre(t, 0.88, 1.0))
    if preto > 0:
        tela = Image.blend(tela, Image.new("RGBA", (W, H), (0, 0, 0, 255)), preto)
    return tela


ROTEIRO = [  # (função, segundos)
    (cena_titulo, 2.4), (cena_celular, 4.6), (cena_dolly, 2.4), (cena_laudo, 3.0), (cena_desktop, 4.6),
    (cena_aparelhos, 2.6), (cena_final, 3.2),
]


def quadros(c):
    """Gera os quadros com as transições entre cenas."""
    for i, (fn, seg) in enumerate(ROTEIRO):
        n = round(seg * FPS)
        for k in range(n):
            t = k / (n - 1)
            img = fn(c, t).convert("RGB")
            # whip-pan na saída do dolly e na entrada do laudo
            if fn is cena_dolly and k >= n - 4:
                img = desfoque_movimento(img, (k - (n - 5)) * 70, -1)
            if fn is cena_laudo and k < 4:
                img = desfoque_movimento(img, (4 - k) * 70, -1)
            # transição por foco: o laudo sai desfocando enquanto o navegador entra
            if fn is cena_desktop and k < 6:
                ant = cena_laudo(c, 1.0).convert("RGB").filter(ImageFilter.GaussianBlur(3 + 3 * k))
                img = Image.blend(ant, img, suave(k / 5))
            # transição por foco: o desktop sai desfocando enquanto os aparelhos entram
            if fn is cena_aparelhos and k < 6:
                ant = cena_desktop(c, 1.0).convert("RGB").filter(ImageFilter.GaussianBlur(3 + 3 * k))
                img = Image.blend(ant, img, suave(k / 5))
            if fn is cena_final and k < 6:
                ant = cena_aparelhos(c, 1.0).convert("RGB").filter(ImageFilter.GaussianBlur(3 + 3 * k))
                img = Image.blend(ant, img, suave(k / 5))
            yield img


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--telas", type=pathlib.Path, required=True)
    ap.add_argument("--saida", type=pathlib.Path, default=RAIZ.parent / "docs" / "demo.gif")
    ap.add_argument("--mp4", type=pathlib.Path, help="também grava um MP4 (H.264) em alta qualidade")
    a = ap.parse_args()
    c = Cena(a.telas)
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="demo_"))
    try:
        for i, q in enumerate(quadros(c)):
            q.save(tmp / f"q{i:04d}.png")
            q.resize(SAIDA_WH, Image.LANCZOS).save(tmp / f"g{i:04d}.png")
        a.saida.parent.mkdir(parents=True, exist_ok=True)
        filtro = ("split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];"
                  "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(tmp / "g%04d.png"),
                        "-vf", filtro, "-loop", "0", str(a.saida)], check=True)
        print(f"{a.saida}: {i + 1} quadros, {a.saida.stat().st_size / 1e6:.1f} MB")
        if a.mp4:
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(tmp / "q%04d.png"),
                            "-vf", "fps=24,format=yuv420p", "-c:v", "libx264", "-crf", "22", "-preset", "slow",
                            "-movflags", "+faststart", str(a.mp4)], check=True)
            print(f"{a.mp4}: {a.mp4.stat().st_size / 1e6:.1f} MB")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
