"""Gera o GIF de demonstração do README (docs/demo.gif) a partir de capturas de tela.

Efeitos de câmera feitos com Pillow + NumPy: profundidade de campo (fundo desfocado
com paralaxe), aparelho em perspectiva 3D, dolly-in até o resultado, whip-pan com
desfoque de movimento, páginas do laudo em leque, rack focus entre dois aparelhos e
cartões de título/créditos. A versão do cartão final vem de dados/autor.json.

Com --narracao, o MP4 vira a versão longa e narrada (ROTEIRO_NARRADO): uma cena por função
do app, com lupa sobre cada seção do resultado, infográfico do Monte Carlo, páginas do laudo
em 3D, cartazes cinéticos, selo "Na aula" com a vantagem pedagógica e a tela de créditos.
Os quadros são renderizados em paralelo (um processo por núcleo).

    python ferramentas/gerar_demo.py --telas pasta_das_capturas --saida ../docs/demo.gif --mp4 ../docs/demo.mp4 \
        --narracao pasta_da_voz   # opcional: MP4 narrado (ver ferramentas/narracao_demo.py)

Capturas esperadas na pasta (celular 390x844 a 2x, desktop 1280x720 a 1,5x), feitas por
ferramentas/capturar_telas.js (Playwright): web_pagina.png (página inteira do app offline,
cabeçalho estático), web_barra.png (barra fixa do resultado), web_escuro.png,
web_historico.png, st_topo.png, st_resumo.png, st_mapa.png, st_validacao.png e
posicoes.json (posições em px CSS: topo, horizonte, resultado e as seções). Páginas do laudo
em PDF (`pdftoppm -r 130 -png -singlefile`): laudo_capa.png, laudo_mapa.png e laudo_tabela.png
no GIF; o MP4 narrado usa também web_creditos.png e laudo_sumario, _onr, _geologia,
_vegetacao, _indices, _composicao, _aptidao e _correcao (ver SOIL/README.md).
Requer ffmpeg no PATH para montar o GIF (e o MP4 opcional).
"""
import argparse
import json
import math
import multiprocessing as mp
import os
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
    """Fonte Inter (Display, se houver) no peso e tamanho pedidos; sem ela, a fonte padrão do Pillow."""
    for nome in (f"InterDisplay-{peso}.otf", f"Inter-{peso}.otf"):
        p = FONTES / nome
        if p.exists():
            return ImageFont.truetype(str(p), tam)
    return ImageFont.truetype("DejaVuSans-Bold.ttf" if peso in ("Bold", "SemiBold") else "DejaVuSans.ttf", tam)


# ------------------------------------------------------------------ utilidades --
def suave(t):
    """Curva smootherstep: progresso t (0 a 1) com aceleração e frenagem suaves."""
    t = min(max(t, 0.0), 1.0)
    return t * t * t * (t * (6 * t - 15) + 10)


def entre(t, a, b):
    """Fração (0 a 1) de t no intervalo [a, b], saturada nas pontas."""
    return min(max((t - a) / (b - a), 0.0), 1.0) if b > a else float(t >= b)


def lerp(a, b, t):
    """Interpolação linear de a até b na fração t."""
    return a + (b - a) * t


def coeficientes(destino, origem):
    """Coeficientes de Image.PERSPECTIVE que levam a saída (destino) à textura (origem)."""
    A, B = [], []
    for (x, y), (X, Y) in zip(destino, origem):
        A += [[x, y, 1, 0, 0, 0, -X * x, -X * y], [0, 0, 0, x, y, 1, -Y * x, -Y * y]]
        B += [X, Y]
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()


def projetar_pontos(w, h, cx, cy, escala, rx, ry, rz, pontos, f=1900.0):
    """Pontos (u, v) de um plano w x h girado em 3D e projetado com câmera de distância focal f."""
    rx, ry, rz = map(math.radians, (rx, ry, rz))
    Rx = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
    Ry = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
    Rz = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
    R = Rz @ Ry @ Rx
    pts = []
    for u, v in pontos:
        X, Y, Z = R @ np.array([(u - w / 2) * escala, (v - h / 2) * escala, 0.0])
        k = f / (f + Z)
        pts.append((cx + X * k, cy + Y * k))
    return pts


def projetar(w, h, cx, cy, escala, rx=0.0, ry=0.0, rz=0.0, f=1900.0):
    """Cantos de um plano w x h girado em 3D e projetado com câmera de distância focal f."""
    return projetar_pontos(w, h, cx, cy, escala, rx, ry, rz, ((0, 0), (w, 0), (w, h), (0, h)), f)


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
    """Compõe a camada sobre a tela com sombra projetada desfocada (e desfoque opcional da própria camada)."""
    if desfoque > 0.3:
        lay = lay.filter(ImageFilter.GaussianBlur(desfoque))
    a = lay.getchannel("A").filter(ImageFilter.GaussianBlur(raio)).point(lambda v: int(v * forca))
    sombra = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sombra.putalpha(ImageChops.offset(a, dx, dy))
    tela.alpha_composite(sombra)
    tela.alpha_composite(lay)


def arredondar(img, raio):
    """Cópia RGBA da imagem com os cantos arredondados no raio dado."""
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
    """Recursos do vídeo: fundo de solo, capturas do app, páginas do laudo, ícone e versão."""
    def __init__(self, telas):
        self.t = telas
        solo = Image.open(RAIZ.parent / "imagens" / "solo3.jpg").convert("RGB")
        sw, sh = solo.size
        self.solo = solo.crop((int(sw * 0.24), int(sh * 0.22), int(sw * 0.84), int(sh * 0.86))).resize(
            (1700, 1180), Image.LANCZOS
        )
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
        """Fundo de solo com profundidade de campo e Ken Burns/paralaxe; parado nas cenas de interface (em cache)."""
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
        img = self.solo.crop((int(cx - cw / 2), int(cy - ch / 2), int(cx + cw / 2), int(cy + ch / 2))).resize(
            (W // 2, H // 2), Image.BILINEAR
        )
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
        """Moldura do aparelho (bordas e câmera frontal) em volta da captura da tela."""
        bz = 20
        corpo = Image.new("RGBA", (520 + 2 * bz, 1126 + 2 * bz), (0, 0, 0, 0))
        d = ImageDraw.Draw(corpo)
        d.rounded_rectangle(
            (0, 0, corpo.width - 1, corpo.height - 1), 76, fill=(16, 16, 18, 255), outline=(70, 70, 76, 255), width=3
        )
        corpo.alpha_composite(arredondar(tela, 58), (bz, bz))
        d.rounded_rectangle((corpo.width / 2 - 52, bz + 14, corpo.width / 2 + 52, bz + 44), 15, fill=(5, 5, 6, 255))
        return corpo

    def navegador(self, conteudo):
        """Janela de navegador com a barra de endereço do Streamlit em volta do conteúdo."""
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


def legenda(tela, texto, t, sub=None, cima=False, x0=58):
    """Legenda (terço inferior, ou superior) que desliza e aparece com o tempo t (0..1 da cena)."""
    a = suave(entre(t, 0.08, 0.28)) * (1 - suave(entre(t, 0.86, 1.0)))
    if a <= 0.01:
        return
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    f1, f2 = fonte("SemiBold", 30), fonte("Regular", 21)
    x = x0 - 30 * (1 - a)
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
    """Faixas pretas de cinema; com abertura < 1 elas fecham sobre o quadro."""
    h = int(BARRA + (H / 2 - BARRA) * (1 - abertura))
    d = ImageDraw.Draw(tela)
    d.rectangle((0, 0, W, h), fill=(0, 0, 0, 255))
    d.rectangle((0, H - h, W, H), fill=(0, 0, 0, 255))


def texto_centro(tela, texto, y, f, cor, alfa, dy=0.0, espac=0):
    """Texto centralizado na linha y, com opacidade, deslocamento vertical e espaçamento opcional entre letras."""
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
    """Cartão de título: o nome entra com o espaçamento das letras fechando e o fundo ganhando foco."""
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
    return _celular(
        c,
        t,
        ("Foto, GPS, umidade, textura e horizonte", "Recorte, balanço de branco e máscaras de sombra/vegetação"),
        ("Classe SiBCS com incerteza", "Monte Carlo: 1000 simulações do erro de cor da câmera"),
    )


def _celular(c, t, leg1, leg2):
    p = c.pos
    marcos = [(0.0, 0.0), (0.22, 0.0), (0.5, p["horizonte"] - 330), (0.66, p["horizonte"] - 330),
              (0.92, p["resultado"] - p["topo"] - 6), (1.0, p["resultado"] - p["topo"] - 6)]
    for (t0, y0), (t1, y1) in zip(marcos, marcos[1:]):
        if t <= t1:
            rol = lerp(y0, y1, suave(entre(t, t0, t1)))
            break
    tela = c.fundo(
        zoom=1.06,
        px=-20,
        desfoque=lerp(9, 22, suave(entre(t, 0, 0.3))),
        brilho=lerp(0.48, 0.5, suave(entre(t, 0, 0.3))),
    )
    e = suave(entre(t, 0.0, 0.32))
    ry = lerp(-38, -14, e) + 6 * suave(entre(t, 0.4, 1.0))
    cx = lerp(W + 260, W * 0.69, e) - 25 * t
    lay = camada(c.celular(c.tela_celular(rol)), cx, H / 2 + 2, 0.49, rx=4, ry=ry, rz=lerp(4, 0, e))
    com_sombra(tela, lay)
    if t < 0.5:
        legenda(tela, leg1[0], entre(t, 0.0, 0.5), leg1[1])
    else:
        legenda(tela, leg2[0], entre(t, 0.5, 1.0), leg2[1])
    faixas(tela)
    texto_titulo_pequeno(tela, 1 - suave(entre(t, 0, 0.25)))
    return tela


def texto_titulo_pequeno(tela, a):
    """O nome do app sobreposto, que some enquanto a cena seguinte entra."""
    if a > 0.01:
        texto_centro(tela, "GeoMaker Solo", H / 2 - 38, fonte("Bold", 92), (255, 250, 243, 255), a, espac=2)


def cena_dolly(c, t, com_legenda=True):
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
    if com_legenda:
        legenda(tela, "Munsell seca e úmida, estabilidade e intervalo de 90%", entre(t, 0.1, 1.0), cima=True)
    faixas(tela)
    return tela


def cena_desktop(c, t):
    """Navegador em perspectiva com troca de telas do Streamlit (amostra, mapa e lote)."""
    seq = [("topo", 0.0), ("resumo", 0.24), ("mapa", 0.5), ("validacao", 0.75)]
    conteudo = c.desk["topo"]
    for (n0, _), (n1, t1) in zip(seq, seq[1:]):
        if t >= t1 - 0.05:
            conteudo = (
                c.desk[n1] if t >= t1 + 0.05 else Image.blend(c.desk[n0], c.desk[n1], entre(t, t1 - 0.05, t1 + 0.05))
            )
    e = suave(t)
    tela = c.fundo(zoom=1.08, px=30, py=-40, desfoque=20, brilho=0.46)
    lay = camada(
        c.navegador(conteudo),
        W / 2 + lerp(50, 20, e),
        H / 2 - 10,
        lerp(0.84, 0.9, e),
        rx=lerp(7, 3, e),
        ry=lerp(16, 7, e),
    )
    com_sombra(tela, lay, raio=34, dy=36)
    if t < 0.72:  # a legenda do lote só entra com a tela de validação
        legenda(
            tela, "App Streamlit: laudo, mapa dos biomas (IBGE)", entre(t, 0.0, 0.72), "geomaker-solo.streamlit.app"
        )
    else:
        legenda(
            tela,
            "Lote e validação científica",
            entre(t, 0.72, 1.0),
            "Exemplo com 6 amostras de teste · IC 95%, kappa, matriz de confusão, ΔE2000",
        )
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
    capa = camada(
        c.paginas["capa"], W / 2, H / 2 - 40 - 6 * z, lerp(0.3, 0.315, z), rx=lerp(6, 2, e), ry=lerp(-8, 0, e)
    )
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
    frente = camada(
        c.celular(c.escuro), lerp(W * 0.63, W * 0.65, e), H / 2 + 4, 0.49, rx=4, ry=lerp(-16, -12, e), rz=1.5
    )
    com_sombra(tela, frente, raio=32, dx=26, dy=38, desfoque=lerp(5, 0, foco))
    legenda(tela, "APK Android 100% offline", t, "Histórico no aparelho · CSV e GeoJSON para o QGIS", cima=True)
    faixas(tela)
    return tela


def cena_final(c, t):
    """Cartão final: ícone, nome, endereço do app, versão do APK, autor, ORCID e WhatsApp."""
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
    texto_centro(
        tela,
        f"APK offline v{c.versao} em SOIL/dist  ·  código aberto",
        H / 2 + 74,
        fonte("Medium", 24),
        (236, 218, 198, 255),
        g,
    )
    h = suave(entre(t, 0.42, 0.67))
    texto_centro(tela, "Prof. Marcelo Claro  ·  ORCID 0000-0001-8996-2887  ·  WhatsApp (88) 98158-7145",
                 H / 2 + 116, fonte("Regular", 22), (214, 198, 180, 255), h)
    faixas(tela)
    preto = suave(entre(t, 0.88, 1.0))
    if preto > 0:
        tela = Image.blend(tela, Image.new("RGBA", (W, H), (0, 0, 0, 255)), preto)
    return tela


ROTEIRO = (  # (função, segundos)
    (cena_titulo, 2.4), (cena_celular, 4.6), (cena_dolly, 2.4), (cena_laudo, 3.0), (cena_desktop, 4.6),
    (cena_aparelhos, 2.6), (cena_final, 3.2),
)


def quadros(c, roteiro=ROTEIRO):
    """Gera os quadros com as transições entre cenas."""
    for fn, seg in roteiro:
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


# ============================================================ MP4 narrado ====
# Versão longa do MP4: uma cena por função do app, no tempo da narração de
# ferramentas/narracao_demo.py. Cada cena recebe c.seg (duração, s) e c.frases (início e fim de
# cada frase, s, e o selo "Na aula" quando houver). O GIF acima não muda.
CREME = (250, 246, 240)
TINTA = (42, 34, 29)
CLARO = (255, 250, 244)
AREIA = (236, 218, 198)
ACENTO_CLARO = (255, 196, 150)
VERDE_WHATS = (31, 168, 85)


def carregar_extras(c):
    """Capturas usadas só no MP4 narrado (página em resolução cheia, créditos, páginas do laudo)."""
    t = c.t
    c.pagina_full = Image.open(t / "web_pagina.png").convert("RGB")
    c.creditos = Image.open(t / "web_creditos.png").convert("RGB").resize((520, 1126), Image.LANCZOS)
    c.laudo = {p.stem.removeprefix("laudo_"): arredondar(Image.open(p).convert("RGB"), 10)
               for p in sorted(t.glob("laudo_*.png"))}
    c.seg, c.frases = 1.0, []
    # Monte Carlo ilustrado: 1000 cores sorteadas em volta da cor úmida medida (7,5YR 2,5/2), σ 2,5 CIELAB
    # como no app; as 25 mais distantes (2,5%) fazem o papel das simulações em que outra classe venceu,
    # o que reproduz a estabilidade de 97,5% do exemplo.
    rng = np.random.default_rng(12345)
    d = rng.standard_normal((1000, 3)) * 2.5
    outras = np.zeros(1000, bool)
    outras[np.argsort(-np.linalg.norm(d, axis=1))[:25]] = True
    c.mc = {
        "d": d,
        "cores": lab_rgb(27 + d[:, 0], 3.6 + d[:, 1], 7.5 + d[:, 2]),
        "outras": outras,
        "ordem": rng.permutation(1000),
        "base": tuple(int(v) for v in lab_rgb(np.array([27.0]), np.array([3.6]), np.array([7.5]))[0]),
    }


def lab_rgb(L, a, b):
    """CIELAB (D65) para sRGB de 8 bits."""
    fy = (L + 16) / 116
    fx, fz = fy + a / 500, fy - b / 200

    def inv(v):
        return np.where(v > 6 / 29, v ** 3, 3 * (6 / 29) ** 2 * (v - 4 / 29))

    X, Y, Z = 0.95047 * inv(fx), inv(fy), 1.08883 * inv(fz)
    rgb = np.stack([3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z,
                    0.0557 * X - 0.2040 * Y + 1.0570 * Z], -1)
    rgb = np.where(rgb <= 0.0031308, 12.92 * rgb, 1.055 * np.clip(rgb, 0, None) ** (1 / 2.4) - 0.055)
    return np.clip(np.round(rgb * 255), 0, 255).astype(np.uint8)


def ini_frase(c, i, padrao=None):
    """Início (s) da frase i da cena atual; sem ela, a fração `padrao` da cena."""
    if i < len(c.frases):
        return c.frases[i]["ini"]
    return (padrao if padrao is not None else 1.0) * c.seg


def fim_frase(c, i):
    """Fim (s) da frase i da cena atual; sem ela, o fim da cena."""
    return c.frases[i]["fim"] if i < len(c.frases) else c.seg


def surge(ts, t0, dur=0.45):
    """Progresso suavizado de algo que surge em t0 e leva dur segundos para aparecer."""
    return suave(entre(ts, t0, t0 + dur))


def camada_texto():
    """Camada transparente do tamanho do quadro e o ImageDraw para desenhar nela."""
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return lay, ImageDraw.Draw(lay)


def rgba(cor, a):
    """Cor com a opacidade multiplicada por a (0 a 1), como tupla RGBA de inteiros."""
    return tuple(cor[:3]) + (int(255 * max(0.0, min(1.0, a)) * (cor[3] / 255 if len(cor) > 3 else 1)),)


def pilula(d, xy, texto, f, fundo, cor, a, pad=(20, 10), raio=None, anchor="mm"):
    """Rótulo em pílula; xy é o centro (anchor mm) ou a borda esquerda-meio (lm). Devolve a largura."""
    w = d.textlength(texto, font=f)
    alt = f.size + 2 * pad[1]
    x, y = xy
    x0 = x - (w / 2 + pad[0]) if anchor == "mm" else x
    d.rounded_rectangle((x0, y - alt / 2, x0 + w + 2 * pad[0], y + alt / 2), raio or alt / 2, fill=rgba(fundo, a))
    d.text((x0 + pad[0] + w / 2, y), texto, font=f, fill=rgba(cor, a), anchor="mm")
    return w + 2 * pad[0]


def selo_aula(tela, c, ts, esquerda=False):
    """Selo "NA AULA · ..." no canto superior (direito, ou esquerdo), a partir da frase pedagógica da cena."""
    fr = next((fr for fr in c.frases if fr.get("aula")), None)
    if fr is None:
        return
    a = surge(ts, fr["ini"], 0.5) * (1 - suave(entre(ts, c.seg - 0.35, c.seg)))
    if a < 0.01:
        return
    lay, d = camada_texto()
    f1, f2 = fonte("Bold", 17), fonte("Medium", 22)
    rot, txt = "NA AULA", fr["aula"]
    w1, w2 = d.textlength(rot, font=f1), d.textlength(txt, font=f2)
    x1 = W - 40
    x0 = x1 - (w1 + w2 + 66)
    if esquerda:
        x0, x1 = 40, 40 + (w1 + w2 + 66)
    y0 = BARRA + 16 - 10 * (1 - a)
    y1 = y0 + 44
    d.rounded_rectangle((x0, y0, x1, y1), 22, fill=(14, 12, 10, 205))
    d.rounded_rectangle((x0 + 6, y0 + 6, x0 + 30 + w1, y1 - 6), 16, fill=ACENTO + (255,))
    d.text((x0 + 18 + w1 / 2, (y0 + y1) / 2), rot, font=f1, fill=(255, 255, 255, 255), anchor="mm")
    d.text((x0 + 44 + w1, (y0 + y1) / 2), txt, font=f2, fill=(255, 244, 232, 255), anchor="lm")
    lay.putalpha(lay.getchannel("A").point(lambda v: int(v * a)))
    tela.alpha_composite(lay)


def zoom_lento(img, z):
    """Aproximação lenta da câmera sobre um quadro pronto (as faixas de cinema são redesenhadas)."""
    if z <= 1.001:
        return img
    cw, ch = W / z, H / z
    out = img.crop((round((W - cw) / 2), round((H - ch) / 2), round((W + cw) / 2), round((H + ch) / 2))).resize(
        (W, H), Image.BICUBIC
    )
    faixas(out)
    return out


def com_alfa(lay, a):
    """A própria camada com a opacidade multiplicada por a (inalterada se a ≈ 1)."""
    if a < 0.999:
        lay.putalpha(lay.getchannel("A").point(lambda v: int(v * a)))
    return lay


# --------------------------------------------------- cartazes e infográficos --
def cena_gancho(c, t):
    """Macro do solo, abertura do preto e texto cinético no ritmo da voz; a promessa fica no rodapé."""
    ts = t * c.seg
    tela = c.fundo(zoom=lerp(1.3, 1.52, t), px=lerp(-60, 20, t), py=lerp(30, -10, t),
                   desfoque=lerp(12, 4, suave(entre(ts, 0, 2.5))), brilho=0.42)
    frases = [("Olhe para o chão.", None), ("Milhares de anos de história", "e quase ninguém sabe o nome deste solo"),
              ("E se uma foto revelasse", "que solo é esse?")]
    for i, (l1, l2) in enumerate(frases):
        t0, t1 = ini_frase(c, i, i / 4), ini_frase(c, i + 1, (i + 1) / 4)
        a = surge(ts, t0, 0.5)
        if i < 2:
            a *= 1 - suave(entre(ts, t1 - 0.3, t1))
        if a < 0.01:
            continue
        sobe = -46 * surge(ts, ini_frase(c, 3, 0.75), 0.6) if i == 2 else 0
        if i == 2:
            texto_centro(tela, l1, H / 2 - 64 + sobe, fonte("SemiBold", 50), (236, 218, 198, 255), a, dy=14 * (1 - a))
            texto_centro(
                tela,
                l2,
                H / 2 + 8 + sobe,
                fonte("Bold", 86),
                (255, 250, 243, 255),
                a,
                dy=18 * (1 - a),
                espac=int(lerp(10, 1, a)),
            )
        else:
            texto_centro(
                tela,
                l1,
                H / 2 - 24,
                fonte("Bold", 78),
                (255, 250, 243, 255),
                a,
                dy=18 * (1 - a),
                espac=int(lerp(12, 1, a)),
            )
            if l2:
                texto_centro(tela, l2, H / 2 + 50, fonte("Medium", 30), (236, 218, 198, 255), surge(ts, t0 + 0.9) * a)
    a = surge(ts, ini_frase(c, 3, 0.75), 0.6)
    if a > 0.01:
        lay, d = camada_texto()
        f1, f2 = fonte("Bold", 18), fonte("SemiBold", 26)
        txt = "o primeiro código libera 15 análises completas do solo"
        w = d.textlength(txt, font=f2) + d.textlength("ATÉ O FIM", font=f1) + 70
        x0, y = W / 2 - w / 2, H - BARRA - 120 + 14 * (1 - a)
        d.rounded_rectangle((x0, y - 28, x0 + w, y + 28), 28, fill=(14, 12, 10, 215))
        wl = pilula(d, (x0 + 8, y), "ATÉ O FIM", f1, ACENTO + (255,), (255, 255, 255), 1.0, pad=(14, 9), anchor="lm")
        d.text((x0 + 8 + wl + 16, y), txt, font=f2, fill=(255, 244, 232, 255), anchor="lm")
        tela.alpha_composite(com_alfa(lay, a))
    faixas(tela, suave(entre(ts, 0.0, 1.0)))
    preto = 1 - suave(entre(ts, 0.0, 0.8))
    if preto > 0:
        tela = Image.blend(tela, Image.new("RGBA", (W, H), (0, 0, 0, 255)), preto)
    return tela


def _icone(d, tipo, cx, cy, cor):
    if tipo == "relogio":
        d.ellipse((cx - 34, cy - 34, cx + 34, cy + 34), outline=cor, width=5)
        d.line((cx, cy, cx, cy - 22), fill=cor, width=5)
        d.line((cx, cy, cx + 17, cy + 6), fill=cor, width=5)
    elif tipo == "olho":
        d.ellipse((cx - 44, cy - 24, cx + 44, cy + 24), outline=cor, width=5)
        d.ellipse((cx - 13, cy - 13, cx + 13, cy + 13), fill=cor)
    else:  # alfinete de mapa com um x
        d.ellipse((cx - 22, cy - 38, cx + 22, cy + 6), outline=cor, width=5)
        d.line((cx - 17, cy - 4, cx, cy + 30), fill=cor, width=5)
        d.line((cx + 17, cy - 4, cx, cy + 30), fill=cor, width=5)
        d.line((cx + 28, cy - 40, cx + 48, cy - 20), fill=cor, width=5)
        d.line((cx + 48, cy - 40, cx + 28, cy - 20), fill=cor, width=5)


def cena_dor(c, t):
    """Três custos de não agir, em cartões que entram com a fala, sobre o solo dessaturado."""
    ts = t * c.seg
    base = c.fundo(zoom=1.2, px=lerp(40, -20, t), py=0, desfoque=16, brilho=0.36)
    arr = np.asarray(base.convert("RGB"), np.float32)
    g = arr.mean(axis=2, keepdims=True)
    arr = (g + (arr - g) * 0.22) * np.array([0.9, 0.95, 1.04], np.float32)
    tela = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).convert("RGBA")
    a0 = surge(ts, ini_frase(c, 0, 0.0), 0.5)
    texto_centro(
        tela, "Hoje, conhecer um solo custa caro.", 150, fonte("Bold", 52), (255, 250, 243, 255), a0, dy=12 * (1 - a0)
    )
    d1 = fim_frase(c, 1) - ini_frase(c, 1, 0.3)
    momentos = [ini_frase(c, 1, 0.3), ini_frase(c, 1, 0.3) + 0.47 * d1, ini_frase(c, 2, 0.7)]
    cartoes = [
        ("relogio", "Dias ou semanas", "de espera pelo laboratório"),
        ("olho", "Cor no olho", "depende da luz e de quem olha"),
        ("alfinete", "Coleta no lugar errado", "tempo, dinheiro e aula perdidos"),
    ]
    lay, d = camada_texto()
    for (tipo, tit, sub), x, m in zip(cartoes, (240, 640, 1040), momentos):
        a = surge(ts, m, 0.5)
        if a < 0.01:
            continue
        y = 420 + 26 * (1 - a)
        d.rounded_rectangle(
            (x - 180, y - 135, x + 180, y + 125),
            22,
            fill=(20, 20, 24, int(215 * a)),
            outline=(140, 140, 150, int(110 * a)),
            width=2,
        )
        _icone(d, tipo, x, y - 62, (232, 126, 96, int(255 * a)))
        d.text((x, y + 22), tit, font=fonte("SemiBold", 29), fill=rgba(CLARO, a), anchor="mm")
        d.text((x, y + 66), sub, font=fonte("Regular", 21), fill=rgba((210, 205, 200), a), anchor="mm")
    tela.alpha_composite(lay)
    faixas(tela)
    return tela


def cena_titulo_n(c, t):
    """O título do GIF, no tempo da voz, com uma aproximação lenta enquanto a frase longa é dita."""
    img = cena_titulo(c, min(1.0, t * c.seg / 4.2))
    return zoom_lento(img, 1 + 0.035 * suave(t))


def cena_entrada(c, t):
    """O aparelho na entrada dos dados: foto, GPS, condições e processamento da imagem."""
    return _celular(c, t, ("Três gestos: foto, GPS e condições", "Umidade, textura ao tato e horizonte coletado"),
                    ("Processamento da imagem", "Recorte, balanço de branco, máscaras de sombra e vegetação"))


def cena_montecarlo(c, t):
    """Infográfico: mil cores possíveis da mesma foto aparecem e se somam nas barras das classes."""
    ts = t * c.seg
    m = c.mc
    tela = c.fundo(zoom=1.12 + 0.03 * t, px=10, py=-20, desfoque=26, brilho=0.36)
    s1 = ini_frase(c, 1, 0.3)
    # 1) a palavra, sozinha
    a = surge(ts, ini_frase(c, 0, 0.0) + 0.6, 0.5) * (1 - suave(entre(ts, s1 - 0.4, s1)))
    if a > 0.01:
        texto_centro(
            tela,
            "a incerteza",
            H / 2 - 10,
            fonte("Bold", 96),
            (255, 250, 243, 255),
            a,
            dy=16 * (1 - a),
            espac=int(lerp(16, 2, a)),
        )
    # 2) o painel com o experimento
    e = surge(ts, s1 - 0.2, 0.7)
    if e < 0.01:
        faixas(tela)
        return tela
    lay, d = camada_texto()
    dy = 40 * (1 - e)
    d.rounded_rectangle((110, 76 + dy, 1170, 616 + dy), 24, fill=CREME + (255,))
    d.text((150, 104 + dy), "Monte Carlo: 1000 simulações da cor", font=fonte("SemiBold", 31), fill=TINTA + (255,))
    d.text((150, 146 + dy), "Cada ponto é uma cor possível da mesma foto (erro da câmera, σ 2,5 CIELAB)",
           font=fonte("Regular", 20), fill=(110, 96, 86, 255))
    cx, cy, k = 390, 380 + dy, 17
    for xx in (-150, -75, 75, 150):
        d.line((cx + xx, cy - 165, cx + xx, cy + 165), fill=(236, 228, 218, 255), width=1)
        d.line((cx - 165, cy + xx, cx + 165, cy + xx), fill=(236, 228, 218, 255), width=1)
    d.line((cx - 170, cy, cx + 170, cy), fill=(205, 192, 178, 255), width=2)
    d.line((cx, cy - 170, cx, cy + 170), fill=(205, 192, 178, 255), width=2)
    f_ax = fonte("Medium", 18)
    d.text((cx + 172, cy - 4), "a*", font=f_ax, fill=(140, 124, 110, 255), anchor="ld")
    d.text((cx + 6, cy - 170), "b*", font=f_ax, fill=(140, 124, 110, 255), anchor="lt")
    dur = max(1.0, fim_frase(c, 1) - s1)
    n = int(1000 * suave(entre(ts, s1 + 0.4, s1 + 0.4 + dur)) ** 1.2)
    vis = m["ordem"][:n]
    for j in vis:
        x, y = cx + m["d"][j, 1] * k, cy - m["d"][j, 2] * k
        cor = tuple(int(v) for v in m["cores"][j])
        if m["outras"][j]:
            d.ellipse((x - 7, y - 7, x + 7, y + 7), outline=(60, 110, 170, 255), width=3)
        d.ellipse((x - 4.5, y - 4.5, x + 4.5, y + 4.5), fill=cor + (235,))
    d.rounded_rectangle(
        (cx - 20, cy - 20, cx + 20, cy + 20), 6, fill=m["base"] + (255,), outline=(255, 255, 255, 255), width=3
    )
    d.text(
        (cx, cy + 186),
        "cor medida: 7,5YR 2,5/2 (úmida)",
        font=fonte("Medium", 20),
        fill=(110, 96, 86, 255),
        anchor="mm",
    )
    n_out = int(m["outras"][vis].sum()) if n else 0
    n_rl = n - n_out
    x0 = 650
    d.text((x0, 212 + dy), "simulações", font=fonte("Regular", 22), fill=(110, 96, 86, 255), anchor="ls")
    d.text((x0, 274 + dy), f"{n}", font=fonte("Bold", 62), fill=TINTA + (255,), anchor="ls")
    wn = d.textlength(f"{n}", font=fonte("Bold", 62))
    d.text((x0 + wn + 10, 274 + dy), "/ 1000", font=fonte("Medium", 28), fill=(140, 124, 110, 255), anchor="ls")
    for i, (rot, cont, cor) in enumerate(
        (("Neossolo Litólico (RL)", n_rl, ACENTO), ("Outras classes", n_out, (60, 110, 170)))
    ):
        y = 330 + 92 * i + dy
        d.text((x0, y), rot, font=fonte("SemiBold", 24), fill=TINTA + (255,), anchor="ls")
        d.rounded_rectangle((x0, y + 14, x0 + 420, y + 42), 14, fill=(232, 224, 214, 255))
        if cont:
            d.rounded_rectangle((x0, y + 14, x0 + max(28, 420 * cont / 1000), y + 42), 14, fill=cor + (255,))
        pct = f"{100 * cont / n:.1f}%".replace(".", ",") if n else "0%"
        d.text((x0 + 440, y + 28), pct, font=fonte("SemiBold", 24), fill=TINTA + (255,), anchor="lm")
    b = surge(ts, ini_frase(c, 2, 0.75) + 0.3, 0.5)
    if b > 0.01:
        f = fonte("Bold", 46)
        d.text((x0 + 230, 560 + dy - 8 * (1 - b)), "≈ 98 de cada 100", font=f, fill=rgba(ACENTO, b), anchor="ms")
    d.text((640, 600 + dy), "Ilustração com os números do exemplo: estabilidade de 97,5% (IC 95%: 96,3–98,3%)",
           font=fonte("Regular", 17), fill=(140, 124, 110, 255), anchor="ms")
    tela.alpha_composite(com_alfa(lay, e))
    faixas(tela)
    return tela


# -------------------------------------------------------- lupa sobre o app --
FONE = {"cx": W * 0.235, "cy": H / 2 + 6, "escala": 0.5, "rx": 3, "ry": 12, "rz": -1}
LUPA = {"cx": 890, "cy": 316, "escala": 0.83, "janela": 260}  # janela em px CSS


def rolagem_secao(c, nome):
    """Rolagem (px CSS) que põe a seção do resultado logo abaixo do cabeçalho fixo."""
    return c.pos["secoes"][nome]["y"] - c.pos["topo"] - 12


def _cena_secao(c, t, nome, anterior, titulo, sub, max_css=None):
    """Celular à esquerda rola até a seção; uma lupa amplia o cartão, ligada por um feixe ao trecho da tela."""
    s = c.pos["secoes"][nome]
    ts = t * c.seg
    alvo = rolagem_secao(c, nome)
    rol = lerp(rolagem_secao(c, anterior) if anterior else alvo, alvo, suave(entre(ts, 0.0, 1.1)))
    tela = c.fundo(zoom=1.08 + 0.03 * t, px=-30 + 40 * t, py=10, desfoque=22, brilho=0.44)
    F = FONE
    corpo = c.celular(c.tela_celular(rol))
    com_sombra(tela, camada(corpo, F["cx"], F["cy"], F["escala"], F["rx"], F["ry"], F["rz"]), raio=26, dx=20, dy=30)
    k2 = 2 * c.k  # px CSS -> px da tela do aparelho (520 de largura)
    v0 = 20 + max(c.cab, (s["y"] - rol) * k2)
    v1 = 20 + min(1126, (s["y"] + s["h"] - rol) * k2)
    jan = LUPA["janela"]
    altura = min(s["h"], max_css or s["h"])
    pan = (altura - jan) * suave(entre(ts, max(2.6, 0.32 * c.seg), c.seg - 0.9)) if altura > jan else 0.0
    y0 = round((s["y"] + pan) * 2)
    cartao = arredondar(c.pagina_full.crop((0, y0, 780, y0 + jan * 2)), 16)
    e = suave(entre(ts, 0.55, 1.45))
    if e > 0.01:
        cx = lerp(F["cx"] + 80, LUPA["cx"], e)
        esc = lerp(0.3, LUPA["escala"], e)
        ry = lerp(24, -5, e)
        if v1 > v0 + 4:
            fp = projetar_pontos(corpo.width, corpo.height, F["cx"], F["cy"], F["escala"], F["rx"], F["ry"], F["rz"],
                                 ((20, v0), (540, v0), (540, v1), (20, v1)))
            cp = projetar(cartao.width, cartao.height, cx, LUPA["cy"], esc, 0, ry, 0)
            lay, d = camada_texto()
            d.polygon([fp[1], cp[0], cp[3], fp[2]], fill=ACENTO + (int(52 * e),))
            d.line(fp + [fp[0]], fill=ACENTO_CLARO + (int(230 * e),), width=3)
            tela.alpha_composite(lay)
        lc = com_alfa(camada(cartao, cx, LUPA["cy"], esc, 0, ry, 0), e)
        com_sombra(tela, lc, raio=30, dx=-10, dy=30, forca=0.6)
    legenda(tela, titulo, t, sub, x0=560)
    faixas(tela)
    return tela


def cena_classificacao(c, t):
    """Lupa sobre a classificação provável (SiBCS), com os motivos e a abstenção."""
    return _cena_secao(c, t, "classificacao", None, "Classificação provável (SiBCS)",
                       "Três classes com os motivos · abstenção quando falta base")


def cena_indices(c, t):
    """Lupa sobre os índices estatísticos (IC de Wilson, entropia, ΔE2000)."""
    return _cena_secao(c, t, "indices", "classificacao", "Índices estatísticos",
                       "IC 95% de Wilson · entropia · ΔE2000 · 1000 simulações")


def cena_sensibilidade(c, t):
    """Lupa sobre a sensibilidade: uma entrada muda por vez."""
    return _cena_secao(c, t, "sensibilidade", "indices", "Sensibilidade da classificação",
                       "Uma entrada muda por vez · aqui, RL em 100% dos cenários")


def cena_mapa(c, t):
    """Lupa sobre o mapa de localização nos biomas do IBGE."""
    return _cena_secao(c, t, "mapa", "sensibilidade", "Mapa de localização",
                       "Biomas do IBGE (1:5.000.000) · ponto na Caatinga")


def cena_composicao(c, t):
    """Lupa sobre a composição provável (granulometria e química, em faixas típicas)."""
    return _cena_secao(c, t, "composicao", "mapa", "Composição provável",
                       "Argila, silte, areia, MO, pH, CTC, V% e m% · faixas típicas")


def cena_culturas(c, t):
    """Lupa sobre a aptidão das culturas e a correção do solo."""
    return _cena_secao(c, t, "culturas", "composicao", "Culturas e correção do solo",
                       "Aptidão · calagem · trocar de cultura não gasta crédito", max_css=900)


# ------------------------------------------------ páginas do laudo em 3D --
def _cena_paginas(c, t, nomes, titulo, sub):
    """Cover flow: as páginas giram em 3D, uma de cada vez, com pausa na página da frente."""
    ts = t * c.seg
    n = len(nomes)
    lin = (n - 1) * entre(ts, 1.0, c.seg - 1.0)
    i = min(int(lin), n - 2)
    p = i + suave(entre(lin - i, 0.25, 0.75))
    tela = c.fundo(zoom=1.1 + 0.04 * t, px=-40, py=20, desfoque=22, brilho=0.42)
    entra = suave(entre(ts, 0.0, 0.9))
    for j in sorted(range(n), key=lambda j: -abs(j - p)):
        dd = j - p
        ad = abs(dd)
        if ad > 2.6:
            continue
        sg = 1 if dd > 0 else -1
        x = W / 2 + sg * (min(ad, 1) * 275 + max(ad - 1, 0) * 125) + (1 - entra) * 560
        lay = camada(c.laudo[nomes[j]], x, H / 2 - 40, 0.335 - 0.065 * min(ad, 1), rx=2, ry=-sg * min(ad, 1) * 40)
        esc = 0.5 * min(ad, 1.6) / 1.6
        if esc > 0.01:
            a = np.asarray(lay, np.float32).copy()
            a[..., :3] *= 1 - esc
            lay = Image.fromarray(a.astype(np.uint8), "RGBA")
        com_sombra(tela, com_alfa(lay, entra), raio=26, dx=12 * sg, dy=26, forca=0.5)
    legenda(tela, titulo, t, sub)
    faixas(tela)
    return tela


def cena_territorio(c, t):
    """Páginas do território no laudo: ONR, geologia, mapa e vegetação."""
    return _cena_paginas(c, t, ["onr", "geologia", "mapa", "vegetacao"], "Território: geologia, relevo e vegetação",
                         "Com internet · só as coordenadas saem do aparelho · mapa do ONR")


def cena_laudo_paginas(c, t):
    """Páginas do laudo em leque: capa, sumário, tabelas, índices e culturas."""
    return _cena_paginas(
        c,
        t,
        ["capa", "sumario", "tabela", "indices", "composicao", "aptidao", "correcao"],
        "Laudo em PDF: ABNT, IBGE e SiBCS",
        "Capa com autor e ORCID · sumário · tabelas · índices · culturas",
    )


def cena_desktop_n(c, t):
    """Navegador do GIF, com a tela de validação entrando quando a voz fala das métricas."""
    ts = t * c.seg
    s1 = ini_frase(c, 1, 0.5)
    tt = lerp(0.0, 0.72, ts / s1) if ts < s1 else lerp(0.72, 1.0, (ts - s1) / max(0.1, c.seg - s1))
    return cena_desktop(c, tt)


def cena_escola(c, t):
    """BNCC, licenciatura e a sequência de quatro aulas, que se desenha no ritmo da fala."""
    ts = t * c.seg
    tela = c.fundo(zoom=1.12 + 0.03 * t, px=20, py=-10, desfoque=24, brilho=0.38)
    a = surge(ts, ini_frase(c, 0, 0.0), 0.5)
    texto_centro(tela, "Na sala de aula", 146, fonte("Bold", 56), (255, 250, 243, 255), a, dy=12 * (1 - a))
    texto_centro(
        tela,
        "imagine a turma no pátio, cada estudante com uma amostra",
        198,
        fonte("Regular", 24),
        (236, 218, 198, 255),
        surge(ts, ini_frase(c, 0) + 0.8) * a,
    )
    lay, d = camada_texto()
    grupos = [
        (1, 262, "BNCC · ensino médio", ["Ciências Humanas", "Ciências da Natureza", "Matemática"], 23),
        (
            2,
            374,
            "Licenciatura em Geografia",
            ["pedologia", "cartografia", "estatística", "educação ambiental", "extensão"],
            21,
        ),
    ]
    for i, y, rot, chips, tam in grupos:
        t0 = ini_frase(c, i, i / 4)
        ar = surge(ts, t0, 0.4)
        if ar < 0.01:
            continue
        d.text((W / 2, y), rot, font=fonte("SemiBold", 22), fill=rgba(ACENTO_CLARO, ar), anchor="mm")
        f = fonte("Medium", tam)
        larg = [d.textlength(ch, font=f) + 40 for ch in chips]
        x = W / 2 - (sum(larg) + 14 * (len(chips) - 1)) / 2
        dur = fim_frase(c, i) - t0
        for j, (ch, w) in enumerate(zip(chips, larg)):
            ac = surge(ts, t0 + dur * (0.3 + 0.55 * j / max(1, len(chips) - 1)) - 0.3, 0.35)
            if ac > 0.01:
                pilula(d, (x + w / 2, y + 46 + 8 * (1 - ac)), ch, f, CREME + (240,), TINTA, ac, pad=(20, 11))
            x += w + 14
    t3 = ini_frase(c, 3, 0.75)
    dur = fim_frase(c, 3) - t3
    a3 = surge(ts, t3, 0.4)
    if a3 > 0.01:
        d.text(
            (W / 2, 488),
            "Uma sequência possível em 4 aulas",
            font=fonte("SemiBold", 22),
            fill=rgba(ACENTO_CLARO, a3),
            anchor="mm",
        )
        passos = ["Coletar", "Comparar com a carta", "Mapear", "Debater a incerteza"]
        xs = [250, 510, 770, 1030]
        marcas = [t3 + dur * f for f in (0.42, 0.55, 0.7, 0.82)]
        prog = entre(ts, marcas[0], marcas[3] + 0.3)
        d.line((xs[0], 546, lerp(xs[0], xs[3], prog), 546), fill=(255, 196, 150, int(200 * a3)), width=4)
        for j, (x, rot, m) in enumerate(zip(xs, passos, marcas)):
            ap = surge(ts, m - 0.15, 0.35)
            if ap < 0.01:
                continue
            r = 24 * (0.6 + 0.4 * ap)
            d.ellipse(
                (x - r, 546 - r, x + r, 546 + r),
                fill=ACENTO + (int(255 * ap),),
                outline=(255, 230, 210, int(255 * ap)),
                width=3,
            )
            d.text((x, 546), str(j + 1), font=fonte("Bold", 24), fill=rgba((255, 255, 255), ap), anchor="mm")
            d.text((x, 600), rot, font=fonte("Medium", 23), fill=rgba(CLARO, ap), anchor="mm")
    tela.alpha_composite(lay)
    faixas(tela)
    return tela


def cena_oferta(c, t):
    """A promessa do começo: contador de 0 a 15 ao lado da tela real de créditos do app."""
    ts = t * c.seg
    tela = c.fundo(zoom=1.1 + 0.03 * t, px=-10, py=0, desfoque=24, brilho=0.4)
    e = surge(ts, 0.0, 0.9)
    lay_f = camada(
        c.celular(c.creditos), lerp(-220, W * 0.25, e), H / 2 + 6, 0.5, rx=3, ry=lerp(30, 12, e), rz=lerp(-4, -1, e)
    )
    com_sombra(tela, lay_f, raio=28, dx=22, dy=32)
    X = 880
    a0 = surge(ts, ini_frase(c, 0, 0.0), 0.4) * (1 - surge(ts, ini_frase(c, 1, 0.2) - 0.3, 0.3))
    if a0 > 0.01:
        texto_centro(tela, "a promessa do começo", H / 2 - 20, fonte("SemiBold", 44), (255, 250, 243, 255), a0)
    lay, d = camada_texto()
    s1 = ini_frase(c, 1, 0.2)
    a1 = surge(ts, s1, 0.3)
    if a1 > 0.01:
        n = round(15 * suave(entre(ts, s1, s1 + 1.0)))
        brilho = 1 - entre(ts, s1 + 1.0, s1 + 1.6)
        cor = tuple(int(lerp(v, 255, brilho * (n == 15))) for v in (255, 196, 150))
        d.text((X, 212), str(n), font=fonte("Bold", 190), fill=cor + (int(255 * a1),), anchor="mm")
        d.text(
            (X, 318),
            "análises completas",
            font=fonte("SemiBold", 40),
            fill=rgba(CLARO, surge(ts, s1 + 0.6)),
            anchor="mm",
        )
        d.text(
            (X, 362), "no primeiro código", font=fonte("Medium", 28), fill=rgba(AREIA, surge(ts, s1 + 0.9)), anchor="mm"
        )
    s2 = ini_frase(c, 2, 0.45)
    dur2 = fim_frase(c, 2) - s2
    itens = ["classe", "estatística", "mapa", "composição", "culturas", "laudo"]
    f = fonte("Medium", 22)
    for linha in range(2):
        grupo = itens[3 * linha:3 * linha + 3]
        larg = [d.textlength(x, font=f) + 36 for x in grupo]
        x = X - (sum(larg) + 12 * 2) / 2
        for j, (it, w) in enumerate(zip(grupo, larg)):
            k = 3 * linha + j
            ac = surge(ts, s2 + dur2 * (0.25 + 0.6 * k / 5) - 0.2, 0.35)
            if ac > 0.01:
                pilula(d, (x + w / 2, 420 + 50 * linha + 6 * (1 - ac)), it, f, CREME + (240,), TINTA, ac, pad=(18, 9))
            x += w + 12
    s3 = ini_frase(c, 3, 0.65)
    a3 = surge(ts, s3 + 0.3, 0.4)
    if a3 > 0.01:
        pilula(
            d,
            (X, 542 + 8 * (1 - a3)),
            "Pedir chave no WhatsApp",
            fonte("SemiBold", 26),
            VERDE_WHATS + (255,),
            (255, 255, 255),
            a3,
            pad=(30, 13),
        )
        d.text(
            (X, 594),
            "cada nova chave soma +15",
            font=fonte("Medium", 23),
            fill=rgba(AREIA, surge(ts, fim_frase(c, 3) - 1.6)),
            anchor="mm",
        )
    a4 = surge(ts, ini_frase(c, 4, 0.9), 0.4)
    if a4 > 0.01:
        d.text(
            (X, 634),
            "baixar o laudo ou exportar não gasta crédito",
            font=fonte("Regular", 22),
            fill=rgba((214, 198, 180), a4),
            anchor="mm",
        )
    tela.alpha_composite(lay)
    faixas(tela)
    return tela


def cena_convite(c, t):
    """Três degraus (hoje, amanhã, próxima aula) e a ressalva honesta de triagem."""
    ts = t * c.seg
    tela = c.fundo(zoom=lerp(1.04, 1.1, t), px=0, py=10, desfoque=22, brilho=0.38)
    lay, d = camada_texto()
    t0 = ini_frase(c, 0, 0.0)
    dur = fim_frase(c, 0) - t0
    degraus = [
        ("HOJE", "fotografe um solo"),
        ("AMANHÃ", "compare com a carta Munsell"),
        ("NA PRÓXIMA AULA", "a turma inteira no mapa"),
    ]
    f1, f2 = fonte("Bold", 20), fonte("SemiBold", 38)
    for j, ((rot, txt), m) in enumerate(zip(degraus, (0.0, 0.3, 0.58))):
        a = surge(ts, t0 + dur * m, 0.45)
        if a < 0.01:
            continue
        x, y = 300 + 70 * j + 20 * (1 - a), 170 + 92 * j
        w = pilula(d, (x, y), rot, f1, ACENTO + (255,), (255, 255, 255), a, pad=(16, 10), anchor="lm")
        d.text((x + w + 20, y), txt, font=f2, fill=rgba(CLARO, a), anchor="lm")
    a = surge(ts, ini_frase(c, 1, 0.6), 0.5)
    if a > 0.01:
        y = 510 + 10 * (1 - a)
        d.rounded_rectangle(
            (250, y - 62, 1030, y + 62),
            20,
            fill=(14, 12, 10, int(205 * a)),
            outline=(255, 196, 150, int(150 * a)),
            width=2,
        )
        d.ellipse((282, y - 24, 330, y + 24), outline=rgba(ACENTO_CLARO, a), width=4)
        d.text((306, y + 1), "i", font=fonte("Bold", 30), fill=rgba(ACENTO_CLARO, a), anchor="mm")
        d.text(
            (356, y - 18),
            "É triagem: não substitui o laboratório.",
            font=fonte("SemiBold", 30),
            fill=rgba(CLARO, a),
            anchor="lm",
        )
        d.text(
            (356, y + 24),
            "Mostra onde coletar e o que confirmar.",
            font=fonte("Regular", 25),
            fill=rgba(AREIA, a),
            anchor="lm",
        )
    tela.alpha_composite(lay)
    faixas(tela)
    return tela


SELO_ESQUERDA = {"entrada"}  # o celular desta cena fica à direita


def cena_dolly_n(c, t):
    """O dolly-in do GIF, sem legenda (no MP4 a voz explica e a legenda cobriria o cartão)."""
    return cena_dolly(c, t, com_legenda=False)  # no MP4 a voz explica; a legenda cobriria o cartão ampliado


ROTEIRO_NARRADO = [  # (nome da cena em narracao_demo.CENAS, função, transição de chegada)
    ("gancho", cena_gancho, None),
    ("dor", cena_dor, "foco"),
    ("titulo", cena_titulo_n, "foco"),
    ("entrada", cena_entrada, None),
    ("dolly", cena_dolly_n, None),
    ("classificacao", cena_classificacao, "whip"),
    ("montecarlo", cena_montecarlo, "foco"),
    ("indices", cena_indices, "foco"),
    ("sensibilidade", cena_sensibilidade, "foco"),
    ("mapa", cena_mapa, "foco"),
    ("territorio", cena_territorio, "whip"),
    ("composicao", cena_composicao, "whip"),
    ("culturas", cena_culturas, "foco"),
    ("laudo", cena_laudo_paginas, "whip"),
    ("desktop", cena_desktop_n, "foco"),
    ("aparelhos", cena_aparelhos, "foco"),
    ("escola", cena_escola, "foco"),
    ("oferta", cena_oferta, "whip"),
    ("convite", cena_convite, "foco"),
    ("final", cena_final, "foco"),
]


def planejar(info):
    """Duração de cada cena (em quadros inteiros) a partir da fala, e o instante em que começa."""
    import narracao_demo as N  # pylint: disable=import-outside-toplevel  # só o MP4 narrado precisa (SciPy)
    plano, t, g = [], 0.0, 0
    for nome, fn, chegada in ROTEIRO_NARRADO:
        n = round(N.duracao_cena(info, nome, N.MINIMO, N.EXTRA.get(nome, 0.0)) * FPS)
        plano.append({"nome": nome, "fn": fn, "chegada": chegada, "n": n, "seg": n / FPS, "t0": t, "g0": g,
                      "frases": N.tempos(info, nome)})
        t += n / FPS
        g += n
    return plano, t


def quadro_narrado(c, plano, i, k):
    """Quadro k da cena i do plano narrado, com o selo "Na aula" quando a frase tem um."""
    p = plano[i]
    c.seg, c.frases = p["seg"], p["frases"]
    t = k / (p["n"] - 1)
    img = p["fn"](c, t)
    selo_aula(img, c, t * p["seg"], esquerda=p["nome"] in SELO_ESQUERDA)
    return img.convert("RGB")


_TRABALHO = {}


def _render_trecho(args):
    """Renderiza os quadros k0..k1-1 da cena i (com as transições) e grava os PNG."""
    i, k0, k1, pasta = args
    c, plano = _TRABALHO["c"], _TRABALHO["plano"]
    p = plano[i]
    prox = plano[i + 1] if i + 1 < len(plano) else None
    anterior = None
    for k in range(k0, k1):
        img = quadro_narrado(c, plano, i, k)
        if p["chegada"] == "whip" and k < 4:
            img = desfoque_movimento(img, (4 - k) * 70, -1)
        if prox and prox["chegada"] == "whip" and k >= p["n"] - 4:
            img = desfoque_movimento(img, (k - (p["n"] - 5)) * 70, -1)
        if p["chegada"] == "foco" and i > 0 and k < 6:
            if anterior is None:
                anterior = quadro_narrado(c, plano, i - 1, plano[i - 1]["n"] - 1)
            img = Image.blend(anterior.filter(ImageFilter.GaussianBlur(3 + 3 * k)), img, suave(k / 5))
        img.save(pathlib.Path(pasta) / f"n{p['g0'] + k:05d}.png")
    return k1 - k0


def mp4_narrado(c, pasta_voz, tmp, saida, processos=None):
    """MP4 longo e narrado: uma cena por função, trilha com ducking e crescendo, legendas embutidas."""
    import narracao_demo as N  # pylint: disable=import-outside-toplevel  # só o MP4 narrado precisa (SciPy)
    carregar_extras(c)
    info = json.loads((pasta_voz / "falas.json").read_text(encoding="utf-8"))
    plano, total = planejar(info)
    _TRABALHO.update(c=c, plano=plano)
    tarefas = [(i, k, min(k + 24, p["n"]), str(tmp)) for i, p in enumerate(plano) for k in range(0, p["n"], 24)]
    with mp.get_context("fork").Pool(processos or os.cpu_count()) as pool:
        feitos = 0
        for q in pool.imap_unordered(_render_trecho, tarefas):
            feitos += q
            if feitos % 480 < q:
                print(f"  {feitos} quadros", flush=True)
    ini = {p["nome"]: p for p in plano}
    inicios = {p["nome"]: p["t0"] for p in plano}
    cortes = [(p["t0"], "whoosh") for p in plano if p["chegada"] == "whip"]
    cortes += [(ini["titulo"]["t0"] + 0.5, "impacto"), (ini["final"]["t0"] + 0.2, "impacto"),
               (ini["oferta"]["t0"] + ini["oferta"]["frases"][1]["ini"] + 1.0, "impacto")]
    camadas = {
        "arpejo": [(ini["titulo"]["t0"], total + 1, 1.0)],
        "pulso": [(ini["entrada"]["t0"], ini["escola"]["t0"], 0.6), (ini["oferta"]["t0"], ini["convite"]["t0"], 1.0)],
        "brilho": [(ini["oferta"]["t0"], ini["final"]["t0"] + 3, 1.0)],
    }
    mix, cues = N.mixar(info, inicios, total, cortes, pasta_voz, camadas)
    srt = N.legendas_srt(cues, tmp / "legendas.srt")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(tmp / "n%05d.png"),
                    "-i", str(mix), "-i", str(srt), "-map", "0:v", "-map", "1:a", "-map", "2:s",
                    "-vf", "fps=24,format=yuv420p", "-c:v", "libx264", "-crf", "22", "-preset", "slow",
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "160k",
                    "-c:s", "mov_text", "-metadata:s:a:0", "language=por", "-metadata:s:s:0", "language=por",
                    "-movflags", "+faststart", str(saida)], check=True)
    shutil.copy(srt, saida.with_suffix(".srt"))
    return total


def main():
    """Lê as capturas, gera o GIF e, se pedido, o MP4 (simples ou narrado)."""
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--telas", type=pathlib.Path, required=True)
    ap.add_argument("--saida", type=pathlib.Path, default=RAIZ.parent / "docs" / "demo.gif")
    ap.add_argument("--mp4", type=pathlib.Path, help="também grava um MP4 (H.264) em alta qualidade")
    ap.add_argument("--narracao", type=pathlib.Path,
                    help="pasta gerada por ferramentas/narracao_demo.py: o MP4 sai narrado, com trilha e legendas")
    a = ap.parse_args()
    c = Cena(a.telas)
    tmp = pathlib.Path(tempfile.mkdtemp(prefix="demo_"))
    try:
        n_quadros = 0
        for i, q in enumerate(quadros(c)):
            if not a.narracao:
                q.save(tmp / f"q{i:04d}.png")
            q.resize(SAIDA_WH, Image.LANCZOS).save(tmp / f"g{i:04d}.png")
            n_quadros = i + 1
        a.saida.parent.mkdir(parents=True, exist_ok=True)
        filtro = ("split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];"
                  "[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(tmp / "g%04d.png"),
                        "-vf", filtro, "-loop", "0", str(a.saida)], check=True)
        print(f"{a.saida}: {n_quadros} quadros, {a.saida.stat().st_size / 1e6:.1f} MB")
        if a.mp4 and a.narracao:
            dur = mp4_narrado(c, a.narracao, tmp, a.mp4)
            print(
                f"{a.mp4}: narrado, {dur:.1f} s, {a.mp4.stat().st_size / 1e6:.1f} MB "
                f"(+ {a.mp4.with_suffix('.srt').name})"
            )
        elif a.mp4:
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", str(tmp / "q%04d.png"),
                            "-vf", "fps=24,format=yuv420p", "-c:v", "libx264", "-crf", "22", "-preset", "slow",
                            "-movflags", "+faststart", str(a.mp4)], check=True)
            print(f"{a.mp4}: {a.mp4.stat().st_size / 1e6:.1f} MB")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
