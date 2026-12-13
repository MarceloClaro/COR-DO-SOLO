"""Cenas animadas do vídeo GeoMaker Solo (1280x720, 25 fps), sincronizadas com timeline.json.

quadro(t) devolve a imagem RGB do instante t (s). Os dados mostrados vêm do motor real
(dados_mc.json, máscaras de pixels, fichas Munsell, biomas do IBGE) e das capturas do app.
"""
import functools
import hashlib
import json
import math
import os
import pathlib
import random
import sys
import time

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

AQUI = pathlib.Path(__file__).resolve().parent
SOIL = AQUI.parents[1]
sys.path.insert(0, str(SOIL / "ferramentas"))
sys.path.insert(0, str(SOIL))
# os módulos do projeto entram depois de ajustar o sys.path (o script roda direto da pasta)
import gerar_demo as gd  # noqa: E402  # pylint: disable=wrong-import-position
from gerar_demo import W, H, suave, entre, lerp, camada, com_sombra  # noqa: E402  # pylint: disable=wrong-import-position
from geomaker_solo import cor, dados, motor  # noqa: E402  # pylint: disable=wrong-import-position

TELAS = pathlib.Path(os.environ.get("GEOMAKER_TELAS", AQUI / "telas"))
TL = json.loads((AQUI / "timeline.json").read_text())
MC = json.loads((AQUI / "dados_mc.json").read_text())
FPS = TL["fps"]
TOTAL = TL["total"]
TRANS = 0.5

FUNDO = (16, 12, 10)
TINTA = (255, 248, 240)
CLARO = (228, 216, 202)
MEIO = (172, 158, 144)
APAGADO = (108, 96, 86)
TERRA = (196, 96, 44)
TERRA_CL = (238, 152, 98)
VERDE = (132, 182, 104)
OCRE = (232, 178, 76)
AZUL = (110, 160, 212)
VERMELHO = (226, 96, 78)
PAINEL = (30, 24, 21)
LINHA = (70, 60, 54)
NIVEL = {2: VERDE, 1: OCRE, 0: VERMELHO}


# ------------------------------------------------------------------ utilidades --
@functools.lru_cache(None)
def F(peso, tam):
    """Fonte Inter do vídeo no peso e tamanho pedidos (em cache)."""
    return gd.fonte(peso, tam)


@functools.lru_cache(None)
def fonte_mono(tam):
    """Fonte monoespaçada (DejaVu Sans Mono) no tamanho pedido, para hashes e códigos."""
    return ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", tam)


def rgba(c, a=255):
    """Cor RGB(A) com a opacidade `a` (0 a 255), como tupla de inteiros."""
    return tuple(int(v) for v in c[:3]) + (int(a),)


def ease(tl, t0, d=0.6):
    """Progresso suavizado (0 a 1) de uma animação que começa em t0 e dura d segundos."""
    return suave(entre(tl, t0, t0 + d))


def alfa(img, a):
    """Cópia da imagem com a opacidade multiplicada por `a` (0 a 1)."""
    if a >= 0.999:
        return img
    out = img.copy()
    out.putalpha(out.getchannel("A").point(lambda v: int(v * max(0.0, a))))
    return out


def colar(tela, img, x, y, a=1.0):
    """Compõe `img` sobre a tela em (x, y) com opacidade `a`, recortando o que sai do quadro."""
    if a <= 0.004 or img is None:
        return
    x, y = int(round(x)), int(round(y))
    l, t = max(0, -x), max(0, -y)
    r, b = min(img.width, W - x), min(img.height, H - y)
    if r <= l or b <= t:
        return
    if (l, t, r, b) != (0, 0, img.width, img.height):
        img = img.crop((l, t, r, b))
    tela.alpha_composite(alfa(img, a), (x + l, y + t))


def colar_c(tela, img, cx, cy, a=1.0, esc=1.0):
    """Compõe `img` centrada em (cx, cy), com escala `esc` e opacidade `a`."""
    if abs(esc - 1.0) > 0.003:
        img = img.resize((max(1, round(img.width * esc)), max(1, round(img.height * esc))), Image.BICUBIC)
    colar(tela, img, cx - img.width / 2, cy - img.height / 2, a)


def quebrar(texto, f, largura):
    """Quebra o texto em linhas que cabem em `largura` pixels na fonte `f`."""
    linhas, atual = [], ""
    for p in texto.split():
        teste = (atual + " " + p).strip()
        if f.getlength(teste) <= largura or not atual:
            atual = teste
        else:
            linhas.append(atual)
            atual = p
    if atual:
        linhas.append(atual)
    return linhas


@functools.lru_cache(maxsize=4096)
def rotulo(texto, peso="SemiBold", tam=22, c=TINTA, espac=0, mono=False):
    """Imagem RGBA de uma linha de texto, com espaçamento entre letras opcional (em cache)."""
    f = fonte_mono(tam) if mono else F(peso, tam)
    asc, desc = f.getmetrics()
    w = (sum(f.getlength(ch) for ch in texto) + espac * (len(texto) - 1)) if espac else f.getlength(texto)
    img = Image.new("RGBA", (int(math.ceil(w)) + 6, asc + desc + 4), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if espac:
        x = 2
        for ch in texto:
            d.text((x, 2), ch, font=f, fill=rgba(c))
            x += f.getlength(ch) + espac
    else:
        d.text((2, 2), texto, font=f, fill=rgba(c))
    return img


@functools.lru_cache(maxsize=2048)
def paragrafo(texto, peso="Regular", tam=21, largura=400, c=CLARO, passo=1.34, centro=False):
    """Imagem RGBA de um parágrafo quebrado na largura pedida, alinhado à esquerda ou centrado."""
    f = F(peso, tam)
    linhas = quebrar(texto, f, largura)
    lh = round(tam * passo)
    asc, desc = f.getmetrics()
    img = Image.new("RGBA", (largura + 6, lh * (len(linhas) - 1) + asc + desc + 4), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for i, l in enumerate(linhas):
        x = (largura - f.getlength(l)) / 2 + 2 if centro else 2
        d.text((x, 2 + i * lh), l, font=f, fill=rgba(c))
    return img


@functools.lru_cache(maxsize=512)
def caixa(w, h, raio=18, fill=PAINEL, a_fill=228, borda=None, a_borda=255, esp=2):
    """Retângulo arredondado RGBA com preenchimento e borda opcionais."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(img).rounded_rectangle((0, 0, w - 1, h - 1), raio, fill=rgba(fill, a_fill),
                                          outline=rgba(borda, a_borda) if borda else None, width=esp)
    return img


@functools.lru_cache(maxsize=256)
def sombra(w, h, raio=18, forca=0.55, desf=16):
    """Sombra desfocada de um retângulo arredondado, com 40 px de margem em volta."""
    m = 40
    img = Image.new("RGBA", (w + 2 * m, h + 2 * m), (0, 0, 0, 0))
    a = Image.new("L", img.size, 0)
    ImageDraw.Draw(a).rounded_rectangle((m, m + 10, m + w, m + h + 10), raio, fill=int(255 * forca))
    img.putalpha(a.filter(ImageFilter.GaussianBlur(desf)))
    return img


def cartao(tela, x, y, w, h, a=1.0, sombrear=True, **kw):
    """Desenha um cartão (caixa com sombra opcional) na tela."""
    if sombrear:
        colar(tela, sombra(w, h, kw.get("raio", 18)), x - 40, y - 40, a)
    colar(tela, caixa(w, h, **kw), x, y, a)


@functools.lru_cache(maxsize=256)
def disco(diam, c, a=255, borda=None, esp=3):
    """Círculo RGBA suavizado (desenhado em 3x e reduzido), com borda opcional."""
    s = 3
    img = Image.new("RGBA", (diam * s, diam * s), (0, 0, 0, 0))
    ImageDraw.Draw(img).ellipse((0, 0, diam * s - 1, diam * s - 1), fill=rgba(c, a) if c else None,
                                outline=rgba(borda) if borda else None, width=esp * s)
    return img.resize((diam, diam), Image.LANCZOS)


@functools.lru_cache(maxsize=256)
def pilula(texto, tam=22, c=TINTA, fundo=TERRA, a_fundo=235, ic=None, borda=None):
    """Etiqueta em forma de pílula com texto e ícone opcional."""
    f = F("SemiBold", tam)
    larg = int(f.getlength(texto)) + 2 * tam + (tam + 10 if ic else 0)
    alt = int(tam * 2.0)
    img = caixa(larg, alt, raio=alt // 2, fill=fundo, a_fill=a_fundo, borda=borda).copy()
    x = tam
    if ic:
        img.alpha_composite(icone(ic, tam + 4, c, 3), (x - 2, (alt - tam - 4) // 2))
        x += tam + 10
    ImageDraw.Draw(img).text((x, alt / 2), texto, font=f, fill=rgba(c), anchor="lm")
    return img


@functools.lru_cache(maxsize=256)
def icone(nome, s=64, c=TERRA_CL, esp=4):
    """Ícone de traço desenhado à mão (broto, livro, lupa etc.) em `s` pixels."""
    S = 4
    img = Image.new("RGBA", (s * S, s * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    k = s * S / 64
    C = rgba(c)
    lw = max(2, int(esp * S))

    def L(*pts):
        d.line([(x * k, y * k) for x, y in pts], fill=C, width=lw, joint="curve")
        for x, y in (pts[0], pts[-1]):
            d.ellipse((x * k - lw / 2, y * k - lw / 2, x * k + lw / 2, y * k + lw / 2), fill=C)

    def E(x0, y0, x1, y1, cheio=False):
        d.ellipse((x0 * k, y0 * k, x1 * k, y1 * k), outline=C, width=lw, fill=C if cheio else None)

    def R(x0, y0, x1, y1, r=5, cheio=False):
        d.rounded_rectangle((x0 * k, y0 * k, x1 * k, y1 * k), r * k, outline=C, width=lw, fill=C if cheio else None)

    if nome == "broto":
        L((32, 58), (32, 26))
        d.chord((8 * k, 14 * k, 36 * k, 40 * k), 180, 360, outline=C, width=lw)
        d.ellipse((10 * k, 18 * k, 32 * k, 36 * k), outline=C, width=lw)
        d.ellipse((32 * k, 8 * k, 58 * k, 28 * k), outline=C, width=lw)
        L((12, 58), (52, 58))
    elif nome == "quadro":
        R(6, 8, 58, 42)
        L((16, 20), (42, 20))
        L((16, 30), (34, 30))
        L((22, 42), (14, 58))
        L((42, 42), (50, 58))
    elif nome == "lupa":
        E(6, 6, 42, 42)
        L((37, 37), (58, 58))
    elif nome == "carta":
        R(6, 6, 58, 58)
        for v in (23, 41):
            L((6, v), (58, v))
            L((v, 6), (v, 58))
    elif nome == "pessoa":
        E(21, 4, 43, 26)
        d.arc((10 * k, 32 * k, 54 * k, 76 * k), 180, 360, fill=C, width=lw)
        L((10, 54), (54, 54))
    elif nome == "ampulheta":
        L((14, 6), (50, 6))
        L((14, 58), (50, 58))
        L((18, 6), (18, 14), (46, 50), (46, 58))
        L((46, 6), (46, 14), (18, 50), (18, 58))
    elif nome == "camera":
        R(4, 18, 60, 54)
        E(20, 24, 44, 48)
        L((20, 18), (25, 9), (39, 9), (44, 18))
    elif nome == "pin":
        E(16, 4, 48, 36)
        L((18, 28), (32, 58), (46, 28))
        E(28, 16, 36, 24, True)
    elif nome == "gota":
        L((32, 4), (14, 34))
        L((32, 4), (50, 34))
        d.arc((13 * k, 22 * k, 51 * k, 60 * k), -20, 200, fill=C, width=lw)
    elif nome == "camadas":
        R(12, 4, 52, 60, 3)
        L((12, 22), (52, 22))
        L((12, 42), (52, 42))
    elif nome == "check":
        L((10, 34), (26, 50), (54, 16))
    elif nome == "offline":
        d.arc((6 * k, 14 * k, 58 * k, 66 * k), 220, 320, fill=C, width=lw)
        d.arc((17 * k, 26 * k, 47 * k, 56 * k), 220, 320, fill=C, width=lw)
        E(28, 44, 36, 52, True)
        L((10, 8), (54, 56))
    elif nome == "mapa":
        L((6, 14), (22, 6), (42, 14), (58, 6), (58, 50), (42, 58), (22, 50), (6, 58), (6, 14))
        L((22, 6), (22, 50))
        L((42, 14), (42, 58))
    elif nome == "grafico":
        L((6, 58), (58, 58))
        R(12, 36, 22, 58, 2)
        R(28, 22, 38, 58, 2)
        R(44, 8, 54, 58, 2)
    elif nome == "escola":
        L((6, 26), (32, 8), (58, 26))
        R(12, 26, 52, 58, 2)
        R(27, 40, 37, 58, 2)
    elif nome == "relevo":
        L((4, 54), (22, 22), (32, 36), (44, 16), (60, 54), (4, 54))
    elif nome == "cartao":
        R(4, 12, 60, 52)
        for i in range(3):
            for j in range(2):
                d.rectangle(((12 + i * 15) * k, (20 + j * 14) * k, (22 + i * 15) * k, (30 + j * 14) * k), fill=C)
    elif nome == "lab":
        L((24, 6), (24, 26), (8, 56), (56, 56), (40, 26), (40, 6))
        L((20, 6), (44, 6))
        L((16, 42), (48, 42))
    elif nome == "rede":
        for (x, y) in ((12, 14), (52, 14), (12, 50), (52, 50)):
            L((32, 32), (x, y))
            E(x - 6, y - 6, x + 6, y + 6, True)
        E(24, 24, 40, 40, True)
    elif nome == "seta":
        L((6, 32), (56, 32))
        L((40, 16), (56, 32), (40, 48))
    return img.resize((s, s), Image.LANCZOS)


def lab_para_rgb(lab):
    """Converte CIELAB (D65) em sRGB 0–255."""
    L, a, b = lab
    fy = (L + 16) / 116
    fx, fz = fy + a / 500, fy - b / 200

    def finv(t):
        return t ** 3 if t ** 3 > 0.008856 else (t - 16 / 116) / 7.787
    X, Y, Z = 0.95047 * finv(fx), 1.0 * finv(fy), 1.08883 * finv(fz)
    M = np.array([[3.2404542, -1.5371385, -0.4985314], [-0.9692660, 1.8760108, 0.0415560],
                  [0.0556434, -0.2040259, 1.0572252]])
    lin = np.clip(M @ np.array([X, Y, Z]), 0, 1)
    srgb = np.where(lin <= 0.0031308, 12.92 * lin, 1.055 * lin ** (1 / 2.4) - 0.055)
    return tuple(int(round(v * 255)) for v in srgb)


def mc(notacao):
    """Cor sRGB de uma ficha Munsell pela notação (a mais parecida, se a ficha não existir)."""
    return tuple(cor.rgb_da_notacao(notacao))


@functools.lru_cache(maxsize=64)
def amostra(diam, c1, c2=None, borda=(250, 244, 236)):
    """Disco de amostra de cor, inteiro ou dividido ao meio entre duas cores."""
    s = 3
    D = diam * s
    img = Image.new("RGBA", (D, D), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if c2:
        d.pieslice((0, 0, D - 1, D - 1), 90, 270, fill=rgba(c1))
        d.pieslice((0, 0, D - 1, D - 1), -90, 90, fill=rgba(c2))
    else:
        d.ellipse((0, 0, D - 1, D - 1), fill=rgba(c1))
    d.ellipse((0, 0, D - 1, D - 1), outline=rgba(borda, 200), width=3 * s)
    return img.resize((diam, diam), Image.LANCZOS)


@functools.lru_cache(maxsize=64)
def ficha(w, h, c, raio=10):
    """Ficha de cor da carta Munsell: retângulo da cor com borda clara."""
    return caixa(w, h, raio=raio, fill=c, a_fill=255, borda=(255, 250, 244), a_borda=70, esp=2)


# ------------------------------------------------------------------ recursos --
class Recursos:
    """Imagens carregadas uma vez por renderização: capturas do app, foto da amostra, máscara de pixels e QR."""

    def __init__(self):
        self.c = gd.Cena(TELAS)
        self.preto = Image.new("RGBA", (W, H), FUNDO + (255,))

        def cel(n):
            return Image.open(TELAS / f"web_{n}.png").convert("RGB").resize((520, 1126), Image.LANCZOS)

        self.cel = {n: cel(n) for n in ("inicio", "escuro", "historico")}
        self.desk = dict(self.c.desk)
        for n in ("validacao2", "lote", "classificacao"):
            self.desk[n] = Image.open(TELAS / f"st_{n}.png").convert("RGB").resize((1152, 648), Image.LANCZOS)
        self.icone = Image.open(SOIL / "web" / "icone.png").convert("RGBA")
        self.fundos = {}
        foto = SOIL.parent / "imagens" / "solo3.jpg"
        self.sha = hashlib.sha256(foto.read_bytes()).hexdigest()
        self._mascara(foto)
        self.qr = self._qr("https://github.com/MarceloClaro/COR-DO-SOLO")

    def _mascara(self, foto):
        img = Image.open(foto).convert("RGB")
        p = img.resize((160, round(160 * img.height / img.width)), Image.BILINEAR)
        rgb = np.asarray(p, float)
        px, cw, ch = motor.preparar_pixels(rgb, 0.7)
        motivo = motor.mascara_solo(cor.rgb_para_lab(px)).reshape(ch, cw)
        self.n_total, self.n_validos = int(motivo.size), int((motivo == 0).sum())
        alt, larg = rgb.shape[:2]
        x0, y0 = (larg - cw) // 2, (alt - ch) // 2
        recorte = p.crop((x0, y0, x0 + cw, y0 + ch))
        lado = 400
        esc = lado / max(cw, ch)
        tam = (round(cw * esc), round(ch * esc))
        self.recorte = recorte.resize(tam, Image.LANCZOS).convert("RGBA")
        m = np.zeros((ch, cw, 4), np.uint8)
        m[motivo > 0] = (90, 190, 255, 215)
        self.mascara = Image.fromarray(m, "RGBA").resize(tam, Image.NEAREST)

    @staticmethod
    def _qr(url):
        import qrcode  # pylint: disable=import-outside-toplevel  # só as ferramentas do vídeo precisam dele
        q = qrcode.QRCode(border=1, box_size=10, error_correction=qrcode.constants.ERROR_CORRECT_M)
        q.add_data(url)
        q.make(fit=True)
        return (
            q.make_image(fill_color=(20, 16, 14), back_color=(255, 250, 244))
            .convert("RGBA")
            .resize((236, 236), Image.NEAREST)
        )

    def fundo(self, nome):
        """Fundo desfocado e escurecido da foto do solo ('escuro', 'medio' ou 'quente'), em cache."""
        if nome not in self.fundos:
            p = {"escuro": {"zoom": 1.1, "px": 40, "desfoque": 30, "brilho": 0.24},
                 "medio": {"zoom": 1.05, "px": -30, "desfoque": 22, "brilho": 0.38},
                 "quente": {"zoom": 1.06, "px": -20, "desfoque": 12, "brilho": 0.46}}[nome]
            self.fundos[nome] = self.c.fundo(**p)
        return self.fundos[nome].copy()

    def foto(self, zoom=1.0, px=0.0, py=0.0, escuro=0.0):
        """Foto da amostra em tela cheia, com zoom, deslocamento e escurecimento (0 a 1) sobre a vinheta."""
        s = self.c.solo
        cw, ch = 1600 / zoom, 900 / zoom
        cx, cy = s.width / 2 + px, s.height / 2 + py
        img = s.resize((W, H), Image.BICUBIC, box=(cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2))
        a = np.asarray(img, np.float32) * self.c.vinheta * (1 - escuro)
        return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert("RGBA")

    def celular(self, tela, cena_rgb, cx, cy, esc, rx=0.0, ry=0.0, rz=0.0, a=1.0):
        """Desenha o celular com a captura do app em perspectiva 3D, com sombra."""
        corpo = self.c.celular(cena_rgb)
        lay = camada(corpo, cx, cy, esc, rx, ry, rz)
        if a < 0.999:
            lay = alfa(lay, a)
        com_sombra(tela, lay, raio=26, dx=14, dy=26, forca=0.6 * a)

    def navegador(self, tela, nome, cx, cy, esc, rx=0.0, ry=0.0, a=1.0):
        """Desenha a janela do navegador com a captura pedida em perspectiva, com sombra."""
        jan = self.c.navegador(self.desk[nome])
        lay = camada(jan, cx, cy, esc, rx, ry)
        if a < 0.999:
            lay = alfa(lay, a)
        com_sombra(tela, lay, raio=26, dx=14, dy=26, forca=0.6 * a)


@functools.lru_cache(maxsize=8)
def mapa_biomas(lado=400, opaco=1.0):
    """Mapa dos biomas do IBGE em `lado` px; devolve a imagem, a projeção (lon, lat) → (x, y) e as cores."""
    cores = {"Amazônia": (84, 128, 82), "Mata Atlântica": (64, 118, 112), "Cerrado": (176, 146, 78),
             "Caatinga": (204, 128, 70), "Pantanal": (104, 116, 170), "Pampa": (146, 168, 96)}
    S = 3
    D = lado * S
    img = Image.new("RGBA", (D, D), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    lon0, lon1, lat0, lat1 = -74.5, -34.0, -34.5, 6.0

    def P(lon, lat):
        return ((lon - lon0) / (lon1 - lon0) * D, (lat1 - lat) / (lat1 - lat0) * D)
    for nome, polis in dados.BIOMAS.items():
        for poli in polis:
            for k, anel in enumerate(poli):
                pts = [P(x, y) for x, y in anel]
                if len(pts) > 2:
                    d.polygon(pts, fill=rgba(cores.get(nome, (120, 120, 120)), 255 * opaco) if k == 0 else (0, 0, 0, 0))
    for nome, polis in dados.BIOMAS.items():
        for poli in polis:
            pts = [P(x, y) for x, y in poli[0]]
            if len(pts) > 2:
                d.line(pts + [pts[0]], fill=(20, 16, 14, 200), width=S)
    img = img.resize((lado, lado), Image.LANCZOS)

    def proj(lon, lat):
        return ((lon - lon0) / (lon1 - lon0) * lado, (lat1 - lat) / (lat1 - lat0) * lado)

    return img, proj, cores


# --------------------------------------------------------------- linha do tempo --
class Ctx:
    """Uma cena da linha do tempo: início e fim de cada fala e o texto da legenda, para sincronizar a animação."""

    def __init__(self, cena, idx):
        self.c, self.idx, self.id, self.dur = cena, idx, cena["id"], cena["dur"]
        self.f = {x["id"]: (x["ini"], x["fim"]) for x in cena["falas"]}
        self.leg = {x["id"]: x["legenda"] for x in cena["falas"]}

    def ini(self, fid):
        """Início (s, relativo à cena) da fala `fid`."""
        return self.f[fid][0]

    def fim(self, fid):
        """Fim (s, relativo à cena) da fala `fid`."""
        return self.f[fid][1]

    def pal(self, fid, palavra, adiant=0.12):
        """Instante aproximado em que a palavra é dita na fala `fid` (proporcional à posição na legenda)."""
        texto = self.leg[fid]
        i = texto.find(palavra)
        if i < 0:
            raise KeyError(f"{fid}: {palavra}")
        a, b = self.f[fid]
        return a + (b - a) * (i / len(texto)) - adiant


CTX = [Ctx(c, i) for i, c in enumerate(TL["cenas"])]


def escurecer(tela, a):
    """Mistura a tela com o fundo escuro na proporção `a`."""
    if a <= 0.003:
        return tela
    return Image.blend(tela, Image.new("RGBA", (W, H), FUNDO + (255,)), min(1.0, a))


def titulo(tela, texto, y, a, tam=40, c=TINTA, dy=14, centro=True, x=64):
    """Título que sobe enquanto aparece, centrado ou alinhado em x."""
    img = rotulo(texto, "Bold", tam, c)
    if centro:
        colar(tela, img, (W - img.width) / 2, y + dy * (1 - a), a)
    else:
        colar(tela, img, x, y + dy * (1 - a), a)


def maiusculas(tela, texto, x, y, a, c=TERRA_CL, tam=17):
    """Rótulo em maiúsculas espaçadas (chapéu de seção)."""
    colar(tela, rotulo(texto.upper(), "SemiBold", tam, c, espac=2), x, y, a)


# ------------------------------------------------------------------- cenas --
def r_gancho(R, tl, S):
    """Cena 1: foto do solo em aproximação lenta, perguntas do gancho e marca."""
    g2, g3, g4 = S.ini("g2"), S.ini("g3"), S.ini("g4")
    tb = g3 - 0.5
    z = lerp(1.0, 1.2, suave(entre(tl, 0.0, tb + 1.0)))
    esc = lerp(0.0, 0.5, ease(tl, g2, 1.4))
    tela = R.foto(z, px=lerp(0, -70, entre(tl, 0, tb + 1)), py=lerp(0, 36, entre(tl, 0, tb + 1)), escuro=esc)
    k = ease(tl, tb, 1.1)
    if k > 0:
        tela = Image.blend(tela, R.fundo("medio"), k)
    tela = escurecer(tela, 1 - ease(tl, 0.0, 1.6))

    # g2: a cor conta a história
    a_sai = 1 - ease(tl, tb - 0.2, 0.5)
    a = ease(tl, g2 + 0.3, 0.8) * a_sai
    titulo(tela, "A cor guarda a história do solo", 560, a, tam=44, centro=False, x=72)
    gley = next(f for f in cor.FICHAS if f["pg"] == "GLEY" and f["v"] == 6 and f["n"] != "N6")["n"]
    chips = [("ferro", amostra(60, mc("2.5YR 4/6"), mc("10YR 6/6")), "Ferro que oxidou", "vermelhos e amarelos"),
             ("água", amostra(60, mc(gley)), "Água que passou", "cinzas e mosqueados"),
             ("matéria", amostra(60, mc("10YR 2/1")), "Matéria orgânica", "tons escuros")]
    for i, (p, sw, t1, t2) in enumerate(chips):
        ai = ease(tl, S.pal("g2", p) - 0.1, 0.6) * a_sai
        if ai <= 0:
            continue
        x, y = 846 + 40 * (1 - ai), 150 + i * 112
        cartao(tela, x, y, 370, 92, ai, raio=20, a_fill=215)
        colar(tela, sw, x + 18, y + 16, ai)
        colar(tela, rotulo(t1, "SemiBold", 25), x + 96, y + 14, ai)
        colar(tela, rotulo(t2, "Regular", 20, CLARO), x + 96, y + 50, ai)

    # g3: carta Munsell e as três barreiras
    a3 = ease(tl, g3 - 0.2, 0.7) * (1 - ease(tl, g4 - 0.4, 0.5))
    if a3 > 0:
        x0, y0 = 72, 130
        cartao(tela, x0, y0, 470, 470, a3, raio=22, a_fill=225)
        colar(tela, rotulo("Carta de cores · página 10YR", "SemiBold", 22, CLARO), x0 + 28, y0 + 22, a3)
        valores = [8, 7, 6, 5, 4, 3, 2.5, 2]
        cromas = [1, 2, 3, 4, 6, 8]
        for i, v in enumerate(valores):
            colar(tela, rotulo(f"{v:g}", "Regular", 17, MEIO), x0 + 28, y0 + 78 + i * 44, a3)
            for j, c in enumerate(cromas):
                if v < 3 and c > 2:  # a carta de solos só tem cromas 1 e 2 nos valores 2 e 2,5
                    continue
                rgb = mc(f"10YR {v:g}/{c}")  # ficha fora do gamut: rgb_da_notacao usa a mais parecida
                aj = a3 * ease(tl, g3 + 0.05 * (i + j), 0.4)
                colar(tela, ficha(50, 36, rgb, 7), x0 + 70 + j * 62, y0 + 74 + i * 44, aj)
        colar(tela, rotulo("valor ↑   croma →", "Regular", 17, MEIO), x0 + 70, y0 + 430, a3)
        barreiras = [("Munsell", "carta", "Carta de cores importada", "cara e sensível à luz do ambiente"),
                     ("especialista", "pessoa", "Especialista ao lado", "leitura treinada, mas subjetiva"),
                     ("semanas", "ampulheta", "Semanas de laboratório", "coleta, envio, análise e laudo")]
        for i, (p, ic, t1, t2) in enumerate(barreiras):
            ai = ease(tl, S.pal("g3", p), 0.6) * a3
            if ai <= 0:
                continue
            x, y = 600 + 30 * (1 - ai), 170 + i * 140
            colar(tela, caixa(64, 64, raio=16, fill=TERRA, a_fill=60), x, y, ai)
            colar(tela, icone(ic, 40, TERRA_CL), x + 12, y + 12, ai)
            colar(tela, rotulo(t1, "SemiBold", 30), x + 88, y - 2, ai)
            colar(tela, rotulo(t2, "Regular", 21, CLARO), x + 88, y + 40, ai)

    # g4: o primeiro passo no bolso
    a4 = ease(tl, g4 - 0.3, 1.2)
    if a4 > 0:
        R.celular(tela, R.cel["inicio"], 900, lerp(1000, 372, a4), 0.52, rx=lerp(30, 4, a4), ry=-8, rz=lerp(6, 2, a4))
        ab = ease(tl, g4 + 0.1, 0.7)
        colar(tela, rotulo("E se o primeiro passo", "SemiBold", 40, CLARO), 72, 290 + 12 * (1 - ab), ab)
        ac = ease(tl, S.pal("g4", "coubesse"), 0.7)
        colar(tela, rotulo("coubesse no seu bolso?", "Bold", 52, TINTA), 72, 346 + 12 * (1 - ac), ac)
    gd.faixas(tela, ease(tl, 0.2, 1.8) * (1 - ease(tl, g4 - 0.5, 1.0)) + ease(tl, g4 - 0.5, 1.0) * 1.0)
    return tela


def r_problema(R, tl, S):
    """Cena 2: as três barreiras (produtor, professor, pesquisador) em cartões."""
    tela = R.fundo("escuro")
    p1, p2, p3, p4 = (S.ini(x) for x in ("p1", "p2", "p3", "p4"))
    a = ease(tl, p1 - 0.2, 0.7)
    titulo(tela, "Três barreiras", 92, a, tam=56)
    colar_c(
        tela, rotulo("para quem precisa conhecer o solo", "Regular", 24, CLARO), W / 2, 176, ease(tl, p1 + 0.6, 0.6)
    )
    cartoes = [("broto", "Produtor rural", "Corrige a terra no escuro",
                "Calcário demais é dinheiro enterrado; de menos, colheita perdida.", p2),
               ("quadro", "Professor", "Ensina solos com fotos de livro",
                "Falta instrumento para levar a turma a campo.", p3),
               ("lupa", "Pesquisador", "Leitura visual subjetiva",
                "A cor muda com a luz e com quem lê, e quase nunca traz incerteza.", p4)]
    ativos = [i for i, c in enumerate(cartoes) if tl >= c[4] - 0.2]
    ativo = ativos[-1] if ativos else -1
    for i, (ic, papel, t1, t2, t0) in enumerate(cartoes):
        x, y, w, h = 72 + i * 388, 236, 360, 400
        base = ease(tl, p1 + 0.5 + 0.25 * i, 0.6)
        on = ease(tl, t0 - 0.2, 0.6)
        foco = 1.0 if i == ativo else (0.62 if on > 0 else 0.45)
        dy = -10 * on * (1.0 if i == ativo else 0.0)
        cartao(tela, x, y + dy, w, h, base * foco, raio=22, a_fill=232,
               borda=TERRA if i == ativo else LINHA, esp=3 if i == ativo else 2)
        colar(tela, icone(ic, 56, TERRA_CL if on > 0 else MEIO), x + 28, y + dy + 28, base * foco)
        maiusculas(tela, papel, x + 104, y + dy + 46, base * foco, TERRA_CL if on > 0 else MEIO)
        if on > 0:
            colar(tela, paragrafo(t1, "SemiBold", 29, 304, TINTA, 1.2), x + 28, y + dy + 112, on * foco)
            colar(tela, paragrafo(t2, "Regular", 21, 304, CLARO), x + 28, y + dy + 204, on * foco)
            if i == 2:
                L0 = MC["lab0"]
                luzes = [("luz quente", (L0[0] + 2, L0[1] + 4, L0[2] + 10)), ("luz do dia", tuple(L0)),
                         ("sombra", (L0[0] - 7, L0[1] - 1, L0[2] - 7))]
                for j, (nome, lab) in enumerate(luzes):
                    aj = ease(tl, t0 + 1.6 + 0.5 * j, 0.5) * foco
                    colar(tela, ficha(92, 56, lab_para_rgb(lab), 10), x + 28 + j * 104, y + dy + 304, aj)
                    colar(tela, rotulo(nome, "Regular", 17, MEIO), x + 28 + j * 104, y + dy + 364, aj)
    return tela


def r_solucao(R, tl, S):
    """Cena 3: revelação da marca e o app real no celular e no navegador."""
    s1, s2, s3, s4, s5 = (S.ini(x) for x in ("s1", "s2", "s3", "s4", "s5"))
    if tl < s2 - 0.1:
        tela = R.c.fundo(zoom=1.06, px=-20, desfoque=round(lerp(30, 12, ease(tl, s1 - 0.4, 1.8)), 0), brilho=0.46)
    else:
        tela = R.fundo("quente")
    tela = escurecer(tela, 0.35 * ease(tl, s2 - 0.6, 0.8))
    # flash do impacto
    fl = max(0.0, 1 - (tl - s1) / 0.45) if tl >= s1 else 0.0
    # s1: revelação
    a_log = ease(tl, s1 - 0.05, 0.9) * (1 - ease(tl, s2 - 0.5, 0.5))
    if a_log > 0:
        ic = R.icone.resize((132, 132), Image.LANCZOS)
        colar_c(tela, ic, W / 2, 232, a_log, esc=lerp(0.7, 1.0, a_log))
        img = rotulo("GeoMaker Solo", "Bold", 96, TINTA, espac=int(lerp(16, 1, a_log)))
        colar_c(tela, img, W / 2, 380 + 16 * (1 - a_log), a_log)
        colar_c(tela, rotulo("Triagem de solos por imagem · critérios de cor do SiBCS", "Regular", 27, CLARO),
                W / 2, 466, ease(tl, s1 + 0.6, 0.7) * a_log)
    # celular rolando a página do app
    a_cel = ease(tl, s2 - 0.4, 0.9)
    plat = ease(tl, s4 - 0.3, 1.0)
    if a_cel > 0 and plat < 1:
        chaves = [(s2 - 0.4, 0), (S.pal("s2", "GPS"), 300), (S.pal("s2", "umidade"), 560),
                  (S.pal("s2", "horizonte"), 880), (S.pal("s3", "Munsell"), 1405),
                  (S.pal("s3", "classe"), 1560), (S.pal("s3", "composição"), 2200), (S.pal("s3", "correção"), 5330)]
        rol = chaves[-1][1]
        for (ta, va), (tb, vb) in zip(chaves, chaves[1:]):
            if tl < tb:
                rol = lerp(va, vb, suave(entre(tl, max(ta, tb - 1.1), tb))) if tl >= ta else va
                break
        tela_cel = R.c.tela_celular(rol)
        R.celular(tela, tela_cel, lerp(380, 1000, plat), lerp(760, 372, a_cel), lerp(0.54, 0.46, plat),
                  ry=lerp(12, -10, plat), rz=lerp(-2, 0, plat), a=1.0)
    # listas: entradas (s2) e saídas (s3)
    entradas = [("fotografa", "Foto da amostra", "luz natural; papel branco ao lado (opcional)"),
                ("GPS", "Ponto no GPS", "o bioma vem dos limites oficiais do IBGE"),
                ("umidade", "Umidade e textura ao tato", "seca ou úmida; arenosa, média ou argilosa"),
                ("horizonte", "Horizonte de coleta", "A, B ou não sei, e a profundidade")]
    saidas = [("Munsell", "Cor Munsell seca e úmida", "10YR 4/1 medida → 7.5YR 2.5/2 úmida"),
              ("classe", "Classe SiBCS mais provável", "Neossolo Litólico · 43% · confiança moderada"),
              ("composição", "Composição esperada", "argila, silte, areia e matéria orgânica"),
              ("correção", "Aptidão, calagem e adubação", "para 22 culturas")]
    for fid, cab, itens, fim in (("s2", "Você informa", entradas, s3 - 0.3), ("s3", "O app devolve", saidas, s4 - 0.4)):
        a_bloco = ease(tl, S.ini(fid) - 0.2, 0.5) * (1 - ease(tl, fim, 0.5))
        if a_bloco <= 0:
            continue
        maiusculas(tela, cab, 660, 132, a_bloco, tam=19)
        for i, (p, t1, t2) in enumerate(itens):
            ai = ease(tl, S.pal(fid, p) - 0.1, 0.55) * a_bloco
            if ai <= 0:
                continue
            x, y = 660 + 26 * (1 - ai), 178 + i * 112
            cartao(tela, x, y, 556, 92, ai, raio=18, a_fill=226)
            if fid == "s2":
                colar(tela, disco(44, TERRA), x + 22, y + 24, ai)
                colar_c(tela, rotulo(str(i + 1), "Bold", 22), x + 44, y + 46, ai)
            elif i == 0:
                colar(tela, amostra(46, mc("10YR 4/1"), mc("7.5YR 2.5/2")), x + 21, y + 23, ai)
            else:
                colar(tela, icone(("check", "camadas", "broto")[i - 1], 40, VERDE), x + 24, y + 26, ai)
            colar(tela, rotulo(t1, "SemiBold", 27), x + 88, y + 12, ai)
            colar(tela, rotulo(t2, "Regular", 20, CLARO), x + 88, y + 52, ai)
    # s4: navegador e Android offline
    if plat > 0:
        a_dev = plat * (1 - 0.6 * ease(tl, s5 - 0.2, 0.6))
        R.navegador(tela, "resumo", lerp(260, 470, plat), 372, 0.55, ry=8, a=plat * (1 - 0.6 * ease(tl, s5 - 0.2, 0.6)))
        R.celular(tela, R.cel["escuro"], 1000, 352, 0.46, ry=-10, a=1.0)
        colar_c(tela, pilula("No navegador", 20, TINTA, PAINEL, 230, "mapa"), 470, 612, ease(tl, s4 + 0.4, 0.5) * a_dev)
        colar_c(tela, pilula("Android · sem internet", 20, TINTA, TERRA, 240, "offline"), 1000, 652,
                ease(tl, S.pal("s4", "sem internet"), 0.5) * a_dev)
    # s5: três pílulas
    if tl > s5 - 0.4:
        tela.alpha_composite(alfa(Image.new("RGBA", (W, H), FUNDO + (255,)), 0.72 * ease(tl, s5 - 0.3, 0.6)))
        for i, (p, txt) in enumerate(
            (("gratuito", "Gratuito"), ("código", "Código aberto"), ("auditada", "Auditável"))
        ):
            ai = ease(tl, S.pal("s5", p) - 0.05, 0.5)
            img = pilula(txt, 34, TINTA, TERRA if i == 0 else PAINEL, 245, "check", None if i == 0 else TERRA_CL)
            colar_c(tela, img, W / 2 + (i - 1) * 380, 330 + 18 * (1 - ai), ai, esc=lerp(0.9, 1.0, ai))
        colar_c(tela, rotulo("código no GitHub · método documentado · resultados reproduzíveis", "Regular", 22, CLARO),
                W / 2, 420, ease(tl, S.pal("s5", "auditada") + 0.4, 0.6))
    if fl > 0:
        tela = Image.blend(tela, Image.new("RGBA", (W, H), (255, 246, 232, 255)), 0.55 * fl)
    return tela


ESTACOES = ["Foto + papel branco", "Máscaras", "k-médias em Lab", "Carta: 404 fichas",
            "Seca → úmida, horizonte B", "SiBCS × contexto"]


def r_pipeline(R, tl, S):
    """Cena 4: as seis estações do método com os dados reais do motor."""
    tela = R.fundo("escuro")
    r1, r2, r3, r4, r5 = (S.ini(x) for x in ("r1", "r2", "r3", "r4", "r5"))
    tempos = [r2, S.pal("r2", "Reflexos"), r3, S.pal("r3", "comparadas"), r4, r5]
    # título de abertura
    a_t = ease(tl, r1, 0.7) * (1 - ease(tl, r2 - 0.5, 0.5))
    titulo(tela, "Vamos abrir a caixa", 340, a_t, tam=58)
    colar_c(tela, rotulo("seis etapas, cada uma documentada no código", "Regular", 25, CLARO), W / 2, 438,
            ease(tl, r1 + 1.0, 0.6) * (1 - ease(tl, r2 - 0.5, 0.5)))
    # estações
    xs = [150 + i * 196 for i in range(6)]
    yb = 122
    ativa = max([i for i, t in enumerate(tempos) if tl >= t - 0.15] or [-1])
    lay = Image.new("RGBA", (W, 40), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.line((xs[0], 20, xs[-1], 20), fill=rgba(LINHA), width=4)
    if ativa >= 0:
        prog = xs[ativa] if ativa < 5 else xs[-1]
        if ativa > 0:
            prog = lerp(xs[ativa - 1], xs[ativa], ease(tl, tempos[ativa] - 0.3, 0.5))
        d.line((xs[0], 20, prog, 20), fill=rgba(TERRA), width=4)
    colar(tela, lay, 0, yb - 20, ease(tl, r1 + 0.8, 0.6))
    for i, x in enumerate(xs):
        ai = ease(tl, r1 + 0.9 + 0.22 * i, 0.5)
        if ai <= 0:
            continue
        if i == ativa:
            pulso = 0.5 + 0.5 * math.sin((tl - tempos[i]) * 5)
            colar_c(tela, disco(70, TERRA, int(70 * pulso)), x, yb, ai)
            colar_c(tela, disco(48, TERRA), x, yb, ai)
            ct = TINTA
        elif i < ativa:
            colar_c(tela, disco(48, PAINEL, 255, TERRA_CL, 3), x, yb, ai)
            ct = TERRA_CL
        else:
            colar_c(tela, disco(48, PAINEL, 255, LINHA, 3), x, yb, ai)
            ct = MEIO
        colar_c(tela, rotulo(str(i + 1), "Bold", 22, ct), x, yb + 1, ai)
        colar(tela, paragrafo(ESTACOES[i], "SemiBold", 18, 176, CLARO if i <= ativa else APAGADO, 1.25, True),
              x - 91, yb + 34, ai)
    # painel
    estagio = 0 if tl < r3 - 0.3 else 1 if tl < r4 - 0.3 else 2 if tl < r5 - 0.3 else 3
    a_p = ease(tl, r2 - 0.4, 0.6)
    if a_p <= 0:
        return tela
    cartao(tela, 64, 222, 1152, 444, a_p, raio=24, a_fill=230)
    bordas = [r2 - 0.3, r3 - 0.3, r4 - 0.3, r5 - 0.3, 1e9]
    a_e = a_p * ease(tl, bordas[estagio], 0.45) * (1 - ease(tl, bordas[estagio + 1] - 0.3, 0.3))
    px, py = 96, 252
    if estagio == 0:
        colar(tela, R.recorte, px, py, a_e)
        m = ease(tl, tempos[1], 0.8)
        colar(tela, R.mascara, px, py, a_e * m)
        colar(tela, pilula("pixels descartados" if m > 0.5 else "área central (70%)", 18, TINTA,
                           (40, 90, 130) if m > 0.5 else PAINEL, 230), px + 12, py + R.recorte.height - 54, a_e)
        tx = px + R.recorte.width + 48
        colar(tela, rotulo("Recorte, correção de branco e máscaras", "SemiBold", 28), tx, py + 4, a_e)
        itens = [(tempos[0], "Área central da foto: 70% de cada lado"),
                 (tempos[0] + 1.0, "Papel branco ao lado corrige o balanço de cor"),
                 (tempos[1], "Descartados: reflexo, fundo, sombra, vegetação e objetos azuis"),
                 (tempos[1] + 1.4, "Resultado no app: 7.988 de 9.408 pixels usados")]
        for i, (t0, txt) in enumerate(itens):
            ai = a_e * ease(tl, t0, 0.5)
            colar(tela, disco(12, TERRA_CL), tx, py + 80 + i * 78, ai)
            colar(tela, paragrafo(txt, "Regular", 23, 560, CLARO if i < 3 else TINTA), tx + 26, py + 66 + i * 78, ai)
    elif estagio == 1:
        colar(tela, rotulo("Cores do solo agrupadas (k-médias, CIELAB)", "SemiBold", 26), px, py + 2, a_e)
        colar(
            tela,
            rotulo("ficha da carta mais próxima", "SemiBold", 20, MEIO),
            820,
            py + 8,
            a_e * ease(tl, tempos[3], 0.5),
        )
        for i, gr in enumerate(MC["grupos"]):
            y = py + 56 + i * 80
            ai = a_e * ease(tl, tempos[2] + 0.25 * i, 0.5)
            colar(tela, ficha(70, 62, tuple(int(v) for v in gr["rgb"]), 12), px, y, ai)
            larg = int(380 * gr["prop"] / MC["grupos"][0]["prop"] * ease(tl, tempos[2] + 0.25 * i + 0.2, 0.8))
            if larg > 4:
                colar(tela, caixa(larg, 18, raio=9, fill=TERRA_CL, a_fill=220), px + 92, y + 22, ai)
            colar(
                tela, rotulo(f"{100 * gr['prop']:.0f}%", "SemiBold", 22, TINTA), px + 92 + max(larg, 0) + 14, y + 14, ai
            )
            aj = a_e * ease(tl, tempos[3] + 0.3 * i, 0.5)
            colar(tela, icone("seta", 34, MEIO, 3), 730, y + 14, aj)
            colar(tela, ficha(70, 62, mc(gr["medida"]), 12), 820, y, aj)
            colar(tela, rotulo(gr["medida"], "SemiBold", 26), 912, y + 14, aj)
        colar(tela, rotulo("404 fichas calculadas da renotação oficial Munsell · distância medida no espaço Lab",
                           "Regular", 19, MEIO), px, py + 372, a_e * ease(tl, tempos[3] + 1.2, 0.6))
    elif estagio == 2:
        seca, umida = MC["grupos"][0]["medida"], MC["grupos"][0]["umida"]
        cx1, cx2, cy = 240, 560, 400
        colar_c(tela, ficha(190, 190, mc(seca), 24), cx1, cy, a_e)
        colar_c(tela, rotulo(seca, "Bold", 30), cx1, cy + 128, a_e)
        colar_c(tela, rotulo("seca (medida)", "Regular", 20, CLARO), cx1, cy + 164, a_e)
        k = ease(tl, tempos[4] + 0.8, 0.8)
        colar_c(tela, icone("seta", 56, TERRA_CL, 4), (cx1 + cx2) / 2, cy, a_e * k)
        colar_c(tela, ficha(190, 190, mc(umida), 24), cx2, cy, a_e * k)
        colar_c(tela, rotulo(umida, "Bold", 30), cx2, cy + 128, a_e * k)
        colar_c(tela, rotulo("úmida (estimada)", "Regular", 20, CLARO), cx2, cy + 164, a_e * k)
        # perfil esquemático
        x0, y0, w = 800, 262, 190
        camadas = [("A", mc("10YR 3/2"), 80), ("B", mc("7.5YR 4/4"), 150), ("C", mc("10YR 6/3"), 130)]
        kb = ease(tl, S.pal("r4", "horizonte"), 0.6)
        y = y0
        for nome, rgb, h in camadas:
            destaque = nome == "B"
            colar(tela, caixa(w, h - 6, raio=8, fill=rgb, a_fill=255, borda=TERRA_CL if destaque else None,
                              esp=4), x0, y, a_e * (1.0 if destaque or kb < 0.5 else lerp(1, 0.45, kb)))
            colar(tela, rotulo(nome, "Bold", 26, TINTA), x0 + w + 20, y + h / 2 - 18, a_e)
            y += h
        colar(
            tela,
            paragrafo(
                "Conversão seca → úmida ajustada pela textura ao tato; critérios do SiBCS aplicados ao horizonte B "
                "diagnóstico.",
                "Regular",
                20,
                560,
                CLARO,
            ),
            136,
            604,
            a_e * ease(tl, tempos[4] + 1.6, 0.6),
        )
    else:
        mapa, proj, _ = mapa_biomas(400)
        mx, my = 104, 246
        colar(tela, mapa, mx, my, a_e)
        lon, lat = -40.68, -5.18
        x, y = proj(lon, lat)
        pul = 0.5 + 0.5 * math.sin((tl - r5) * 5)
        colar_c(tela, disco(40, TINTA, int(110 * pul)), mx + x, my + y, a_e)
        colar_c(tela, disco(16, TINTA, 255, FUNDO, 3), mx + x, my + y, a_e)
        colar(tela, rotulo("Biomas do Brasil · IBGE, 1:5.000.000", "Regular", 17, MEIO), mx, my + 396, a_e)
        tx = 590
        itens = [("textura", "Textura ao tato", "média"), ("bioma", "Bioma do ponto", "Caatinga (IBGE)"),
                 ("mosqueados", "Mosqueados", "indício de Plintossolos e Gleissolos")]
        for i, (p, t1, t2) in enumerate(itens):
            ai = a_e * ease(tl, S.pal("r5", p), 0.5)
            yy = py + 10 + i * 90
            colar(tela, caixa(586, 74, raio=16, fill=(44, 36, 31), a_fill=255), tx, yy, ai)
            colar(tela, rotulo(t1, "SemiBold", 18, MEIO), tx + 22, yy + 10, ai)
            colar(tela, rotulo(t2, "SemiBold", 25, TINTA), tx + 22, yy + 34, ai)
        ar = a_e * ease(tl, S.fim("r5") - 0.6, 0.6)
        colar(tela, caixa(586, 92, raio=18, fill=TERRA, a_fill=235), tx, py + 296, ar)
        colar(tela, rotulo("Classe SiBCS mais provável", "SemiBold", 18, (255, 228, 208)), tx + 22, py + 308, ar)
        colar(tela, rotulo("Neossolo Litólico · 43% · confiança moderada", "Bold", 26, TINTA), tx + 22, py + 336, ar)
    return tela


def r_montecarlo(R, tl, S):
    """Cena 5: as 100 simulações de Monte Carlo no plano a*b* e a estabilidade da classe."""
    tela = R.fundo("escuro")
    m1, m2, m3 = S.ini("m1"), S.ini("m2"), S.ini("m3")
    a0 = ease(tl, 0.0, 0.6)
    # gráfico a*b*
    gx, gy, gw, gh = 64, 96, 540, 540
    cartao(tela, gx, gy, gw, gh, a0, raio=24, a_fill=232)
    colar(tela, rotulo("Cor simulada · CIELAB", "SemiBold", 22), gx + 28, gy + 22, a0)
    sims = MC["sims"]
    A0, B0 = MC["lab0"][1], MC["lab0"][2]
    raio = max(max(abs(s["lab"][1] - A0), abs(s["lab"][2] - B0)) for s in sims) * 1.18
    px0, py0, pw, ph = gx + 60, gy + 76, 440, 400
    lay = Image.new("RGBA", (pw + 2, ph + 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    for k in range(5):
        x = pw * k / 4
        d.line((x, 0, x, ph), fill=rgba(LINHA, 140), width=1)
        y = ph * k / 4
        d.line((0, y, pw, y), fill=rgba(LINHA, 140), width=1)
    colar(tela, lay, px0, py0, a0)
    colar(tela, rotulo("a*  (verde ← → vermelho)", "Regular", 17, MEIO), px0 + 110, py0 + ph + 10, a0)
    colar(tela, rotulo("b*", "Regular", 17, MEIO), px0 - 34, py0 + ph / 2 - 10, a0)

    def P(a, b):
        return px0 + pw / 2 + (a - A0) / raio * pw / 2, py0 + ph / 2 - (b - B0) / raio * ph / 2
    t_a, t_b = m1 + 1.6, S.fim("m1") - 0.2
    n = int(100 * entre(tl, t_a, t_b))
    for i in range(min(n + 1, 100)):
        s = sims[i]
        x, y = P(s["lab"][1], s["lab"][2])
        idade = tl - (t_a + (t_b - t_a) * i / 100)
        if idade < 0:
            continue
        k = min(1.0, idade / 0.25)
        cor_p = VERDE if s["venc"] == MC["topo"] else OCRE
        diam = 16 if s["venc"] == MC["topo"] else 20
        colar_c(
            tela,
            disco(diam, cor_p, 225, None if s["venc"] == MC["topo"] else TINTA, 2),
            x,
            y,
            a0,
            esc=lerp(1.8, 1.0, k),
        )
    cx, cy = P(A0, B0)
    colar_c(tela, disco(26, None, 255, TINTA, 3), cx, cy, a0)
    colar(tela, rotulo("cor medida", "SemiBold", 17, TINTA), cx + 18, cy - 34, a0)
    cont = rotulo(f"simulação {max(0, min(100, n))} de 100", "SemiBold", 20, TERRA_CL)
    colar(tela, cont, gx + gw - cont.width - 26, gy + 24, ease(tl, t_a - 0.3, 0.4))
    colar(tela, disco(14, VERDE), gx + 60, gy + gh - 34, a0)
    colar(tela, rotulo("Neossolo Litólico venceu", "Regular", 17, CLARO), gx + 82, gy + gh - 40, a0)
    colar(tela, disco(14, OCRE, 255, TINTA, 2), gx + 300, gy + gh - 34, a0)
    colar(tela, rotulo("outra classe venceu", "Regular", 17, CLARO), gx + 322, gy + gh - 40, a0)
    # painel direito
    tx = 650
    colar(tela, rotulo("Monte Carlo · 100 repetições", "Bold", 34), tx, 96, ease(tl, m1, 0.6))
    itens = [
        (
            m1 + 0.6,
            "Cada repetição soma à cor um erro típico de câmera de celular: σ = 2,5 em CIELAB (1,5 com papel branco).",
        ),
        (m1 + 3.0, "Semente fixa (12345): qualquer pessoa reproduz o mesmo resultado."),
    ]
    for i, (t0, txt) in enumerate(itens):
        ai = ease(tl, t0, 0.6)
        colar(tela, disco(12, TERRA_CL), tx, 166 + i * 84, ai)
        colar(tela, paragrafo(txt, "Regular", 21, 530, CLARO), tx + 24, 152 + i * 84, ai)
    a2 = ease(tl, m2 - 0.2, 0.6)
    if a2 > 0:
        est = MC["incerteza"]["estabilidade"]
        k = ease(tl, m2 + 0.2, 2.2)
        maiusculas(tela, "Estabilidade da classe", tx, 330, a2)
        colar(tela, rotulo(f"{round(100 * est * k)}%", "Bold", 66, VERDE), tx - 4, 352, a2)
        colar(tela, caixa(370, 16, raio=8, fill=LINHA, a_fill=255), tx + 190, 392, a2)
        if k > 0.02:
            colar(tela, caixa(max(16, int(370 * est * k)), 16, raio=8, fill=VERDE, a_fill=255), tx + 190, 392, a2)
        nomes = {c["codigo"]: c["nome"] for c in MC["classes"]}
        nomes.setdefault("PVA", "Argissolo Vermelho-Amarelo")
        for i, fq in enumerate(MC["incerteza"]["frequencia"][:2]):
            y = 446 + i * 40
            ai = a2 * ease(tl, m2 + 1.0 + 0.4 * i, 0.5)
            colar(tela, rotulo(nomes.get(fq["codigo"], fq["codigo"]), "Regular", 19, CLARO), tx, y, ai)
            colar(tela, caixa(max(10, int(190 * fq["freq"])), 12, raio=6, fill=VERDE if i == 0 else OCRE, a_fill=255),
                  tx + 300, y + 9, ai)
            colar(
                tela, rotulo(f"{100 * fq['freq']:.0f}%", "SemiBold", 19, TINTA), tx + 310 + int(190 * fq["freq"]), y, ai
            )
    a3 = ease(tl, m3 - 0.2, 0.6)
    if a3 > 0:
        cartao(tela, tx, 536, 566, 100, a3, raio=18, a_fill=235, borda=OCRE, esp=2)
        colar(
            tela,
            paragrafo(
                "Regra do app: estabilidade abaixo de 80% rebaixa a confiança alta; abaixo de 50%, a confiança vira "
                "baixa.",
                "Regular",
                19,
                380,
                CLARO,
            ),
            tx + 20,
            552,
            a3,
        )
        colar_c(tela, pilula("moderada", 20, FUNDO, OCRE, 255), tx + 486, 586, a3)
        colar_c(tela, rotulo("confiança", "Regular", 17, MEIO), tx + 486, 554, a3)
        ak = ease(tl, S.pal("m3", "incerteza"), 0.7)
        colar_c(tela, rotulo("A incerteza vira dado.", "Bold", 34, TINTA), W / 2 + 200, 676 - 10 * (1 - ak), ak)
        p = MC["incerteza"]["prob_intervalo"]
        colar(tela, rotulo(f"probabilidade da classe entre {100 * p[0]:.0f}% e {100 * p[1]:.0f}% (intervalo de 90%)",
                           "Regular", 17, MEIO), gx + 4, 650, ak)
    return tela


def r_validacao(R, tl, S):
    """Cena 6: o modo lote com as métricas de validação (Wilson, kappa, matriz de confusão)."""
    tela = R.fundo("escuro")
    v2 = S.ini("v2")
    a1 = ease(tl, 0.0, 0.6) * (1 - ease(tl, v2 - 0.4, 0.5))
    if a1 > 0:
        esc = lerp(0.56, 0.62, entre(tl, 0, v2))
        R.navegador(tela, "validacao2", 440, 380, esc, ry=7, a=a1)
        colar(tela, pilula("exemplo com imagens sintéticas", 19, FUNDO, OCRE, 250), 108, 150, a1)
        cards = [("acurácia", "Acurácia com IC 95%", "intervalo de Wilson"),
                 ("kappa", "Kappa de Cohen", "concordância além do acaso"),
                 ("matriz", "Matriz de confusão", "onde o app erra, e para qual classe"),
                 ("ΔE2000", "ΔE2000", "diferença entre a cor do app e a de referência")]
        for i, (p, t1, t2) in enumerate(cards):
            ai = a1 * ease(tl, S.pal("v1", p), 0.5)
            x, y = 836 + 24 * (1 - ai), 120 + i * 122
            cartao(tela, x, y, 380, 104, ai, raio=18, a_fill=235)
            colar(tela, icone("check", 30, VERDE), x + 20, y + 22, ai)
            colar(tela, rotulo(t1, "SemiBold", 25), x + 64, y + 14, ai)
            colar(tela, paragrafo(t2, "Regular", 19, 296, CLARO, 1.25), x + 64, y + 50, ai)
    a2 = ease(tl, v2 - 0.2, 0.6)
    if a2 > 0:
        x, y = 72, 120
        cartao(tela, x, y, 640, 470, a2, raio=24, a_fill=235)
        colar(tela, rotulo("Proveniência de cada resultado", "SemiBold", 30), x + 32, y + 26, a2)
        ai = ease(tl, S.pal("v2", "impressão"), 0.5) * a2
        colar(tela, rotulo("Impressão digital da foto (SHA-256)", "Regular", 20, MEIO), x + 32, y + 96, ai)
        nchar = int(64 * entre(tl, S.pal("v2", "impressão") + 0.2, S.pal("v2", "versão")))
        h = R.sha[:nchar]
        colar(tela, rotulo(h[:32] or " ", "Regular", 22, TERRA_CL, mono=True), x + 32, y + 128, ai)
        colar(tela, rotulo(h[32:] or " ", "Regular", 22, TERRA_CL, mono=True), x + 32, y + 160, ai)
        aj = ease(tl, S.pal("v2", "versão"), 0.5) * a2
        colar(tela, rotulo("Versão do motor", "Regular", 20, MEIO), x + 32, y + 222, aj)
        colar(tela, rotulo(MC.get("versao", "1.1.0"), "SemiBold", 28), x + 32, y + 250, aj)
        ak = ease(tl, S.pal("v2", "data"), 0.5) * a2
        colar(tela, rotulo("Data, ponto GPS e parâmetros", "Regular", 20, MEIO), x + 32, y + 312, ak)
        colar(tela, rotulo("gravados no histórico, CSV e GeoJSON", "SemiBold", 26), x + 32, y + 340, ak)
        al = ease(tl, S.pal("v2", "37") - 0.1, 0.6) * a2
        x2 = 736
        cartao(tela, x2, y, 472, 470, al, raio=24, a_fill=235, borda=VERDE, esp=2)
        n = int(37 * ease(tl, S.pal("v2", "37"), 1.0))
        colar(tela, rotulo(str(n), "Bold", 120, VERDE), x2 + 32, y + 12, al)
        colar(tela, rotulo("testes automáticos", "SemiBold", 28), x2 + 36, y + 168, al)
        for i, txt in enumerate(("Python ↔ JavaScript: mesmo resultado", "Monte Carlo reproduzível",
                                 "Exportações CSV e GeoJSON", "Métricas de validação")):
            aj = al * ease(tl, S.pal("v2", "garantem") + 0.35 * i, 0.4)
            colar(tela, icone("check", 26, VERDE), x2 + 36, y + 242 + i * 52, aj)
            colar(tela, rotulo(txt, "Regular", 20, CLARO), x2 + 76, y + 240 + i * 52, aj)
    return tela


METODOS = [
    (
        "Perfil + laboratório",
        "padrão-ouro",
        [(0, "alto"), (0, "dias a semanas"), (0, "pedólogo"), (2, "controle analítico"), (0, "não"), (2, "definitiva")],
    ),
    (
        "Carta Munsell",
        "leitura visual",
        [(1, "carta importada"), (2, "minutos"), (1, "treino"), (0, "não declarada"), (2, "sim"), (1, "só a cor")],
    ),
    (
        "Colorímetro / NIR",
        "sensores",
        [
            (0, "equipamento caro"),
            (2, "minutos"),
            (1, "calibração"),
            (2, "modelada"),
            (1, "parcial"),
            (2, "cor e atributos"),
        ],
    ),
    (
        "Mapas digitais",
        "SoilGrids, 250 m",
        [(2, "gratuito"), (2, "imediato"), (2, "não"), (2, "por pixel"), (0, "não"), (1, "pixel, não a amostra")],
    ),
    (
        "GeoMaker Solo",
        "triagem por imagem",
        [(2, "gratuito"), (2, "segundos"), (2, "não"), (2, "Monte Carlo"), (2, "sim"), (1, "triagem")],
    ),
]
CRITERIOS = ["Custo", "Tempo", "Especialista", "Incerteza declarada", "Em campo, offline", "Entrega"]


def r_comparacao(R, tl, S):
    """Cena 7: quadro comparativo com os outros meios de classificar solos."""
    tela = R.fundo("escuro")
    c1 = S.ini("c1")
    titulo(tela, "Como se compara ao que a pedologia já usa?", 84, ease(tl, c1 - 0.1, 0.6), tam=38)
    x0, w0, wc = 64, 290, 143
    ah = ease(tl, c1 + 1.0, 0.6)
    for j, crit in enumerate(CRITERIOS):
        colar(tela, paragrafo(crit, "SemiBold", 18, wc - 8, MEIO, 1.2, True), x0 + w0 + j * wc + 4, 152, ah)
    tempos = [S.ini("c2"), S.pal("c3", "Munsell"), S.pal("c3", "Colorímetros"), S.ini("c4"), S.ini("c5")]
    ativos = [i for i, t in enumerate(tempos) if tl >= t - 0.2]
    ativo = ativos[-1] if ativos else -1
    for i, (nome, sub, cel) in enumerate(METODOS):
        ai = ease(tl, tempos[i] - 0.2, 0.6)
        if ai <= 0:
            continue
        y = 206 + i * 86
        geo = i == 4
        foco = 1.0 if (i == ativo or geo) else 0.6
        cartao(
            tela,
            x0 - 8 + 30 * (1 - ai),
            y,
            1168,
            78,
            ai * (1.0 if geo else foco),
            raio=16,
            sombrear=geo,
            fill=(70, 38, 22) if geo else PAINEL,
            a_fill=240,
            borda=TERRA if geo else (TERRA_CL if i == ativo else None),
            esp=3 if geo else 2,
        )
        colar(tela, rotulo(nome, "SemiBold", 24, TINTA), x0 + 14, y + 10, ai * foco)
        colar(tela, rotulo(sub, "Regular", 18, MEIO if not geo else TERRA_CL), x0 + 14, y + 44, ai * foco)
        for j, (nv, txt) in enumerate(cel):
            aj = ai * ease(tl, tempos[i] + 0.15 + 0.08 * j, 0.4) * foco
            cx = x0 + w0 + j * wc + wc / 2
            colar_c(tela, disco(18, NIVEL[nv]), cx, y + 20, aj)
            colar(tela, paragrafo(txt, "Regular", 17, wc - 6, CLARO, 1.15, True), cx - (wc - 6) / 2 - 3, y + 32, aj)
    ak = ease(tl, S.pal("c5", "indica"), 0.7)
    colar_c(
        tela,
        rotulo(
            "Não substitui nenhum deles: indica onde vale investir o orçamento do laboratório.", "SemiBold", 24, TINTA
        ),
        W / 2,
        662,
        ak,
    )
    lg = ease(tl, S.ini("c2") + 1.5, 0.6)
    for j, (nv, txt) in enumerate(((2, "favorável"), (1, "parcial"), (0, "desfavorável"))):
        colar(tela, disco(12, NIVEL[nv]), 470 + j * 130, 668, lg * (1 - ease(tl, S.ini("c5") - 0.4, 0.4)))
        colar(tela, rotulo(txt, "Regular", 17, MEIO), 488 + j * 130, 661, lg * (1 - ease(tl, S.ini("c5") - 0.4, 0.4)))
    return tela


VENN = [("Pedologia", TERRA_CL, (-98, -62), ["Morfologia na prática: cor, textura e horizontes",
                                              "A cor como indicador de gênese: ferro, água, matéria orgânica",
                                              "A lógica de classificação do SiBCS, passo a passo"]),
        ("Geografia", VERDE, (98, -62), ["Cada amostra vira um ponto georreferenciado",
                                         "Cruzamento com os biomas do IBGE",
                                         "Exportação GeoJSON para o QGIS"]),
        ("Educação científica e ambiental", AZUL, (0, 104), ["Hipóteses, medições e incerteza quantificada",
                                                             "Uso responsável de corretivos",
                                                             "Conservação do solo e do bioma"])]


@functools.lru_cache(maxsize=16)
def circulo(r, c, a_fill, esp, a_borda=255):
    """Círculo translúcido com borda, para o diagrama de Venn."""
    S = 2
    img = Image.new("RGBA", (2 * r * S + 8, 2 * r * S + 8), (0, 0, 0, 0))
    ImageDraw.Draw(img).ellipse(
        (4, 4, 4 + 2 * r * S, 4 + 2 * r * S), fill=rgba(c, a_fill), outline=rgba(c, a_borda), width=esp * S
    )
    return img.resize((img.width // S, img.height // S), Image.LANCZOS)


def r_banca(R, tl, S):
    """Cena 8: diagrama de Venn de pedologia, geografia e educação, com as aplicações."""
    tela = R.fundo("escuro")
    e1, e2, e3, e4 = (S.ini(x) for x in ("e1", "e2", "e3", "e4"))
    titulo(tela, "Na sala de aula, o impacto se multiplica", 84, ease(tl, e1 - 0.1, 0.6), tam=38)
    ts = [e2, e3, e4]
    ativo = max([i for i, t in enumerate(ts) if tl >= t - 0.25] or [-1])
    cx, cy, r = 352, 420, 168
    for i, (nome, c, (dx, dy), _) in enumerate(VENN):
        ai = ease(tl, e1 + 0.3 + 0.35 * i, 0.7)
        if ai <= 0:
            continue
        on = i == ativo
        colar_c(
            tela,
            circulo(r, c, 70, 3, 200),
            cx + dx,
            cy + dy,
            ai * (0.55 if (ativo >= 0 and not on) else 1.0),
            esc=lerp(0.6, 1.0, ai),
        )
        if on:
            colar_c(tela, circulo(r, c, 60, 5, 255), cx + dx, cy + dy, ease(tl, ts[i] - 0.25, 0.5))
    for i, (nome, c, (dx, dy), _) in enumerate(VENN):
        ai = ease(tl, e1 + 0.6 + 0.35 * i, 0.6)
        lx, ly = cx + dx * 1.62, cy + dy * 1.55
        img = paragrafo(nome, "Bold", 22, 210, TINTA, 1.15, True)
        colar_c(tela, img, lx, ly + (14 if i == 2 else 0), ai * (0.6 if (ativo >= 0 and i != ativo) else 1.0))
    colar_c(tela, R.icone.resize((76, 76), Image.LANCZOS), cx, cy - 4, ease(tl, e1 + 1.4, 0.6))
    if ativo >= 0:
        nome, c, _, itens = VENN[ativo]
        a = ease(tl, ts[ativo] - 0.25, 0.5) * (1 - ease(tl, (ts + [1e9])[ativo + 1] - 0.45, 0.3))
        x = 700 + 24 * (1 - a)
        colar(tela, caixa(8, 56, raio=4, fill=c, a_fill=255), x, 196, a)
        colar(tela, paragrafo(nome, "Bold", 34, 500, TINTA, 1.1), x + 26, 192, a)
        yb = 300 if ativo == 2 else 270
        for j, txt in enumerate(itens):
            aj = a * ease(tl, ts[ativo] + 0.6 + 0.9 * j, 0.5)
            colar(tela, disco(12, c), x + 4, yb + 14 + j * 100, aj)
            colar(tela, paragrafo(txt, "Regular", 24, 460, CLARO, 1.3), x + 30, yb + j * 100, aj)
    return tela


BNCC = [
    (
        "Ciências Humanas e Sociais Aplicadas",
        [
            ("EM13CHS103", "hipóteses, evidências e argumentos", "investigação"),
            ("EM13CHS106", "linguagem cartográfica e tecnologias digitais", "linguagem"),
            ("EM13CHS302", "impactos das cadeias agropecuárias", "impactos"),
            ("EM13CHS304", "impactos socioambientais e consumo responsável", "impactos"),
        ],
    ),
    (
        "Ciências da Natureza",
        [
            ("EM13CNT301", "hipóteses, medições e representação de dados", "investigação"),
            ("EM13CNT303", "interpretar textos de divulgação científica", "investigação"),
        ],
    ),
    (
        "Matemática",
        [
            ("EM13MAT202", "pesquisa amostral: tendência central e dispersão", "toda medida"),
            ("EM13MAT313", "toda medida é acompanhada de erro", "toda medida"),
            ("EM13MAT316", "medidas de tendência central e de dispersão", "toda medida"),
        ],
    ),
]

LICENCIATURA = [("camadas", "Pedologia", "morfologia e classificação", "pedologia"),
                ("relevo", "Geomorfologia", "relevo e formação do solo", "geomorfologia"),
                ("mapa", "Cartografia e geoprocessamento", "pontos, GeoJSON e QGIS", "cartografia"),
                ("grafico", "Estatística", "incerteza, kappa e IC 95%", "estatística"),
                ("broto", "Educação ambiental", "DCNEA e PNEA", "educação ambiental"),
                ("escola", "Estágio supervisionado", "sequências didáticas na escola", "estágio"),
                ("pessoa", "Extensão universitária", "no mínimo 10% da carga horária", "extensão")]


def r_escola(R, tl, S):
    """Cena 9: habilidades da BNCC no ensino médio e as disciplinas da licenciatura em Geografia."""
    tela = R.fundo("escuro")
    e5, e6 = S.ini("e5"), S.ini("e6")
    sai = 1 - ease(tl, e6 - 0.45, 0.5)
    a = ease(tl, e5 - 0.1, 0.6) * sai
    titulo(tela, "Ensino médio · BNCC", 84, a, tam=38)
    y = 150
    for g, (grupo, hab) in enumerate(BNCC):
        maiusculas(tela, grupo, 76, y, ease(tl, e5 + 0.3 + 0.3 * g, 0.5) * sai, MEIO, 17)
        for j, (cod, desc, p) in enumerate(hab):
            aj = ease(tl, S.pal("e5", p) + 0.12 * j, 0.5) * sai
            x = 76 + j * 286
            cartao(tela, x, y + 28 + 10 * (1 - aj), 272, 88, aj, raio=16, sombrear=False, a_fill=240)
            colar(tela, rotulo(cod, "Bold", 20, TERRA_CL), x + 16, y + 38 + 10 * (1 - aj), aj)
            colar(tela, paragrafo(desc, "Regular", 17, 242, CLARO, 1.2), x + 16, y + 66 + 10 * (1 - aj), aj)
        y += 136
    colar(tela, rotulo("Habilidades da BNCC do Ensino Médio (MEC, 2018)", "Regular", 17, MEIO), 76, 572, a)
    b = ease(tl, e6 - 0.15, 0.6)
    if b > 0:
        titulo(tela, "Licenciatura em Geografia", 84, b, tam=38)
        for i, (ic, t1, t2, p) in enumerate(LICENCIATURA):
            ai = ease(tl, S.pal("e6", p), 0.5)
            if i < 4:
                x, y = 76 + i * 286, 158
            else:
                x, y = 76 + 143 + (i - 4) * 286, 334
            cartao(tela, x, y + 10 * (1 - ai), 272, 156, ai, raio=18, a_fill=238)
            colar(tela, icone(ic, 40, TERRA_CL), x + 18, y + 18 + 10 * (1 - ai), ai)
            colar(tela, paragrafo(t1, "SemiBold", 22, 236, TINTA, 1.15), x + 18, y + 70 + 10 * (1 - ai), ai)
            colar(
                tela, rotulo(t2, "Regular", 17, CLARO), x + 18, y + (124 if len(t1) > 20 else 100) + 10 * (1 - ai), ai
            )
        af = ease(tl, S.pal("e6", "extensão") + 0.5, 0.6)
        colar(tela, rotulo("DCN de Geografia: Res. CNE/CES 14/2002 · DCNEA: Res. CNE/CP 2/2012 · PNEA: Lei 9.795/1999",
                           "Regular", 17, MEIO), 76, 528, af)
        colar(
            tela,
            rotulo("Extensão: Res. CNE/CES 7/2018 · BNCC do Ensino Médio (2018)", "Regular", 17, MEIO),
            76,
            556,
            af,
        )
    return tela


AULAS = [("camera", "Coletar e fotografar", "no pátio, na horta ou em campo", "coleta"),
         ("carta", "Comparar com a carta", "o app e a leitura visual, lado a lado", "compara"),
         ("mapa", "Levar ao mapa", "GeoJSON no QGIS, com os biomas do IBGE", "leva"),
         ("grafico", "Debater a incerteza", "estabilidade, intervalo e o que fazer em campo", "debate")]


def r_sequencia(R, tl, S):
    """Cena 10: a sequência didática em quatro aulas."""
    tela = R.fundo("escuro")
    titulo(tela, "Uma sequência em quatro aulas", 96, ease(tl, 0.0, 0.6), tam=40)
    x0 = (W - (4 * 262 + 3 * 22)) / 2
    tempos = [S.pal("e7", p) for *_, p in AULAS]
    lay = Image.new("RGBA", (W, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.line((x0 + 40, 4, x0 + 4 * 262 + 3 * 22 - 40, 4), fill=rgba(LINHA), width=4)
    prog = lerp(x0 + 40, x0 + 4 * 262 + 3 * 22 - 40, ease(tl, tempos[0], tempos[3] - tempos[0] + 0.8))
    d.line((x0 + 40, 4, prog, 4), fill=rgba(TERRA), width=4)
    colar(tela, lay, 0, 556, ease(tl, 0.2, 0.6))
    for i, (ic, t1, t2, p) in enumerate(AULAS):
        ai = ease(tl, tempos[i] - 0.1, 0.5)
        x, y = x0 + i * 284, 190 + 16 * (1 - ai)
        cartao(
            tela,
            x,
            y,
            262,
            320,
            ai,
            raio=20,
            a_fill=238,
            borda=TERRA if ai > 0.5 and i == max(j for j, t in enumerate(tempos) if tl >= t - 0.1) else None,
        )
        colar(tela, rotulo(str(i + 1), "Bold", 64, TERRA_CL), x + 22, y + 10, ai)
        colar(tela, icone(ic, 46, CLARO), x + 190, y + 26, ai)
        maiusculas(tela, f"aula {i + 1}", x + 24, y + 104, ai, MEIO)
        colar(tela, paragrafo(t1, "SemiBold", 27, 220, TINTA, 1.15), x + 22, y + 136, ai)
        colar(tela, paragrafo(t2, "Regular", 20, 220, CLARO, 1.3), x + 22, y + 214, ai)
        colar_c(tela, disco(18, TERRA if ai > 0.5 else LINHA), x + 131, 560, ease(tl, tempos[i], 0.4))
    return tela


PASSOS = [("cartao", "Fotos rotuladas", "Conjunto de fotos rotuladas (descrição de campo + laboratório)",
           "Campanhas de coleta; 30 ou mais fotos por classe",
           "Treinar e validar o modelo TensorFlow; medir a acurácia real com IC 95%"),
          ("cartao", "Calibração de cor", "Calibração colorimétrica com cartão de cores (ColorChecker ou cartão cinza)",
           "Cartão de referência na foto",
           "Matriz de correção por câmera; ΔE2000 menor e incerteza mais estreita"),
          ("camadas", "Perfil A, B e C", "Análise do perfil com vários horizontes",
           "Fotos de A, B e C do mesmo ponto",
           "Gradiente textural e cor por horizonte, que separam Argissolos de Latossolos"),
          ("relevo", "Covariáveis", "Covariáveis ambientais (relevo, geologia, clima)",
           "Bases do IBGE, CPRM e SRTM offline",
           "Prior espacial mais fino que o bioma")]


@functools.lru_cache(maxsize=1)
def pontos_brasil(n=26, lado=440):
    """Pontos aleatórios (semente fixa) dentro do mapa do Brasil, para a rede de amostras."""
    mapa, _, _ = mapa_biomas(lado)
    a = np.asarray(mapa.getchannel("A"))
    rnd = random.Random(7)
    pts = []
    while len(pts) < n:
        x, y = rnd.uniform(0, lado - 1), rnd.uniform(0, lado - 1)
        if a[int(y), int(x)] > 200 and all((x - u) ** 2 + (y - v) ** 2 > 34 ** 2 for u, v in pts):
            pts.append((x, y))
    return pts


def r_futuro(R, tl, S):
    """Cena 11: os próximos passos do projeto e a rede de amostras contribuídas."""
    tela = R.fundo("escuro")
    f1, f6 = S.ini("f1"), S.ini("f6")
    sai = 1 - ease(tl, f6 - 0.45, 0.5)
    titulo(tela, "O caminho à frente", 84, ease(tl, f1 - 0.1, 0.6) * sai, tam=40)
    xs = [120, 380, 640, 900, 1160]
    yb = 190
    tempos = [S.ini(x) for x in ("f2", "f3", "f4", "f5")]
    ativo = max([i for i, t in enumerate(tempos) if tl >= t - 0.25] or [-1])
    ar = ease(tl, f1 + 0.4, 0.8) * sai
    if ar > 0:
        lay = Image.new("RGBA", (W, 12), (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        for x in range(xs[0], xs[-1], 18):
            d.line((x, 6, x + 9, 6), fill=rgba(LINHA), width=4)
        if ativo >= 0:
            fim = lerp(xs[ativo], xs[ativo + 1], ease(tl, tempos[ativo] - 0.25, 0.7))
            d.line((xs[0], 6, fim, 6), fill=rgba(TERRA), width=4)
        colar(tela, lay, 0, yb - 6, ar)
        rot = ["Hoje: v1.1"] + [f"{i + 1} · {p[1]}" for i, p in enumerate(PASSOS)]
        for i, x in enumerate(xs):
            ai = ar * ease(tl, f1 + 0.6 + 0.2 * i, 0.5)
            if i == 0:
                colar_c(tela, disco(30, VERDE), x, yb, ai)
            elif i - 1 == ativo:
                colar_c(tela, disco(54, TERRA, 90), x, yb, ai)
                colar_c(tela, disco(34, TERRA), x, yb, ai)
            else:
                colar_c(tela, disco(30, PAINEL, 255, TERRA_CL if i - 1 < ativo else LINHA, 3), x, yb, ai)
            colar_c(tela, rotulo(rot[i], "SemiBold", 19, TINTA if (i == 0 or i - 1 <= ativo) else MEIO), x, yb + 40, ai)
    if 0 <= ativo and sai > 0:
        ic, _, passo, exige, ganho = PASSOS[ativo]
        prox = (tempos + [f6])[ativo + 1]
        a = ease(tl, tempos[ativo] - 0.25, 0.5) * (1 - ease(tl, prox - 0.45, 0.3)) * sai
        x, y, w, h = 96, 262, 1088, 380
        cartao(tela, x, y, w, h, a, raio=24, a_fill=238, borda=TERRA, esp=2)
        colar(tela, icone(ic, 56, TERRA_CL), x + 32, y + 30, a)
        maiusculas(tela, f"passo {ativo + 1}", x + 112, y + 30, a, TERRA_CL)
        colar(tela, paragrafo(passo, "Bold", 30, 920, TINTA, 1.15), x + 112, y + 58, a)
        for j, (cab, txt) in enumerate((("O que exige", exige), ("Ganho esperado", ganho))):
            aj = a * ease(tl, tempos[ativo] + 0.8 + 1.2 * j, 0.5)
            cx = x + 32 + j * 540
            colar(tela, caixa(500, 170, raio=18, fill=(44, 36, 31), a_fill=255), cx, y + 172, aj)
            maiusculas(tela, cab, cx + 24, y + 190, aj, VERDE if j else OCRE)
            colar(tela, paragrafo(txt, "SemiBold", 25, 452, TINTA, 1.25), cx + 24, y + 222, aj)
    b = ease(tl, f6 - 0.2, 0.7)
    if b > 0:
        titulo(tela, "Cada amostra contribuída deixa o modelo mais preciso para todos", 84, b, tam=34)
        lado = 440
        mapa, _, _ = mapa_biomas(lado)
        mx, my = W / 2 - lado / 2, 176
        colar(tela, mapa, mx, my, b * 0.55)
        pts = pontos_brasil(26, lado)
        hub = (mx + lado * 0.62, my + lado * 0.42)
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        vis = []
        for i, (x, y) in enumerate(pts):
            ti = f6 + 0.4 + i * 0.12
            k = ease(tl, ti, 0.5)
            if k <= 0:
                continue
            px, py = mx + x, my + y
            ex, ey = lerp(px, hub[0], k), lerp(py, hub[1], k)
            d.line((px, py, ex, ey), fill=rgba(TERRA_CL, 120), width=2)
            vis.append((px, py, k))
        tela.alpha_composite(alfa(lay, b))
        for px, py, k in vis:
            colar_c(tela, disco(14, TINTA if k > 0.9 else TERRA_CL), px, py, b)
        colar_c(tela, disco(60, TERRA, 120), hub[0], hub[1], b * ease(tl, f6 + 0.5, 0.6))
        colar_c(tela, R.icone.resize((44, 44), Image.LANCZOS), hub[0], hub[1], b * ease(tl, f6 + 0.5, 0.6))
        colar(tela, rotulo("ilustração", "Regular", 17, MEIO), mx + lado + 10, my + lado - 24, b)
        colar(
            tela,
            pilula("escolas e laboratórios", 18, TINTA, PAINEL, 230, "escola"),
            96,
            300,
            b * ease(tl, f6 + 1.0, 0.5),
        )
        colar(tela, pilula("modelo aberto", 18, TINTA, TERRA, 240), 960, 300, b * ease(tl, f6 + 1.6, 0.5))
    return tela


def r_convite(R, tl, S):
    """Cena 12: o convite em três passos e o cartão final com QR, autor e repositório."""
    k2, k3 = S.ini("k2"), S.ini("k3")
    t_fim = k3 - 0.3
    z = lerp(1.04, 1.18, entre(tl, 0, S.dur))
    escu = 0.62 if tl < k2 - 0.4 else lerp(0.62, 0.38, ease(tl, k2 - 0.4, 0.8))
    escu = lerp(escu, 0.86, ease(tl, t_fim, 0.8))
    tela = R.foto(z, px=lerp(40, -40, tl / S.dur), py=-20, escuro=escu)
    passos = [("hoje", "Hoje", "Fotografe um solo", "camera"), ("Amanhã", "Amanhã", "Compare com a carta", "carta"),
              ("próxima", "Na próxima aula", "Ponha a turma no mapa", "mapa")]
    sai = 1 - ease(tl, k2 - 0.5, 0.5)
    x0 = (W - (3 * 340 + 2 * 30)) / 2
    for i, (p, quando, oque, ic) in enumerate(passos):
        ai = ease(tl, S.pal("k1", p), 0.5) * sai
        x, y = x0 + i * 370, 250 + 16 * (1 - ai)
        cartao(tela, x, y, 340, 210, ai, raio=22, a_fill=225, borda=TERRA if i == 0 else None)
        colar(tela, icone(ic, 44, TERRA_CL), x + 26, y + 26, ai)
        maiusculas(tela, quando, x + 26, y + 92, ai, TERRA_CL, 19)
        colar(tela, paragrafo(oque, "Bold", 30, 290, TINTA, 1.15), x + 26, y + 124, ai)
    a2 = ease(tl, k2 - 0.1, 0.8) * (1 - ease(tl, t_fim - 0.2, 0.5))
    if a2 > 0:
        colar_c(tela, rotulo("O solo que você pisa tem nome.", "Bold", 62, TINTA), W / 2, 318 + 14 * (1 - a2), a2)
        ad = ease(tl, S.pal("k2", "Descubra"), 0.6) * (1 - ease(tl, t_fim - 0.2, 0.5))
        img = rotulo("Descubra com o GeoMaker Solo", "SemiBold", 32, TERRA_CL)
        colar_c(tela, R.icone.resize((48, 48), Image.LANCZOS), W / 2 - img.width / 2 - 34, 404, ad)
        colar_c(tela, img, W / 2 + 10, 404, ad)
    ae = ease(tl, t_fim, 0.8)
    if ae > 0:
        x = 96
        colar(tela, R.icone.resize((92, 92), Image.LANCZOS), x, 110, ae)
        colar(tela, rotulo("GeoMaker Solo", "Bold", 56, TINTA), x + 112, 112, ae)
        colar(
            tela, rotulo("v1.1.0 · gratuito · código aberto · funciona offline", "Regular", 22, CLARO), x + 114, 180, ae
        )
        linhas = [("mapa", "github.com/MarceloClaro/COR-DO-SOLO"), ("check", "App web: geomaker-solo.streamlit.app"),
                  ("offline", "Android offline: SOIL/dist/geomaker-solo-v1.1.0.apk")]
        for i, (ic, txt) in enumerate(linhas):
            ai = ae * ease(tl, t_fim + 0.3 + 0.25 * i, 0.5)
            colar(tela, icone(ic, 28, TERRA_CL, 4), x, 262 + i * 50, ai)
            colar(tela, rotulo(txt, "SemiBold", 24, TINTA), x + 44, 258 + i * 50, ai)
        aa = ae * ease(tl, t_fim + 1.2, 0.6)
        colar(tela, rotulo("Prof. Marcelo Claro", "Bold", 30, TINTA), x, 438, aa)
        colar(tela, rotulo("ORCID 0000-0001-8996-2887 · WhatsApp (88) 98158-7145", "Regular", 22, CLARO), x, 482, aa)
        cartao(tela, 902, 150, 284, 330, ae, raio=22, fill=(255, 250, 244), a_fill=255)
        colar(tela, R.qr, 926, 172, ae)
        colar_c(tela, rotulo("código, APK e documentação", "SemiBold", 18, FUNDO), 1044, 444, ae)
        colar(
            tela,
            paragrafo(
                "Projeto independente, sem vínculo com a Embrapa. Triagem por imagem: não substitui a descrição "
                "de campo nem a análise de laboratório.",
                "Regular",
                18,
                1080,
                MEIO,
            ),
            x,
            580,
            ae * ease(tl, t_fim + 1.6, 0.6),
        )
    tela = escurecer(tela, ease(tl, S.dur - 1.2, 1.1))
    return tela


RENDER = {"gancho": r_gancho, "problema": r_problema, "solucao": r_solucao, "pipeline": r_pipeline,
          "montecarlo": r_montecarlo, "validacao": r_validacao, "comparacao": r_comparacao, "banca": r_banca,
          "escola": r_escola, "sequencia": r_sequencia, "futuro": r_futuro, "convite": r_convite}


# ------------------------------------------------------------- camada global --
def capitulo(tela, S, tl):
    """Selo do capítulo no canto superior esquerdo (fora da abertura)."""
    if S.id == "gancho":
        return
    a = ease(tl, 0.35, 0.6)
    if S.id == "convite":
        a *= 1 - ease(tl, S.ini("k3") - 0.3, 0.5)
    if a <= 0:
        return
    colar(tela, caixa(10, 10, raio=2, fill=TERRA, a_fill=255), 48, 40, a)
    colar(tela, rotulo(f"{S.idx:02d}  {S.c['capitulo'].upper()}", "SemiBold", 16, CLARO, espac=2), 68, 33, a * 0.92)


def progresso(tela, t, S, tl):
    """Barra de progresso por capítulo na base do quadro."""
    a = 1.0
    if S.id == "gancho":
        a = ease(tl, S.ini("g4"), 1.0)
    if S.id == "convite":
        a = 1 - ease(tl, S.ini("k3") - 0.3, 0.5)
    if a <= 0:
        return
    x0, x1, y, gap = 48, W - 48, 4, 5
    lay = Image.new("RGBA", (W, 10), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    for c in TL["cenas"]:
        a0 = x0 + (x1 - x0) * c["ini"] / TOTAL
        b0 = x0 + (x1 - x0) * (c["ini"] + c["dur"]) / TOTAL - gap
        d.rounded_rectangle((a0, y, b0, y + 3), 1, fill=(255, 255, 255, 46))
        f = min(b0, x0 + (x1 - x0) * t / TOTAL)
        if f > a0:
            d.rounded_rectangle((a0, y, f, y + 3), 1, fill=rgba(TERRA_CL, 235))
    colar(tela, lay, 0, H - 16, a)


@functools.lru_cache(maxsize=1)
def _recursos():
    return Recursos()


def _cena_em(t):
    for S in CTX:
        if t < S.c["ini"] + S.dur:
            return S
    return CTX[-1]


def quadro(t):
    """Imagem RGB do instante t (s): a cena atual, a transição da anterior, o capítulo e a barra de progresso."""
    rec = _recursos()
    S = _cena_em(t)
    tl = t - S.c["ini"]
    img = RENDER[S.id](rec, tl, S)
    if tl < TRANS and S.idx > 0:
        P = CTX[S.idx - 1]
        ant = RENDER[P.id](rec, t - P.c["ini"], P)
        img = Image.blend(ant, img, suave(tl / TRANS))
    capitulo(img, S, tl)
    progresso(img, t, S, tl)
    return img.convert("RGB")


def _amostras(instantes):
    """Grava quadros de amostra em amostras/ e mostra o tempo de cada um."""
    for inst in instantes:
        comeco = time.time()
        quadro(inst).save(AQUI / "amostras" / f"q_{inst:07.2f}.png")
        print(f"{inst:7.2f}s  {time.time() - comeco:.2f}s")


if __name__ == "__main__":
    _amostras([float(x) for x in sys.argv[1:]] or [2, 8, 16, 21, 30, 45])
