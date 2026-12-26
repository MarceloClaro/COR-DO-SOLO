"""Base do vídeo e do GIF de demonstração: medidas, cores do app, curvas, perspectiva, textos e cenário.

Usada por demo_graficos.py (infográficos) e gerar_demo.py (cenas com o app, montagem). Cada cena é uma função
f(c, t): `c` é a Cena (capturas, páginas do laudo e números do exemplo), com `c.seg` (duração em segundos) e `c.frases`
(início e fim de cada frase da narração), e `t` vai de 0 a 1 ao longo da cena. Devolve o quadro em RGBA.
"""
import functools
import json
import math
import pathlib
import re
import subprocess
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

RAIZ = pathlib.Path(__file__).resolve().parents[2]  # SOIL
sys.path.insert(0, str(RAIZ))                       # os infográficos usam o motor em Python (geomaker_solo)
W, H = 1280, 720            # resolução de trabalho, a mesma do MP4
BARRA = 34                  # faixas de cinema, em cima e embaixo
FONTES = pathlib.Path("/usr/share/fonts/opentype/inter")
AVISO = "Demonstração com dados de exemplo"

# cores do app (web/estilo.css) e as do vídeo, escolhidas para o fundo escuro
ACENTO = (176, 74, 28)
FUNDO_APP = (245, 241, 234)
CREME = (250, 247, 242)
TINTA = (42, 34, 29)
SUAVE = (106, 93, 83)
LINHA = (227, 219, 207)
VERDE = (47, 107, 58)
AMBAR = (138, 90, 0)
VERMELHO = (176, 68, 28)
AZUL = (45, 105, 160)
CLARO = (255, 250, 244)
AREIA = (236, 218, 198)
ACENTO_CLARO = (255, 196, 150)
VERDE_WHATS = (31, 168, 85)
ENDERECO = "marceloclaro.github.io/COR-DO-SOLO"  # página pública, com o app, o vídeo e o APK

TELA = (520, 1126)          # tela do aparelho em px da textura (390 x 844 px CSS)
ESTADO = 59                 # barra de estado do Android (44 px CSS), onde fica a câmera frontal
CSS = TELA[0] / 390         # px CSS para px da textura do aparelho


@functools.lru_cache(maxsize=None)
def fonte(peso, tam):
    """Fonte Inter (Display, se houver) no peso e tamanho pedidos; sem ela, a fonte padrão do Pillow."""
    for nome in (f"InterDisplay-{peso}.otf", f"Inter-{peso}.otf"):
        p = FONTES / nome
        if p.exists():
            return ImageFont.truetype(str(p), tam)
    return ImageFont.truetype("DejaVuSans-Bold.ttf" if peso in ("Bold", "SemiBold") else "DejaVuSans.ttf", tam)


# ------------------------------------------------------------------ curvas --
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


def surge(ts, t0, dur=0.45):
    """Progresso suavizado de algo que surge em t0 e leva dur segundos para aparecer."""
    return suave(entre(ts, t0, t0 + dur))


def some(ts, t1, dur=0.35):
    """Opacidade de algo que termina de sumir em t1."""
    return 1 - suave(entre(ts, t1 - dur, t1))


def ini_frase(c, i, padrao=None):
    """Início (s) da frase i da cena atual; sem ela, a fração `padrao` da cena."""
    if i < len(c.frases):
        return c.frases[i]["ini"]
    return (padrao if padrao is not None else 1.0) * c.seg


def fim_frase(c, i):
    """Fim (s) da frase i da cena atual; sem ela, o fim da cena."""
    return c.frases[i]["fim"] if i < len(c.frases) else c.seg


def na_frase(c, i, fracao):
    """Instante (s) em que a voz passa pela fração pedida da frase i."""
    return lerp(ini_frase(c, i), fim_frase(c, i), fracao)


# ------------------------------------------------------------- perspectiva --
def coeficientes(destino, origem):
    """Coeficientes de Image.PERSPECTIVE que levam a saída (destino) à textura (origem)."""
    A, B = [], []
    for (x, y), (X, Y) in zip(destino, origem):
        A += [[x, y, 1, 0, 0, 0, -X * x, -X * y], [0, 0, 0, x, y, 1, -Y * x, -Y * y]]
        B += [X, Y]
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()


def projetar(w, h, pose, pontos=None, f=1900.0):
    """Pontos (u, v) de um plano w x h girado em 3D, vistos por uma câmera de distância focal f; sem pontos, os cantos.

    A pose é (cx, cy, escala, rx, ry, rz): centro na tela, escala e giros em graus.
    """
    cx, cy, escala, *giros = pose
    rx, ry, rz = map(math.radians, giros)
    Rx = np.array([[1, 0, 0], [0, math.cos(rx), -math.sin(rx)], [0, math.sin(rx), math.cos(rx)]])
    Ry = np.array([[math.cos(ry), 0, math.sin(ry)], [0, 1, 0], [-math.sin(ry), 0, math.cos(ry)]])
    Rz = np.array([[math.cos(rz), -math.sin(rz), 0], [math.sin(rz), math.cos(rz), 0], [0, 0, 1]])
    R, saida = Rz @ Ry @ Rx, []
    for u, v in pontos or ((0, 0), (w, 0), (w, h), (0, h)):
        X, Y, Z = R @ np.array([(u - w / 2) * escala, (v - h / 2) * escala, 0.0])
        k = f / (f + Z)
        saida.append((cx + X * k, cy + Y * k))
    return saida


def _janela(cantos):
    """Retângulo inteiro da tela que contém os cantos (com 2 px de folga), ou None se ficar fora dela."""
    xs, ys = [p[0] for p in cantos], [p[1] for p in cantos]
    x0, y0 = max(0, math.floor(min(xs)) - 2), max(0, math.floor(min(ys)) - 2)
    x1, y1 = min(W, math.ceil(max(xs)) + 2), min(H, math.ceil(max(ys)) + 2)
    return (x0, y0, x1, y1) if x1 > x0 and y1 > y0 else None


def camada(tex, pose, recorte=None, mascara=None):
    """Textura posta em perspectiva numa tela W x H transparente.

    `recorte` (x0, y0, x1, y1), em px da textura e com frações, escolhe a parte mostrada sem cortar a imagem: a rolagem
    anda em frações de pixel e não treme. Com ele, `mascara` dá os cantos arredondados do recorte.
    """
    fora = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    escala = pose[2]
    if recorte is None:
        fator = min(1.0, escala * 1.25)
        if fator < 0.98:  # reduz antes (filtro de área) para o texto não serrilhar
            tex = tex.resize((max(1, round(tex.width * fator)), max(1, round(tex.height * fator))), Image.LANCZOS)
            pose = (pose[0], pose[1], escala / fator) + tuple(pose[3:])
        recorte = (0, 0, tex.width, tex.height)
    x0, y0, x1, y1 = recorte
    cantos = projetar(x1 - x0, y1 - y0, pose)
    caixa = _janela(cantos)
    if caixa is None:
        return fora
    local = [(x - caixa[0], y - caixa[1]) for x, y in cantos]
    tam = (caixa[2] - caixa[0], caixa[3] - caixa[1])
    parte = tex.transform(tam, Image.PERSPECTIVE, coeficientes(local, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]),
                          Image.BICUBIC, fillcolor=(0, 0, 0, 0) if tex.mode == "RGBA" else None)
    if mascara is not None:
        mw, mh = mascara.size
        alfa = mascara.transform(tam, Image.PERSPECTIVE, coeficientes(local, [(0, 0), (mw, 0), (mw, mh), (0, mh)]),
                                 Image.BICUBIC, fillcolor=0)
        parte = parte.convert("RGBA")
        parte.putalpha(alfa)
    fora.paste(parte, caixa[:2])
    return fora


def com_sombra(tela, lay, raio=28, desvio=(18, 30), forca=0.55, desfoque=0.0):
    """Compõe a camada sobre a tela com sombra projetada desfocada (e desfoque opcional da própria camada)."""
    if desfoque > 0.3:
        lay = lay.filter(ImageFilter.GaussianBlur(desfoque))
    caixa = lay.getbbox()
    if caixa is None:
        return
    folga, (dx, dy) = 3 * raio, desvio
    x0, y0, x1, y1 = caixa[0] - folga, caixa[1] - folga, caixa[2] + folga, caixa[3] + folga
    a = lay.getchannel("A").crop((x0, y0, x1, y1)).filter(ImageFilter.GaussianBlur(raio))
    sombra = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    preto = Image.new("RGBA", a.size, (0, 0, 0, 0))
    preto.putalpha(a.point(lambda v: int(v * forca)))
    sombra.paste(preto, (x0 + dx, y0 + dy))
    tela.alpha_composite(sombra)
    tela.alpha_composite(lay)


@functools.lru_cache(maxsize=64)
def mascara_redonda(w, h, raio):
    """Máscara (L) de um retângulo w x h com os cantos arredondados e 2 px vazios em volta (borda lisa ao girar)."""
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle((2, 2, w - 3, h - 3), raio, fill=255)
    return m


def arredondar(img, raio):
    """Cópia RGBA da imagem com os cantos arredondados no raio dado."""
    out = img.convert("RGBA")
    out.putalpha(ImageChops.multiply(out.getchannel("A"), mascara_redonda(img.width, img.height, raio)))
    return out


def borrar_lado(img, alcance):
    """Desfoque de movimento na horizontal (whip-pan), com `alcance` em px."""
    return img.filter(ImageFilter.BoxBlur((alcance / 2, 0))) if alcance >= 2 else img


# ----------------------------------------------------------------- cenário --
# páginas do laudo mostradas no vídeo: nome do arquivo, legenda e o texto que só a página certa traz
PAGINAS = (("capa", "Capa", "LAUDO DE TRIAGEM DE SOLO"), ("sumario", "Sumário", "SUMÁRIO"),
           ("cor", "Cor do solo", "Grupos de cor da área analisada"), ("camadas", "Camadas públicas", "Unidades de"),
           ("relevo", "Relevo", "Relevo no entorno do ponto"), ("agua", "Água no solo", "Balanço hídrico na zona"),
           ("sintese", "Mapa síntese", "Mapa síntese da parcela"),
           ("integrada", "Análise integrada", "Resumo da análise"),
           ("memorial", "Memorial de cálculo", "Contas deste laudo refeitas"))


def _poppler(programa, *args):
    """Saída em texto de um programa do poppler."""
    return subprocess.run([programa, *(str(a) for a in args)], check=True, capture_output=True, text=True).stdout


def _nota_da_fonte(pdf, n, destino):
    """Grava ampliadas as linhas "Fonte: …" da página n; devolve o lugar delas na folha (x0, y0, x1, y1, em frações)."""
    xml = _poppler("pdftotext", "-bbox-layout", "-f", n, "-l", n, pdf, "-")
    larg, alt = (float(v) for v in re.search(r'<page width="([\d.]+)" height="([\d.]+)"', xml).groups())
    linhas = re.findall(r'<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">'
                        r'\s*<word[^>]*>([^<]+)<', xml)
    ini = next(i for i, linha in enumerate(linhas) if linha[4] == "Fonte:")
    fim = next(i for i, linha in enumerate(linhas) if i > ini and linha[4] == "Nota")
    x0, y0, x1, y1 = zip(*[[float(v) for v in linha[:4]] for linha in linhas[ini:fim]])
    caixa = (min(x0) - 8, min(y0) - 7, max(x1) + 8, min(max(y1) + 7, float(linhas[fim][1]) - 1))
    x, y, w, h = (round(v * 300 / 72) for v in (caixa[0], caixa[1], caixa[2] - caixa[0], caixa[3] - caixa[1]))
    _poppler("pdftoppm", "-r", 300, "-png", "-singlefile", "-f", n, "-l", n, "-x", x, "-y", y, "-W", w, "-H", h,
             pdf, destino)
    return caixa[0] / larg, caixa[1] / alt, caixa[2] / larg, caixa[3] / alt


def paginas_do_laudo(telas):
    """Páginas do laudo que o vídeo mostra (laudo_<nome>.png), achadas pelo texto; o número delas e a fonte."""
    pdf, indice = telas / "laudo.pdf", telas / "laudo.json"
    if not indice.exists() or indice.stat().st_mtime < pdf.stat().st_mtime:
        paginas, achadas = _poppler("pdftotext", "-layout", pdf, "-").split("\f"), {}
        for nome, _, marca in PAGINAS:
            n = next(i for i, p in enumerate(paginas, 1) if marca in p and (nome == "sumario" or "SUMÁRIO" not in p))
            _poppler("pdftoppm", "-r", 130, "-png", "-singlefile", "-f", n, "-l", n, pdf, telas / f"laudo_{nome}")
            achadas[nome] = n
        fonte_do_mapa = _nota_da_fonte(pdf, achadas["sintese"], telas / "laudo_fonte")
        indice.write_text(json.dumps({"paginas": achadas, "fonte": fonte_do_mapa}), encoding="utf-8")
    return json.loads(indice.read_text(encoding="utf-8"))


class Cena:
    """Recursos do vídeo: fundo de solo, capturas do app, páginas do laudo, números do exemplo, ícone e versão."""

    def __init__(self, telas):
        self.pasta = telas
        solo = Image.open(RAIZ.parent / "imagens" / "solo3.jpg").convert("RGB")
        sw, sh = solo.size
        self.solo = solo.crop((int(sw * 0.24), int(sh * 0.22), int(sw * 0.84), int(sh * 0.86))).resize(
            (850, 590), Image.LANCZOS)
        y, x = np.mgrid[0:H, 0:W]
        d = np.sqrt(((x - W / 2) / (W / 2)) ** 2 + ((y - H / 2) / (H / 2)) ** 2)
        self.vinheta = np.clip(1.06 - 0.36 * d ** 2, 0.45, 1.0)[..., None].astype(np.float32)
        # grão fino e parado: sem ele, o fundo desfocado vira degraus de cor no vídeo comprimido
        self.grao = np.random.default_rng(3).normal(0, 1.1, (H, W, 1)).astype(np.float32)
        self._fundos = {}

        self.pos = json.loads((telas / "posicoes.json").read_text(encoding="utf-8"))
        fatias = [Image.open(telas / nome).convert("RGB") for nome in self.pos["fatias"]]
        self.k2 = fatias[0].width / self.pos["largura"]    # px da captura por px CSS
        self.pagina = Image.new("RGB", (fatias[0].width, sum(f.height for f in fatias)))
        topo = 0
        for f in fatias:
            self.pagina.paste(f, (0, topo))
            topo += f.height
        self.reduzida = self.pagina.resize((TELA[0], round(self.pagina.height * TELA[0] / self.pagina.width)),
                                           Image.LANCZOS)
        self.cab = round(self.pos["topo"] * CSS)
        self.barra = self._na_largura(telas / "web_barra.png")
        self.telas = {p.stem[4:]: self.com_estado(self._na_largura(p)) for p in telas.glob("web_*.png")
                      if p.stem != "web_barra" and not p.stem.startswith("web_pagina")}
        self.desk = {p.stem[4:]: Image.open(p).convert("RGB") for p in telas.glob("nav_*.png")}
        self.linhas_desk = json.loads((telas / "nav.json").read_text(encoding="utf-8"))
        indice = paginas_do_laudo(telas)
        self.numeros = indice["paginas"]
        self.laudo = {nome: arredondar(Image.open(telas / f"laudo_{nome}.png"), 10) for nome in self.numeros}
        self.laudo_fonte = arredondar(Image.open(telas / "laudo_fonte.png"), 16), indice["fonte"]
        self.mapas = {m["chave"]: (m["titulo"], Image.open(telas / f"mapa_{m['chave']}.jpg").convert("RGB"))
                      for m in self.pos["mapas"]}
        self.exemplo = json.loads((telas / "exemplo.json").read_text(encoding="utf-8"))
        self.icone = Image.open(RAIZ / "web" / "icone.png").convert("RGBA")
        self.versao = json.loads((RAIZ / "dados" / "autor.json").read_text(encoding="utf-8"))["versao"]
        self.moldura = self._moldura()
        self.seg, self.frases = 1.0, []

    @staticmethod
    def _na_largura(arq):
        img = Image.open(arq).convert("RGB")
        return img.resize((TELA[0], round(img.height * TELA[0] / img.width)), Image.LANCZOS)

    def achar(self, texto, secao=None, depois=0):
        """Caixa (x, y, largura, altura), em px CSS da página, do primeiro texto que começa assim (na seção pedida)."""
        s = self.pos["secoes"][secao] if secao else {"y": 0, "h": self.pos["altura"]}
        for x, y, w, h, achado in self.pos["textos"]:
            if achado.startswith(texto) and max(s["y"], depois) <= y < s["y"] + s["h"]:
                return x, y, w, h
        raise KeyError(f"{texto!r} não está na página ({secao})")

    # fundo parado nas cenas de interface: o GIF só regrava a área que muda e fica leve
    def fundo(self, zoom=1.0, px=0.0, py=0.0, desfoque=18.0, brilho=0.6):
        """Fundo de solo com profundidade de campo e, onde a câmera anda, aproximação e paralaxe."""
        chave = tuple(round(v, 4) for v in (zoom, px, py, desfoque, brilho))
        if chave not in self._fundos:
            if len(self._fundos) > 4:
                self._fundos.clear()
            self._fundos[chave] = self._fundo(*chave)
        return self._fundos[chave].copy()

    def _fundo(self, zoom, px, py, desfoque, brilho):
        sw, sh = self.solo.size
        cw, ch = W / zoom * 0.625, H / zoom * 0.625
        x0, y0 = sw / 2 + px / 2 - cw / 2, sh / 2 + py / 2 - ch / 2
        w, h = W // 2, H // 2
        img = self.solo.transform((w, h), Image.AFFINE, (cw / w, 0, x0, 0, ch / h, y0), Image.BICUBIC)
        if desfoque > 0.3:
            img = img.filter(ImageFilter.GaussianBlur(desfoque / 2))
        a = np.asarray(img.resize((W, H), Image.BICUBIC), np.float32) * brilho
        a *= np.array([1.05, 0.97, 0.89], np.float32)  # gradação quente
        return Image.fromarray(np.clip(a * self.vinheta + self.grao, 0, 255).astype(np.uint8)).convert("RGBA")

    @staticmethod
    def com_estado(tela):
        """Tela do aparelho com a barra de estado (hora, sinal e bateria) na cor do topo da captura."""
        cor = tela.getpixel((6, 6))
        tinta = (245, 240, 234) if sum(cor) < 330 else TINTA
        out = Image.new("RGB", TELA, cor)
        out.paste(tela, (0, ESTADO))
        d = ImageDraw.Draw(out)
        d.text((52, ESTADO / 2 + 3), "10:00", font=fonte("SemiBold", 22), fill=tinta, anchor="lm")
        for i in range(4):  # sinal
            d.rounded_rectangle((414 + 8 * i, 34 - 4 * i, 418 + 8 * i, 42), 1, fill=tinta)
        d.rounded_rectangle((452, 25, 482, 41), 4, outline=tinta, width=2)
        d.rounded_rectangle((455, 28, 474, 38), 2, fill=tinta)
        return out

    def tela_celular(self, rolagem):
        """A página do app rolada (px CSS), com o cabeçalho fixo e a barra do resultado, como no aparelho."""
        util = TELA[1] - ESTADO
        y = max(0, min(round(rolagem * CSS), self.reduzida.height - util))
        tela = Image.new("RGB", (TELA[0], util))
        tela.paste(self.reduzida.crop((0, self.cab + y, TELA[0], util + y)), (0, self.cab))
        tela.paste(self.reduzida.crop((0, 0, TELA[0], self.cab)), (0, 0))
        if self.pos["campos"]["resultado"]["y"] * CSS - y + self.barra.height < util:
            tela.paste(self.barra, (0, util - self.barra.height))
        return self.com_estado(tela)

    @staticmethod
    def _moldura():
        """Corpo do aparelho, desenhado uma vez: a tela entra por cima e a câmera frontal por último."""
        corpo = Image.new("RGBA", (TELA[0] + 40, TELA[1] + 40), (0, 0, 0, 0))
        ImageDraw.Draw(corpo).rounded_rectangle((2, 2, corpo.width - 3, corpo.height - 3), 76, fill=(16, 16, 18, 255),
                                                outline=(88, 88, 94, 255), width=3)
        return corpo

    def celular(self, tela):
        """Moldura do aparelho em volta da tela."""
        corpo = self.moldura.copy()
        corpo.alpha_composite(arredondar(tela, 58), (20, 20))
        meio, y = corpo.width / 2, 20 + ESTADO / 2 + 2
        ImageDraw.Draw(corpo).ellipse((meio - 13, y - 13, meio + 13, y + 13), fill=(5, 5, 6, 255))
        return corpo

    @staticmethod
    def navegador(conteudo):
        """Janela de navegador, com o endereço público do aplicativo à esquerda (o selo "Na aula" fica à direita)."""
        barra = 72
        jan = Image.new("RGBA", (conteudo.width, conteudo.height + barra), (36, 33, 31, 255))
        d = ImageDraw.Draw(jan)
        for i, cor in enumerate(((237, 106, 94), (245, 191, 79), (98, 197, 84))):
            d.ellipse((30 + 38 * i, 25, 52 + 38 * i, 47), fill=cor)
        d.rounded_rectangle((164, 14, 820, 58), 22, fill=(58, 54, 51, 255))
        d.text((190, 36), ENDERECO + "/app", font=fonte("Medium", 27), fill=(232, 226, 219), anchor="lm")
        jan.paste(conteudo, (0, barra))
        return arredondar(jan, 26)


# ------------------------------------------------------------------ textos --
def camada_texto():
    """Camada transparente do tamanho do quadro e o ImageDraw para desenhar nela."""
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return lay, ImageDraw.Draw(lay)


def com_alfa(lay, a):
    """A própria camada com a opacidade multiplicada por a (inalterada se a ≈ 1)."""
    if a < 0.999:
        lay.putalpha(lay.getchannel("A").point(lambda v: int(v * max(a, 0.0))))
    return lay


def rgba(cor, a):
    """Cor com a opacidade multiplicada por a (0 a 1), como tupla RGBA de inteiros."""
    return tuple(cor[:3]) + (int(255 * max(0.0, min(1.0, a)) * (cor[3] / 255 if len(cor) > 3 else 1)),)


def faixas(tela, abertura=1.0, aviso=True):
    """Faixas pretas de cinema; com abertura < 1 elas fecham sobre o quadro. A de baixo traz o aviso do exemplo."""
    h = int(BARRA + (H / 2 - BARRA) * (1 - abertura))
    d = ImageDraw.Draw(tela)
    d.rectangle((0, 0, W, h), fill=(0, 0, 0, 255))
    d.rectangle((0, H - h, W, H), fill=(0, 0, 0, 255))
    if aviso and abertura > 0.98:
        d.text((W - 28, H - BARRA / 2), AVISO, font=fonte("Regular", 15), fill=(176, 164, 152, 255), anchor="rm")


def legenda(tela, texto, a, sub=None, x0=58, cima=False):
    """Legenda no terço de baixo (ou de cima), que desliza e aparece com a opacidade a."""
    if a <= 0.01:
        return
    lay, d = camada_texto()
    f1, f2 = fonte("SemiBold", 30), fonte("Regular", 21)
    x = x0 - 30 * (1 - a)
    y = BARRA + 34 if cima else H - BARRA - (112 if sub else 84)
    w1 = d.textlength(texto, font=f1)
    w2 = d.textlength(sub, font=f2) if sub else 0
    baixo = y + (78 if sub else 48)
    d.rounded_rectangle((x - 18, y - 14, x + max(w1, w2) + 22, baixo), 16, fill=(14, 12, 10, 195))
    d.rectangle((x - 18, y - 14, x - 12, baixo), fill=ACENTO + (255,))
    d.text((x, y), texto, font=f1, fill=CLARO + (255,))
    if sub:
        d.text((x, y + 42), sub, font=f2, fill=(232, 221, 208, 255))
    tela.alpha_composite(com_alfa(lay, a))


def texto_centro(tela, texto, y, f, cor, alfa=1.0, dy=0.0, espac=0):
    """Texto centralizado na linha y, com opacidade, deslocamento vertical e espaçamento opcional entre letras."""
    if alfa <= 0.01:
        return
    lay, d = camada_texto()
    if espac:
        x = (W - sum(d.textlength(ch, font=f) for ch in texto) - espac * (len(texto) - 1)) / 2
        for ch in texto:
            d.text((x, y + dy), ch, font=f, fill=cor, anchor="lm")
            x += d.textlength(ch, font=f) + espac
    else:
        d.text((W / 2, y + dy), texto, font=f, fill=cor, anchor="mm")
    tela.alpha_composite(com_alfa(lay, alfa))


@functools.lru_cache(maxsize=512)
def _forma(w, h, raio):
    """Máscara de bordas lisas de um retângulo arredondado."""
    m = Image.new("L", (4 * w, 4 * h), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, 4 * w - 1, 4 * h - 1), 4 * raio, fill=255)
    return m.resize((w, h), Image.LANCZOS)


def forma(d, caixa, cor, a=1.0, raio=None):
    """Retângulo arredondado de bordas lisas; sem raio, vira pílula ou disco."""
    x0, y0, x1, y1 = (round(v) for v in caixa)
    w, h = x1 - x0, y1 - y0
    if a > 0.01 and w > 0 and h > 0:
        d.bitmap((x0, y0), _forma(w, h, min(w, h) / 2 if raio is None else raio), fill=rgba(cor, a))


def pilula(d, xy, texto, f, cores, a=1.0, pad=(20, 10), anchor="mm"):
    """Rótulo em pílula; devolve a largura.

    `cores` é (fundo, texto); `xy`, o centro (mm) ou o meio da borda esquerda (lm).
    """
    w = d.textlength(texto, font=f)
    if a <= 0.01:
        return w + 2 * pad[0]
    alt = f.size + 2 * pad[1]
    x, y = xy
    x0 = x - (w / 2 + pad[0]) if anchor == "mm" else x
    forma(d, (x0, y - alt / 2, x0 + w + 2 * pad[0], y + alt / 2), cores[0], a)
    d.text((x0 + pad[0] + w / 2, y), texto, font=f, fill=rgba(cores[1], a), anchor="mm")
    return w + 2 * pad[0]


def quebrar(d, texto, f, largura):
    """Linhas do texto que cabem na largura."""
    linhas, atual = [], ""
    for p in texto.split():
        novo = f"{atual} {p}".strip()
        if atual and d.textlength(novo, font=f) > largura:
            linhas.append(atual)
            atual = p
        else:
            atual = novo
    return linhas + [atual] if atual else linhas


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
    w1, w2 = d.textlength("NA AULA", font=f1), d.textlength(fr["aula"], font=f2)
    larg = w1 + w2 + 66
    x0 = 40 if esquerda else W - 40 - larg
    y0 = BARRA + 14 - 10 * (1 - a)
    meio = y0 + 22
    d.rounded_rectangle((x0, y0, x0 + larg, y0 + 44), 22, fill=(14, 12, 10, 225))
    d.rounded_rectangle((x0 + 6, y0 + 6, x0 + 30 + w1, y0 + 38), 16, fill=ACENTO + (255,))
    d.text((x0 + 18 + w1 / 2, meio), "NA AULA", font=f1, fill=(255, 255, 255, 255), anchor="mm")
    d.text((x0 + 44 + w1, meio), fr["aula"], font=f2, fill=(255, 244, 232, 255), anchor="lm")
    tela.alpha_composite(com_alfa(lay, a))


def aproximar(img, z):
    """Aproximação lenta da câmera sobre um quadro pronto (as faixas de cinema são redesenhadas)."""
    if z <= 1.0001:
        return img
    cw, ch = W / z, H / z
    out = img.transform((W, H), Image.AFFINE, (cw / W, 0, (W - cw) / 2, 0, ch / H, (H - ch) / 2), Image.BICUBIC)
    faixas(out)
    return out


def escurecer(tela, a):
    """A tela misturada com o preto na fração a (0 a 1)."""
    return Image.blend(tela, Image.new("RGBA", (W, H), (0, 0, 0, 255)), a) if a > 0 else tela
