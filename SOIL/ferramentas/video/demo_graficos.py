"""Infográficos do vídeo de demonstração: a luz e a folha branca, o acerto, as simulações, a água, o imóvel, os
cruzamentos e as contas.

Todo número vem dos dados do app (pasta dados/) ou do exemplo gravado com o laudo (exemplo.json). As simulações da
cor são as do próprio motor, repetidas com a mesma semente, e a irrigação refaz a conta de agua.js dia a dia;
tests/test_demo.py confere as duas com o que o app calculou. Só a cena da folha branca traz uma ilustração (a mesma
amostra em três luzes), e a tela diz isso.
"""
import functools
import json
import math
from unittest import mock

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from demo_base import (ACENTO, AMBAR, AZUL, BARRA, CLARO, CREME, H, LINHA, RAIZ, SUAVE, TINTA, VERDE, VERMELHO, W,
                       arredondar, camada, camada_texto, com_alfa, com_sombra, entre, faixas, fonte, ini_frase, lerp,
                       mascara_redonda, na_frase, quebrar, rgba, selo_aula, some, suave, surge)

CAIXA = (60, 104, W - 60, H - BARRA - 22)             # cartão das cenas de infográfico
SERIES = (ACENTO, AZUL, (31, 158, 137))               # três classes, distinguíveis também por quem não vê bem as cores
NEUTRO = (150, 140, 130)
TRILHO = (236, 229, 218)
FONES = {"cx": 226, "cy": H / 2 + 4, "escala": 0.5}   # celular à esquerda


def dados(nome):
    """Um arquivo da pasta dados/ do app."""
    return _dados(nome)


@functools.lru_cache(maxsize=None)
def _dados(nome):
    return json.loads((RAIZ / "dados" / f"{nome}.json").read_text(encoding="utf-8"))


def br(v, casas=0):
    """Número com vírgula decimal e ponto de milhar."""
    return f"{v:,.{casas}f}".replace(",", " ").replace(".", ",").replace(" ", ".")


# ------------------------------------------------------------------ cartão --
@functools.lru_cache(maxsize=16)
def _sombra(w, h, raio, desfoque, forca):
    folga = 3 * desfoque
    m = Image.new("L", (w + 2 * folga, h + 2 * folga), 0)
    m.paste(mascara_redonda(w, h, raio), (folga, folga))
    preto = Image.new("RGBA", m.size, (0, 0, 0, 0))
    preto.putalpha(m.filter(ImageFilter.GaussianBlur(desfoque)).point(lambda v: int(v * forca)))
    return preto, folga


def por_cima(tela, img, x, y):
    """alpha_composite que aceita posição fora do quadro."""
    x, y = round(x), round(y)
    corte = img.crop((max(0, -x), max(0, -y), min(img.width, W - x), min(img.height, H - y)))
    if corte.width > 0 and corte.height > 0:
        tela.alpha_composite(corte, (max(0, x), max(0, y)))


class Painel:
    """Cartão claro desenhado no dobro do tamanho e reduzido no fim: texto, círculos e linhas saem lisos."""

    def __init__(self, caixa=CAIXA, cor=CREME, raio=24):
        self.x, self.y = caixa[:2]
        self.w, self.h = round(caixa[2] - caixa[0]), round(caixa[3] - caixa[1])
        self.cor, self.raio = cor, raio
        self.img = Image.new("RGB", (2 * self.w, 2 * self.h), cor)
        self.d = ImageDraw.Draw(self.img, "RGBA")

    def medir(self, s, peso, tam):
        """Largura do texto, na escala do quadro."""
        return self.d.textlength(s, font=fonte(peso, 2 * tam)) / 2

    def texto(self, xy, s, peso, tam, cor=TINTA, a=1.0, ancora="lm", fundo=None):
        """Texto; a opacidade a mistura a cor da letra com a do fundo."""
        if a <= 0.01:
            return
        base = fundo or self.cor
        tinta = tuple(round(lerp(b, c, min(a, 1.0))) for b, c in zip(base, cor))
        self.d.text((2 * xy[0], 2 * xy[1]), s, font=fonte(peso, 2 * tam), fill=tinta, anchor=ancora)

    def paragrafo(self, xy, s, peso, tam, largura, cor=SUAVE, a=1.0, passo=1.35):
        """Texto quebrado na largura; devolve o y depois da última linha."""
        x, y = xy
        for lin in quebrar(self.d, s, fonte(peso, 2 * tam), 2 * largura):
            self.texto((x, y), lin, peso, tam, cor, a)
            y += tam * passo
        return y

    def ret(self, caixa, cor, a=1.0, raio=0, contorno=None, traco=1.5):
        """Retângulo, com cantos e contorno opcionais."""
        x0, y0, x1, y1 = (2 * v for v in caixa)
        if a <= 0.01 or x1 - x0 < 1 or y1 - y0 < 1:
            return
        self.d.rounded_rectangle((x0, y0, x1 - 1, y1 - 1), min(2 * raio, (x1 - x0) / 2, (y1 - y0) / 2),
                                 fill=rgba(cor, a) if cor else None, outline=rgba(contorno, a) if contorno else None,
                                 width=round(2 * traco))

    def linha(self, pontos, cor, a=1.0, traco=2.0):
        """Linha contínua pelos pontos."""
        if a > 0.01 and len(pontos) > 1:
            self.d.line([(2 * x, 2 * y) for x, y in pontos], fill=rgba(cor, a), width=max(1, round(2 * traco)),
                        joint="curve")

    def tracejada(self, x0, x1, y, cor, a=1.0, traco=2.0, passo=(10, 7)):
        """Linha horizontal tracejada de x0 a x1."""
        x = x0
        while x < x1:
            self.linha([(x, y), (min(x + passo[0], x1), y)], cor, a, traco)
            x += sum(passo)

    def bola(self, xy, r, cor, a=1.0, contorno=None, traco=1.5):
        """Círculo de raio r."""
        x, y = xy
        if a > 0.01 and r > 0.2:
            self.d.ellipse((2 * (x - r), 2 * (y - r), 2 * (x + r), 2 * (y + r)), fill=rgba(cor, a) if cor else None,
                           outline=rgba(contorno, a) if contorno else None, width=round(2 * traco))

    def area(self, pontos, cor, a=1.0):
        """Polígono cheio."""
        if a > 0.01 and len(pontos) > 2:
            self.d.polygon([(2 * x, 2 * y) for x, y in pontos], fill=rgba(cor, a))

    def figura(self, img, xy, a=1.0):
        """Cola uma imagem já no dobro do tamanho, com a opacidade a."""
        pos = (round(2 * xy[0]), round(2 * xy[1]))
        if a > 0.01:
            masc = img.getchannel("A") if img.mode == "RGBA" else Image.new("L", img.size, 255)
            self.img.paste(img.convert("RGB"), pos, masc.point(lambda v: int(v * a)) if a < 0.999 else masc)

    def etiqueta(self, xy, s, tam, cores, a=1.0, ancora="lm", pad=(12, 7)):
        """Texto em pílula; cores é (fundo, texto). Devolve a largura."""
        w, alt = self.medir(s, "SemiBold", tam) + 2 * pad[0], tam + 2 * pad[1]
        x = xy[0] - (w / 2 if ancora == "mm" else w if ancora == "rm" else 0)
        self.ret((x, xy[1] - alt / 2, x + w, xy[1] + alt / 2), cores[0], a, raio=alt / 2)
        self.texto((x + w / 2, xy[1]), s, "SemiBold", tam, cores[1], a, "mm", fundo=cores[0])
        return w

    def certo(self, xy, r, cor, a=1.0):
        """Sinal de "confere" num círculo."""
        x, y = xy
        self.bola(xy, r, cor, a)
        self.linha([(x - 0.42 * r, y + 0.04 * r), (x - 0.1 * r, y + 0.36 * r), (x + 0.44 * r, y - 0.32 * r)],
                   (255, 255, 255), a, 0.2 * r)

    def compor(self, tela, a=1.0, dy=0.0):
        """Reduz o cartão e o coloca na tela, com sombra."""
        if a <= 0.01:
            return
        final = self.img.reduce(2).convert("RGBA")
        final.putalpha(mascara_redonda(self.w, self.h, self.raio))
        sombra, folga = _sombra(self.w, self.h, self.raio, 26, 0.55)
        por_cima(tela, com_alfa(sombra.copy(), a), self.x - folga + 6, self.y + dy - folga + 18)
        por_cima(tela, com_alfa(final, a), self.x, self.y + dy)


def cabecalho(tela, c, ts, titulo):
    """Título da cena, no alto à esquerda; o selo "Na aula" fica no alto à direita."""
    a = surge(ts, 0.1, 0.5) * some(ts, c.seg)
    if a > 0.01:
        lay, d = camada_texto()
        x, y = 60 - 14 * (1 - a), 70
        d.rounded_rectangle((x, y - 16, x + 6, y + 16), 3, fill=ACENTO + (255,))
        d.text((x + 20, y), titulo, font=fonte("SemiBold", 32), fill=CLARO + (255,), anchor="lm")
        tela.alpha_composite(com_alfa(lay, a))


def _cena(c, t, titulo, painel, desenhar):
    """Fundo, cabeçalho, cartão e selo: o que as cenas de infográfico têm em comum."""
    ts = t * c.seg
    tela = c.fundo(zoom=1.12, px=20, py=0, desfoque=24, brilho=0.5)
    cabecalho(tela, c, ts, titulo)
    a = surge(ts, 0.0, 0.5)
    desenhar(painel, ts)
    painel.compor(tela, a, 22 * (1 - a))
    selo_aula(tela, c, ts)
    faixas(tela)
    return tela


# --------------------------------------------------- a luz e a folha branca --
LUZES = (("Na sombra", (0.62, 0.78, 1.04)), ("Com lâmpada", (1.16, 0.90, 0.58)), ("No sol", (1.24, 1.12, 0.94)))


def _linear(a):
    a = np.asarray(a, np.float32) / 255
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def _codificar(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, 12.92 * a, 1.055 * a ** (1 / 2.4) - 0.055) * 255


@functools.lru_cache(maxsize=1)
def _cena_na_folha(lado, ganhos):
    """A amostra do exemplo, com a cor já corrigida, sobre a folha branca (RGB linear)."""
    foto = Image.open(RAIZ.parent / "imagens" / "solo3.jpg").convert("RGB")
    foto.thumbnail((2080, 1560))
    solo = _linear(foto.crop((640, 480, 1600, 1440)).resize((lado, lado), Image.LANCZOS)) * np.array(ganhos, np.float32)
    y, x = np.mgrid[0:lado, 0:lado].astype(np.float32) / lado - 0.5
    r = np.sqrt(x ** 2 + y ** 2)
    folha = np.array([0.865, 0.877, 0.908], np.float32) * (1 - 0.05 * (x + y + 1)[..., None])  # cor conhecida da folha
    sombra = 0.45 * np.clip(1 - np.abs(np.sqrt((x - 0.012) ** 2 + (y - 0.02) ** 2) - 0.355) / 0.05, 0, 1) ** 2
    masc = np.clip((0.355 - r) * lado / 1.5 + 0.5, 0, 1)[..., None]
    return folha * (1 - sombra[..., None]) * (1 - masc) + solo * masc


@functools.lru_cache(maxsize=4)
def _na_luz(lado, ganhos, luz):
    vista = _codificar(_cena_na_folha(lado, ganhos) * np.array(luz, np.float32))
    return Image.fromarray((vista + 0.5).astype(np.uint8))


@functools.lru_cache(maxsize=8)
def notacao(rgb, luz=(1.0, 1.0, 1.0)):
    """Notação de Munsell que o motor do app dá à cor do solo vista na luz pedida, sem correção."""
    from geomaker_solo import cor  # pylint: disable=import-outside-toplevel  # o motor só entra em duas cenas
    vista = _codificar(_linear(rgb) * np.array(luz, np.float32)).astype(float)
    return cor.munsell_de_lab(cor.rgb_para_lab(vista))["notacao"].replace(".", ",")


def cena_folha(c, t):
    """A mesma amostra em três luzes; a folha branca, de cor conhecida, leva as três fotos à mesma cor."""
    ts, erro = t * c.seg, dados("calibracao")["erro"]
    tela = c.fundo(zoom=1.12, px=20, py=0, desfoque=24, brilho=0.5)
    cabecalho(tela, c, ts, "A luz e a folha branca")
    y0 = c.pos["secoes"]["folha"]["y"] - c.pos["topo"] - 12
    fone = c.celular(c.tela_celular(lerp(y0, y0 + 250, suave(entre(ts, ini_frase(c, 1), na_frase(c, 1, 0.5))))))
    e = surge(ts, 0.0, 0.8)
    com_sombra(tela, camada(fone, (lerp(-160, FONES["cx"], e), FONES["cy"] + 16, 0.475, 3, lerp(26, 10, e), -1)))

    p, lado, ganhos = Painel((436, CAIXA[1], CAIXA[2], CAIXA[3])), 220, tuple(c.exemplo["entrada"]["ganhos"])
    solo = tuple(c.exemplo["grupos"][0]["rgb"])
    corrige = suave(entre(ts, na_frase(c, 1, 0.52), na_frase(c, 1, 0.86)))
    certa = _na_luz(2 * lado, ganhos, (1.0, 1.0, 1.0))
    aviso = surge(ts, na_frase(c, 1, 0.12), 0.4) * (1 - surge(ts, ini_frase(c, 2) - 0.45, 0.35))
    for i, (nome, luz) in enumerate(LUZES):
        a = surge(ts, na_frase(c, 0, 0.12 + 0.27 * i), 0.45)
        if a < 0.01:
            continue
        x, y = 36 + i * (lado + 24), 34 + 10 * (1 - a)
        foto = Image.blend(_na_luz(2 * lado, ganhos, luz), certa, corrige)
        p.figura(arredondar(foto, 28), (x, y), a)
        p.ret((x, y, x + lado, y + lado), None, a, 14, LINHA, 1.2)
        p.ret((x, y, x + lado, y + lado), None, aviso * a, 14, ACENTO, 3)
        p.texto((x + lado / 2, y + lado + 24), nome, "SemiBold", 21, a=a, ancora="mm")
        lida = notacao(solo) if corrige > 0.5 else notacao(solo, luz)
        p.texto((x + lado / 2, y + lado + 52), lida, "Medium", 20, SUAVE, a * abs(2 * corrige - 1), "mm")
    p.texto((p.w / 2, 340), "Ilustração: a mesma amostra em três luzes e a notação Munsell de cada foto.", "Regular",
            17, SUAVE, surge(ts, 0.8), "mm")
    p.texto((p.w / 2, 420), "A cor da folha é conhecida", "SemiBold", 28, a=aviso, ancora="mm")
    p.texto((p.w / 2, 460), "O aplicativo ajusta a foto até a folha ficar certa, e o solo vem junto.", "Medium", 20,
            SUAVE, surge(ts, na_frase(c, 1, 0.5), 0.4) * aviso, "mm")

    a = surge(ts, ini_frase(c, 2) - 0.1, 0.45)
    if a > 0.01:
        cai = suave(entre(ts, na_frase(c, 2, 0.12), na_frase(c, 2, 0.42)))
        p.linha([(36, 372), (p.w - 36, 372)], LINHA, a, 1)
        p.texto((36, 402), "Erro de cor da foto, por canal CIELAB", "SemiBold", 21, a=a)
        larg = p.w - 36 - 36 - 190 - 60
        for i, (nome, v, cor) in enumerate((("sem referência", erro["sem_papel"], NEUTRO),
                                            ("com referência", lerp(erro["sem_papel"], erro["papel"], cai), ACENTO))):
            y = 438 + 40 * i
            x1 = 226 + larg * v / erro["sem_papel"] * a
            p.texto((36, y), nome, "Medium", 21, a=a)
            p.ret((226, y - 13, x1, y + 13), cor, a, 5)
            p.texto((x1 + 12, y), br(v, 1), "Bold", 24, a=a)
        p.texto((36, 522), "Li et al. (2025): quatro celulares, seis luzes e uma cartela de cores como referência.",
                "Regular", 17, SUAVE, a)
    a = surge(ts, 0.15, 0.5)
    p.compor(tela, a, 22 * (1 - a))
    selo_aula(tela, c, ts)
    faixas(tela)
    return tela


# --------------------------------------------------------- quanto acerta --
def acertos():
    """Linhas do gráfico: rótulo, 1º lugar e três primeiras, em porcentagem, medidos nos perfis do horizonte B."""
    r = dados("referencia_solos")
    d, n = r["desempenho"]["B"]["resumo"]["4.0"], len({k["codigo"] for k in _classes()})
    return [("No chute", 100 / (n + 1), 300 / (n + 1)),
            ("Só a foto e o lugar", 100 * d["cor"]["top1"], 100 * d["cor"]["top3"]),
            ("Com as respostas de campo", 100 * d["completo"]["top1"], 100 * d["completo"]["top3"])]


def _classes():
    from geomaker_solo.dados import CLASSES  # pylint: disable=import-outside-toplevel
    return [{"codigo": k} for k in CLASSES]


def cena_acerto(c, t):
    """De cada 100 perfis descritos por pedólogos, em quantos a classe certa vem em 1º e entre as três primeiras."""
    b, seca = dados("referencia_solos")["desempenho"]["B"], c.exemplo["desempenho"]

    def desenhar(p, ts):
        antes = surge(ts, 0.2) * (1 - surge(ts, ini_frase(c, 1) - 0.5, 0.35))
        conta = suave(entre(ts, na_frase(c, 0, 0.35), na_frase(c, 0, 0.75)))
        p.texto((p.w / 2, 236), br(b["n"] * conta), "Bold", 104, a=antes * min(1, 4 * conta), ancora="mm")
        p.texto((p.w / 2, 324), "perfis de solo do país, com o nome dado por pedólogos", "Medium", 27, SUAVE, antes,
                "mm")

        chega = ini_frase(c, 1) - 0.25
        p.texto((44, 52), "De cada 100 perfis, em quantos o nome certo aparece", "SemiBold", 27, a=surge(ts, chega))
        x0, larg, topo, claro = 352, 700, 118, (233, 190, 164)
        tres = suave(entre(ts, na_frase(c, 2, 0.45), na_frase(c, 2, 0.75)))
        chaves = ((44, "em 1º lugar", ACENTO, surge(ts, chega + 0.1)), (230, "entre os 3 primeiros", claro, tres))
        for x, rot, cor, a in chaves:
            p.ret((x, 82, x + 20, 102), cor, a, 5)
            p.texto((x + 30, 92), rot, "Medium", 20, SUAVE, a)
        for v in range(0, 101, 25):
            x, a = x0 + larg * v / 100, surge(ts, chega)
            p.linha([(x, topo), (x, topo + 312)], LINHA, a, 1)
            p.texto((x, topo + 332), str(v), "Regular", 18, SUAVE, a, "mm")
        quando = (na_frase(c, 1, 0.76), na_frase(c, 1, 0.1), ini_frase(c, 2))
        for i, ((rot, um, prim), t0) in enumerate(zip(acertos(), quando)):
            y, e = topo + 52 + 104 * i, suave(entre(ts, t0, t0 + 0.9))
            linhas = quebrar(p.d, rot, fonte("SemiBold", 44), 2 * 280)
            for k, lin in enumerate(linhas):
                p.texto((44, y - 14 * (len(linhas) - 1) + 28 * k), lin, "SemiBold", 22, a=surge(ts, chega + 0.1 * i))
            fim1, fim3 = x0 + larg * um / 100 * e, x0 + larg * lerp(um, prim, tres) / 100 * e
            fundo = (214, 206, 197) if i == 0 else claro
            p.ret((x0, y - 27, fim3, y + 27), fundo, tres * e, 7)
            p.texto((fim3 + 14, y), br(prim), "SemiBold", 26, SUAVE, tres * e)
            p.ret((x0, y - 27, fim1, y + 27), NEUTRO if i == 0 else ACENTO, e, 7)
            p.texto((fim1 + 14, y), br(um * e), "Bold", 34, a=min(1, 2 * e), fundo=p.cor if tres < 0.3 else fundo)
        notas = (f"{br(b['n'])} perfis do país; {br(b['completos'])} deles com as sete respostas de campo.",
                 "Cor com o erro de uma foto com referência. Na amostra seca do exemplo, "
                 f"{br(100 * seca['top1'])} e {br(100 * seca['top3'])}.")
        for k, nota in enumerate(notas):
            p.texto((44, p.h - 62 + 28 * k), nota, "Regular", 19, SUAVE, surge(ts, chega + 0.2))

    return _cena(c, t, "Quanto acerta", Painel(), desenhar)


# ------------------------------------------------------------- simulações --
@functools.lru_cache(maxsize=2)
def _nuvem(texto):
    from geomaker_solo import classificacao as cls, motor  # pylint: disable=import-outside-toplevel
    x = json.loads(texto)
    e, i = x["entrada"], x["incerteza"]
    visto = {k: e[k] for k in ("profundidade_solo", "drenagem", "estrutura", "cerosidade", "relevo")}
    ctx = cls.contexto(horizonte="A" if e["horizonte"] == "A" else "B", sigma=x["erro_cor"]["total"], lat=e["lat"],
                       lon=e["lon"], bioma=x["bioma"], textura=e["textura"], gradiente=x["relacao_textural"],
                       mosqueado=x["mosqueado"], modelo_probs=None, peso_modelo=1.0, modelo=True, **visto)
    cores, vence = [], []
    ler, calcular = motor.cor.munsell_de_lab, cls.probabilidades

    def cor_lida(lab):
        cores.append([float(v) for v in lab])
        return ler(lab)

    def chances(*args):
        r = calcular(*args)
        vence.append(cls.CODIGOS[int(np.argmax(r["p"][:len(cls.CODIGOS)]))])
        return r

    # é a função do motor que roda: aqui só se anota a cor sorteada e a classe que venceu em cada simulação
    with mock.patch.object(motor.cor, "munsell_de_lab", cor_lida), \
            mock.patch.object(motor.cls, "probabilidades", chances):
        r = motor._incerteza(  # pylint: disable=protected-access
            ctx, x["grupos"], e["umidade"], e["textura"], i["sigma_lab"], 0, i["n"])
    n = len(x["grupos"])
    return np.array(cores[::n]), vence, r["frequencia"]


def nuvem(exemplo):
    """As simulações do exemplo: a cor sorteada do grupo principal (L*, a*, b*), a classe vencedora e as frequências."""
    chaves = ("entrada", "incerteza", "grupos", "erro_cor", "bioma", "relacao_textural", "mosqueado")
    return _nuvem(json.dumps({k: exemplo[k] for k in chaves}, sort_keys=True))


def cena_montecarlo(c, t):
    """As mil simulações do exemplo: cada ponto é uma cor sorteada, pintada pela classe que venceu."""
    x = c.exemplo
    cores, vence, _freq = nuvem(x)
    nomes = {k["codigo"]: k["nome"] for k in x["classes"]}
    tres = [f["codigo"] for f in x["incerteza"]["frequencia"][:3]]
    total, base = len(vence), x["grupos"][0]["lab"]

    def desenhar(p, ts):
        n = int(total * suave(entre(ts, ini_frase(c, 1) - 0.1, na_frase(c, 2, 0.12))))
        gx, gy, lado, esc = 74, 62, 436, 436 / 34
        meio = (gx + lado / 2, gy + lado / 2)
        for k in range(-15, 16, 5):
            a = surge(ts, 0.3)
            p.linha([(meio[0] + k * esc, gy), (meio[0] + k * esc, gy + lado)], LINHA, a, 1)
            p.linha([(gx, meio[1] + k * esc), (gx + lado, meio[1] + k * esc)], LINHA, a, 1)
        p.texto((gx + lado / 2, gy + lado + 20), "mais verde  ←  a*  →  mais vermelho", "Regular", 17, SUAVE,
                surge(ts, 0.4), "mm")
        eixo = Image.new("RGB", (2 * lado, 48), CREME)
        ImageDraw.Draw(eixo).text((lado, 24), "mais azul  ←  b*  →  mais amarelo", font=fonte("Regular", 34),
                                  fill=SUAVE, anchor="mm")
        p.figura(eixo.rotate(90, expand=True), (gx - 36, gy), surge(ts, 0.4))
        erro = suave(entre(ts, na_frase(c, 0, 0.55), na_frase(c, 0, 1.0)))
        p.bola(meio, x["incerteza"]["sigma_lab"] * esc * erro, TRILHO, 0.8 * erro, NEUTRO, 1.2)
        for (_l, u, v), k in zip(cores[:n], vence[:n]):
            q = (meio[0] + (u - base[1]) * esc, meio[1] - (v - base[2]) * esc)
            if gx < q[0] < gx + lado and gy < q[1] < gy + lado:
                p.bola(q, 3.4, SERIES[tres.index(k)] if k in tres else NEUTRO, 0.85, CREME, 0.5)
        a, medida = surge(ts, 0.5), tuple(int(v) for v in x["grupos"][0]["rgb"])
        p.ret((meio[0] - 11, meio[1] - 11, meio[0] + 11, meio[1] + 11), medida, a, 5, CLARO, 3)
        p.ret((meio[0] - 14, meio[1] - 14, meio[0] + 14, meio[1] + 14), None, a, 7, TINTA, 1.2)

        x0, larg = 604, 420
        antes = 1 - surge(ts, ini_frase(c, 1) - 0.5, 0.3)
        p.texto((x0, 214), "A câmera mediu esta cor", "Medium", 24, SUAVE, surge(ts, 0.4) * antes)
        p.ret((x0, 244, x0 + 64, 308), medida, surge(ts, 0.4) * antes, 12)
        p.texto((x0 + 84, 277), notacao(tuple(x["grupos"][0]["rgb"])), "Bold", 50, a=surge(ts, 0.4) * antes)
        folga = f"e pode errar cerca de {br(x['incerteza']['sigma_lab'])} pontos em cada canal"
        p.texto((x0, 346), folga, "Medium", 24, SUAVE, erro * antes)
        a = surge(ts, ini_frase(c, 1) - 0.2)
        p.texto((x0, 70), "cada ponto é uma cor que a câmera poderia ter medido", "Medium", 20, SUAVE, a)
        w = p.medir(br(n), "Bold", 62)
        p.texto((x0, 128), br(n), "Bold", 62, a=a)
        p.texto((x0 + w + 14, 140), f"de {br(total)} simulações", "Medium", 24, SUAVE, a)
        conta = {k: vence[:n].count(k) for k in tres}
        linhas = [(nomes.get(k, k), conta[k], SERIES[i]) for i, k in enumerate(tres)]
        for i, (nome, q, cor) in enumerate(linhas + [("Outras classes", n - sum(conta.values()), NEUTRO)]):
            y, f = 206 + 66 * i, q / n if n else 0
            p.bola((x0 + 9, y), 8, cor, a)
            p.texto((x0 + 28, y), nome, "SemiBold", 22, a=a)
            p.ret((x0, y + 18, x0 + larg, y + 34), TRILHO, a, 8)
            p.ret((x0, y + 18, x0 + max(16, larg * f), y + 34), cor, a if q else 0, 8)
            p.texto((x0 + larg + 76, y + 26), br(100 * f, 1) + "%" if n else "", "Bold", 24, a=a, ancora="rm")
        a = surge(ts, na_frase(c, 2, 0.55), 0.4)
        w = p.etiqueta((x0, p.h - 58), f"confiança {x['confianca']}", 24, (VERMELHO, CLARO), a, pad=(18, 11))
        p.texto((x0 + w + 16, p.h - 58), "o app avisa e pede mais dados", "Medium", 21, SUAVE, a)

    return _cena(c, t, "Mil simulações da cor", Painel(), desenhar)


# ------------------------------------------------------------------- água --
def irrigado(agua):
    """Refaz dia a dia a irrigação de reposição do app (agua.js, balancoIrrigado): (dia, água no começo, água no fim).

    Devolve também as lâminas aplicadas e a falta no último dia, para conferir com o que o app calculou.
    """
    m, taw, falta, serie, laminas = agua["manejo"], agua["taw"], 0.0, [], []
    for d in agua["dias"]:
        if not m["inicio"] <= d["data"] <= m["fim"]:
            continue
        antes = falta - d["chuva"]
        if antes >= d["raw"]:
            laminas.append(antes)
            antes = 0.0
        antes = max(antes, 0.0)
        falta = antes + min(d["etc"], taw - antes)
        serie.append((d["data"], taw - antes, taw - falta))
    return serie, laminas, falta


def cena_agua(c, t):
    """A água no solo dia a dia, sem irrigar e com a irrigação na medida, e o ajuste da evapotranspiração."""
    ag, val = c.exemplo["agua"], dados("ajuste_et0")["validacao"]["mes"]
    serie, laminas, _falta = irrigado(ag)
    dias = [d for d in ag["dias"] if ag["manejo"]["inicio"] <= d["data"] <= ag["manejo"]["fim"]]
    vespera = ag["dias"][ag["dias"].index(dias[0]) - 1]
    taw, n = ag["taw"], len(dias)
    limite = taw - sum(d["raw"] for d in dias) / n
    estacoes = len(dados("ajuste_et0")["estacoes"])

    def desenhar(p, ts):
        x0, x1, y0, y1 = 96, 716, 200, 482                      # gráfico da água; a chuva fica na faixa de cima
        px, py = (x1 - x0) / n, (y1 - y0) / taw

        def ponto(dia, agua):
            return x0 + dia * px, y1 - agua * py

        a = surge(ts, 0.2)
        p.texto((36, 40), "Água que a raiz alcança (mm)", "SemiBold", 24, a=a)
        p.texto((36, 70), f"{c.exemplo['cultura']}, {n} dias antes da coleta", "Regular", 19, SUAVE, a)
        for v, rot in ((0, "vazio"), (taw, "cheio")):
            y = ponto(0, v)[1]
            p.linha([(x0, y), (x1, y)], LINHA, a, 1.5)
            p.texto((x0 - 12, y - 11), br(v), "SemiBold", 20, a=a, ancora="rm")
            p.texto((x0 - 12, y + 11), rot, "Regular", 17, SUAVE, a, "rm")
        maior = max(d["chuva"] for d in dias)
        p.texto((x0 - 12, 136), "chuva", "Regular", 17, SUAVE, a, "rm")

        prog = n * entre(ts, na_frase(c, 0, 0.18), na_frase(c, 0, 1.0))
        k = int(prog)
        for i, d in enumerate(dias[:k]):
            if d["chuva"] > 0.2:
                p.ret((x0 + (i + 0.2) * px, 154 - 46 * d["chuva"] / maior, x0 + (i + 0.8) * px, 154), AZUL, 0.85, 2)
        if k > 0:
            curva = [ponto(i, taw - sum(d["falta"]) / 2) for i, d in enumerate([vespera] + dias[:k])]
            p.area([(q[0], y0) for q in curva] + curva[::-1], ACENTO, 0.10)
            p.linha(curva, ACENTO, 1, 3.4)
            p.bola(curva[-1], 6, ACENTO, 1, CLARO, 2)
        meio, rosa = x0 + 0.5 * (x1 - x0), (243, 234, 225)
        af = surge(ts, na_frase(c, 0, 0.62), 0.4) * (1 - surge(ts, na_frase(c, 2, 0.42), 0.4))
        p.texto((meio, y0 + 0.62 * (y1 - y0)), "o que falta", "SemiBold", 24, ACENTO, af, "mm", rosa)
        al, ylim = surge(ts, na_frase(c, 2, 0.0), 0.4), ponto(0, limite)[1]
        p.tracejada(x0, x1, ylim, VERMELHO, al, 2.2)
        al *= 1 - surge(ts, na_frase(c, 2, 0.4), 0.3)
        p.texto((x1 - 6, ylim + 17), "limite para irrigar", "SemiBold", 19, VERMELHO, al, "rm", rosa)

        molhado = n * entre(ts, na_frase(c, 2, 0.45), na_frase(c, 2, 0.98))
        pontos = []
        for i, (_dia, ini, fim) in enumerate(serie[:math.ceil(molhado)]):
            f = min(1.0, molhado - i)
            pontos += [ponto(i, ini), ponto(i + f, lerp(ini, fim, f))]
        p.linha(pontos, AZUL, 1, 3.4)
        vezes = f"com irrigação: {len(laminas)} vezes, {br(sum(laminas) / len(laminas))} mm cada"
        p.texto((x0, y0 - 20), vezes, "SemiBold", 20, AZUL, surge(ts, na_frase(c, 2, 0.5), 0.4))
        p.texto((x0 + 8, y1 - 28), "sem irrigar", "SemiBold", 20, ACENTO, surge(ts, na_frase(c, 2, 0.45), 0.4),
                fundo=rosa)
        for i, rot in ((0, dias[0]["data"]), (n, dias[-1]["data"])):
            p.texto((x0 + i * px, y1 + 26), f"{rot[8:]}/{rot[5:7]}", "Regular", 18, SUAVE, a, "lm" if i == 0 else "rm")

        # coluna da direita: capacidade, ajuste da evapotranspiração e decisão
        xc, larg = 770, p.w - 770 - 36
        p.linha([(742, 34), (742, p.h - 34)], LINHA, a, 1)
        a1 = surge(ts, na_frase(c, 0, 0.42), 0.4)
        p.texto((xc, 46), "O solo guarda", "Medium", 21, SUAVE, a1)
        p.texto((xc, 86), f"{br(taw)} mm", "Bold", 40, a=a1)
        a2 = surge(ts, ini_frase(c, 1) - 0.1, 0.4)
        p.linha([(xc, 126), (xc + larg, 126)], LINHA, a2, 1)
        p.texto((xc, 156), "Evapotranspiração do mês", "SemiBold", 21, a=a2)
        p.texto((xc, 184), "erro típico contra as estações", "Regular", 18, SUAVE, a2)
        cai, inmet = suave(entre(ts, na_frase(c, 1, 0.66), na_frase(c, 1, 0.92))), surge(ts, na_frase(c, 1, 0.35), 0.4)
        antes, depois = val["sem"]["rmse_pct"], val["com"]["rmse_pct"]
        barras = (("só NASA", antes, NEUTRO, a2), ("+ INMET", lerp(antes, depois, cai), AZUL, inmet))
        for i, (rot, v, cor, ab) in enumerate(barras):
            y = 220 + 40 * i
            p.texto((xc, y), rot, "Medium", 19, a=ab)
            fim = xc + 88 + (larg - 88 - 66) * v / antes
            p.ret((xc + 88, y - 13, fim, y + 13), cor, ab, 5)
            p.texto((fim + 10, y), f"{br(v)}%", "Bold", 22, a=ab)
        p.texto((xc, 298), f"{estacoes} estações na correção", "Regular", 18, SUAVE, inmet)
        fundo, perda = (246, 229, 218), ag["manejo"]["percolacao_mm"]
        a3 = surge(ts, na_frase(c, 2, 0.08), 0.4)
        p.ret((xc, 334, xc + larg, 334 + 184), fundo, a3, 16)
        p.texto((xc + 22, 366), ag["decisao"].capitalize(), "Bold", 36, VERMELHO, a3, fundo=fundo)
        linhas = ((408, f"faltam {br(sum(ag['lamina_mm']) / 2)} mm para encher", 0.08),
                  (446, f"{br(ag['sais']['lava_pct'], 1)}% a mais lava os sais", 0.62),
                  (484, "nada se perde abaixo da raiz" if perda < 0.05 else f"{br(perda)} mm passam da raiz", 0.78))
        for y, frase, quando in linhas:
            p.texto((xc + 22, y), frase, "Medium", 21, a=surge(ts, na_frase(c, 2, quando), 0.4), fundo=fundo)

    return _cena(c, t, "Água no solo", Painel(), desenhar)


# ----------------------------------------------------------------- imóvel --
@functools.lru_cache(maxsize=1)
def _mapa(texto, altura):
    """Camadas do mapa do exemplo, em RGBA e no dobro do tamanho: cada uso indicado, os cursos d'água e as curvas."""
    m = json.loads(texto)
    x0, y0, x1, y1 = m["moldura"]
    k = altura / (y1 - y0)
    tam = (round((x1 - x0) * k), altura)

    def ponto(q):
        return (q[0] - x0) * k, (q[1] - y0) * k

    usos = {}
    for uso in m["classes"]:
        lay = Image.new("RGBA", tam, (0, 0, 0, 0))
        d = ImageDraw.Draw(lay)
        for x, y, w, h, codigo in m["retangulos"]:
            if codigo == uso["codigo"]:
                a, b = ponto((x, y)), ponto((x + w, y + h))
                d.rectangle((round(a[0]), round(a[1]), round(b[0]) - 1, round(b[1]) - 1),
                            fill=tuple(uso["cor"]) + (255,))
        usos[uso["codigo"]] = lay
    agua = Image.new("RGBA", tam, (0, 0, 0, 0))
    d = ImageDraw.Draw(agua)
    for lin in m["drenagem"]:
        d.line([ponto(q) for q in lin], fill=(30, 90, 200, 255), width=max(2, round(tam[0] / 150)), joint="curve")
    curvas = Image.new("RGBA", tam, (0, 0, 0, 0))
    d = ImageDraw.Draw(curvas)
    for lin in m["curvas"]:
        d.line([ponto(q) for q in lin], fill=(140, 90, 43, 150), width=max(1, round(tam[0] / 560)), joint="curve")
    return {"tam": tam, "usos": usos, "agua": agua, "curvas": curvas, "ponto": ponto(m["ponto"]),
            "contorno": [[ponto(q) for q in anel] for anel in m["contorno"]], "glebas": [ponto(q) for q in m["glebas"]]}


def _parcial(pontos, f):
    """Início do traçado, até a fração f do comprimento."""
    if f >= 1:
        return pontos
    passos = [math.dist(a, b) for a, b in zip(pontos, pontos[1:])]
    resta, saida = f * sum(passos), pontos[:1]
    for (a, b), s in zip(zip(pontos, pontos[1:]), passos):
        if s >= resta:
            q = resta / s if s else 0
            return saida + [(lerp(a[0], b[0], q), lerp(a[1], b[1], q))]
        saida.append(b)
        resta -= s
    return saida


def cena_imovel(c, t):
    """O imóvel do exemplo se monta por camadas: contorno, relevo e água, usos indicados e pontos de coleta."""
    im = c.exemplo["imovel"]
    m = _mapa(json.dumps(im, sort_keys=True), 2 * 452)
    # primeiro o que a lei reserva (a Reserva Legal é a maior parte), depois o que o relevo permite
    lei = sorted((u for u in im["classes"] if u["codigo"] in (1, 2, 3, 7)), key=lambda u: -u["ha"])
    relevo = sorted((u for u in im["classes"] if u not in lei), key=lambda u: -u["ha"])
    quando = {u["codigo"]: na_frase(c, 1, 0.08 + 0.12 * i) for i, u in enumerate(lei)}
    quando.update({u["codigo"]: na_frase(c, 1, 0.4 + 0.12 * i) for i, u in enumerate(relevo)})

    def desenhar(p, ts):
        mx, my = 34, 26
        quadro = Image.new("RGB", m["tam"], (255, 255, 255))
        entra = suave(entre(ts, 0.3, 1.0))
        quadro.paste(m["curvas"], (0, 0), m["curvas"].getchannel("A").point(lambda v: int(v * entra)))
        for codigo, lay in m["usos"].items():
            a = surge(ts, quando[codigo], 0.6)
            if a > 0.01:
                quadro.paste(lay, (0, 0), lay.getchannel("A").point(lambda v, a=a: int(v * a)))
        quadro.paste(m["curvas"], (0, 0), m["curvas"].getchannel("A").point(lambda v: int(v * entra * 0.7)))
        quadro.paste(m["agua"], (0, 0), m["agua"].getchannel("A").point(lambda v: int(v * entra)))
        d = ImageDraw.Draw(quadro)
        f = suave(entre(ts, na_frase(c, 0, 0.35), na_frase(c, 0, 0.98)))
        for anel in m["contorno"]:
            if f > 0.01:
                d.line(_parcial(anel, f), fill=(20, 20, 20), width=8, joint="curve")
        for i, q in enumerate(m["glebas"]):
            a = surge(ts, na_frase(c, 1, 0.74) + 0.05 * i, 0.3)
            if a > 0.01:
                r = 12 * a
                d.ellipse((q[0] - r, q[1] - r, q[0] + r, q[1] + r), fill=(255, 255, 255), outline=TINTA, width=4)
        a = surge(ts, 0.5, 0.4)
        pulso = 1 + 0.25 * math.sin(math.pi * entre(ts, 0.9, 1.5))
        r = 17 * a * pulso
        q = m["ponto"]
        if a > 0.01:
            d.ellipse((q[0] - r, q[1] - r, q[0] + r, q[1] + r), fill=(200, 24, 24), outline=(255, 255, 255), width=5)
        p.figura(arredondar(quadro, 28), (mx, my))
        p.ret((mx, my, mx + m["tam"][0] / 2, my + m["tam"][1] / 2), None, 1, 14, LINHA, 1.2)
        p.texto((mx, my + m["tam"][1] / 2 + 26), "Norte para cima. Marrom: curva de nível. Azul: curso d'água.",
                "Regular", 18, SUAVE, entra)

        xc, larg = mx + m["tam"][0] / 2 + 38, p.w - (mx + m["tam"][0] / 2 + 38) - 34
        a = surge(ts, 0.6) * (1 - surge(ts, na_frase(c, 0, 0.3), 0.35))
        p.bola((xc + 11, 62), 10, (200, 24, 24), a, (255, 255, 255), 2)
        p.texto((xc + 34, 62), "o ponto da coleta", "Medium", 24, a=a)
        a = surge(ts, na_frase(c, 0, 0.42), 0.4)
        p.texto((xc, 52), f"Parcela do {im['fonte'].upper()}", "Medium", 21, SUAVE, a)
        area = im["area_ha"] * suave(entre(ts, na_frase(c, 0, 0.42), na_frase(c, 0, 0.95)))
        p.texto((xc, 94), f"{br(area, 1)} ha", "Bold", 42, a=a)
        y = 152
        for i, (rot, grupo) in enumerate((("O que a lei reserva", lei), ("O que o relevo permite", relevo))):
            a = surge(ts, na_frase(c, 1, 0.02 + 0.33 * i), 0.4)
            p.texto((xc, y), rot, "SemiBold", 21, a=a)
            y += 34
            for u in grupo:
                a = surge(ts, quando[u["codigo"]], 0.4)
                p.ret((xc, y - 11, xc + 22, y + 11), tuple(u["cor"]), a, 5)
                linhas = quebrar(p.d, u["nome"], fonte("Medium", 38), 2 * (larg - 34 - 128))
                for k, lin in enumerate(linhas):
                    p.texto((xc + 34, y + 23 * k), lin, "Medium", 19, a=a)
                p.texto((xc + larg, y), f"{br(u['pct'], 1)}%", "Bold", 21, a=a, ancora="rm")
                y += 23 * (len(linhas) - 1) + 38
            y += 10
        a = surge(ts, na_frase(c, 1, 0.76), 0.4)
        p.bola((xc + 11, y), 7, (255, 255, 255), a, TINTA, 2)
        p.texto((xc + 34, y), f"{im['amostras']} amostras compostas a colher", "Medium", 20, a=a)
        a = surge(ts, na_frase(c, 2, 0.1), 0.45)
        p.ret((xc, p.h - 118, xc + larg, p.h - 32), (246, 240, 224), a, 14)
        p.ret((xc, p.h - 118, xc + 6, p.h - 32), AMBAR, a, 3)
        p.texto((xc + 24, p.h - 91), "É triagem para planejar", "SemiBold", 21, a=a, fundo=(246, 240, 224))
        p.texto((xc + 24, p.h - 60), "Não é desmembramento nem georreferenciamento", "Regular", 18, SUAVE, a,
                fundo=(246, 240, 224))

    return _cena(c, t, "Imóvel e melhor uso da área", Painel(), desenhar)


# ------------------------------------------------------- análise integrada --
NIVEIS = (("favoravel", "Favorece", VERDE, (226, 238, 226)), ("atencao", "Pede atenção", AMBAR, (246, 236, 212)),
          ("alerta", "Alerta", VERMELHO, (248, 224, 212)))


def _sinal(p, nivel, xy, r, cor, a):
    """Sinal do nível, que não depende da cor: confere, triângulo com ! ou losango com !."""
    x, y = xy
    if nivel == "favoravel":
        p.certo(xy, r, cor, a)
        return
    if nivel == "atencao":
        p.area([(x, y - 1.1 * r), (x + 1.15 * r, y + 0.9 * r), (x - 1.15 * r, y + 0.9 * r)], cor, a)
        p.linha([(x, y - 0.4 * r), (x, y + 0.25 * r)], (255, 255, 255), a, 0.24 * r)
        p.bola((x, y + 0.58 * r), 0.15 * r, (255, 255, 255), a)
        return
    p.area([(x, y - 1.2 * r), (x + 1.2 * r, y), (x, y + 1.2 * r), (x - 1.2 * r, y)], cor, a)
    p.linha([(x, y - 0.55 * r), (x, y + 0.15 * r)], (255, 255, 255), a, 0.24 * r)
    p.bola((x, y + 0.52 * r), 0.15 * r, (255, 255, 255), a)


def cena_integrada(c, t):
    """Os cruzamentos do exemplo em três colunas: o que favorece, o que pede atenção e o que é alerta."""
    todos = c.exemplo["cruzamentos"]

    def desenhar(p, ts):
        x, fontes = 36, (("solo", 0.24), ("chuva", 0.31), ("relevo", 0.38), ("laboratório", 0.47), ("satélite", 0.6))
        for rot, quando in fontes:
            a = surge(ts, na_frase(c, 0, quando) - 0.1, 0.35)
            x += p.etiqueta((x, 42 + 6 * (1 - a)), rot, 21, (TRILHO, TINTA), a, pad=(16, 8)) + 12
        a = surge(ts, na_frase(c, 0, 0.78))
        p.texto((p.w - 36, 42), f"{len(todos)} cruzamentos no exemplo", "SemiBold", 24, a=a, ancora="rm")
        info = [k for k in todos if k["nivel"] == "informativo"]
        if info:
            p.texto((36, p.h - 30), f"Só informa: {info[0]['titulo'].lower()}", "Regular", 19, SUAVE,
                    surge(ts, na_frase(c, 1, 0.3)))
        larg = (p.w - 36 * 2 - 20 * 2) / 3
        quando = (na_frase(c, 1, 0.0), na_frase(c, 1, 0.24), na_frase(c, 1, 0.52))
        for i, ((nivel, rot, cor, claro), t0) in enumerate(zip(NIVEIS, quando)):
            itens = [k for k in todos if k["nivel"] == nivel]
            x, y0 = 36 + i * (larg + 20), 76
            a, conta = surge(ts, 0.3 + 0.12 * i, 0.45), surge(ts, t0, 0.5)
            p.ret((x, y0, x + larg, p.h - 56), (255, 255, 255), a, 16, LINHA, 1)
            p.ret((x, y0, x + larg, y0 + 56), claro, a, 16)
            _sinal(p, nivel, (x + 32, y0 + 28), 12, cor, a)
            p.texto((x + 56, y0 + 28), rot, "SemiBold", 23, a=a, fundo=claro)
            p.texto((x + larg - 20, y0 + 28), str(round(len(itens) * conta)), "Bold", 32, cor, conta, "rm", claro)
            y = y0 + 86
            for k, it in enumerate(itens):
                ai = surge(ts, t0 + 0.09 * k, 0.35)
                titulo = quebrar(p.d, it["titulo"], fonte("Medium", 38), 2 * (larg - 44))
                for lin in titulo:
                    p.texto((x + 22, y + 6 * (1 - ai)), lin, "Medium", 19, a=ai, fundo=(255, 255, 255))
                    y += 24
                if nivel != "alerta":
                    y += 13
                    continue
                af = surge(ts, na_frase(c, 1, 0.74) + 0.2 * k, 0.4)
                for lin in quebrar(p.d, it["fazer"], fonte("Regular", 34), 2 * (larg - 44))[:5]:
                    p.texto((x + 22, y + 2), lin, "Regular", 17, SUAVE, af, fundo=(255, 255, 255))
                    y += 23
                y += 20

    return _cena(c, t, "Análise integrada", Painel(), desenhar)


# ------------------------------------------------------- contas conferidas --
def valor(conta, qual):
    """Texto do valor de uma conta, como no laudo: porcentagem, faixa, número com unidade ou decisão."""
    v, casas = conta[qual], conta.get("casas")
    if isinstance(v, str):
        return v
    if conta.get("pct"):
        return br(100 * v, 1) + "%"
    casas = 1 if casas is None else casas
    if isinstance(v, list):
        partes = [br(x, casas) for x in v]
        return (partes[0] if partes[0] == partes[1] else " a ".join(partes)) + (conta.get("un") or "")
    return br(v, casas) + (conta.get("un") or "")


def cena_contas(c, t):
    """As contas do laudo de exemplo, com o valor e a contraprova, e as provas das regras em Lean."""
    contas, provas = c.exemplo["contas"], dados("provas")
    altura, visivel, topo, fim_lista = 44, 10, 88, 720        # a lista para com dez linhas inteiras à vista
    col = (548, 690)                                          # borda direita dos dois valores

    def lista(p, ts, passo):
        rol, a = max(0.0, min(passo - visivel + 2, len(contas) - visivel)) * altura, surge(ts, 0.3)
        for k, it in enumerate(contas):
            y, af = topo + altura * (k + 0.5) - rol, min(1.0, max(0.0, passo - k))
            if topo - altura / 2 < y < topo + altura * (visivel + 0.5):
                livre = col[0] - 48 - p.medir(valor(it, "laudo"), "SemiBold", 19)
                tam = next((v for v in (19, 18, 17) if p.medir(it["nome"], "Medium", v) <= livre), 16)
                p.texto((36, y), it["nome"], "Medium", tam, a=a)
                p.texto((col[0], y), valor(it, "laudo"), "SemiBold", 19, a=a, ancora="rm")
                p.texto((col[1], y), valor(it, "refeito"), "SemiBold", 19, AZUL, af, "rm")
                p.certo((fim_lista - 6, y), 11, VERDE if it["ok"] else VERMELHO, af)
                p.linha([(36, y + altura / 2), (fim_lista + 6, y + altura / 2)], LINHA, a, 1)
        p.ret((0, 0, fim_lista + 14, topo), CREME)  # cobre a linha que sai por cima e a que entra por baixo
        p.ret((0, topo + altura * visivel + 1, fim_lista + 14, p.h), CREME)
        p.texto((36, 38), "Contas deste laudo", "SemiBold", 24, a=a)
        p.texto((col[0], 70), "no laudo", "Regular", 18, SUAVE, a, "rm")
        p.texto((col[1], 70), "refeita", "Regular", 18, AZUL, a, "rm")
        p.linha([(36, topo), (fim_lista + 6, topo)], NEUTRO, a, 1.4)

    def desenhar(p, ts):
        n, inicio = len(contas), na_frase(c, 0, 0.12)
        passo = (n + 1) * entre(ts, inicio, na_frase(c, 1, 0.0))
        lista(p, ts, passo)
        xc, x1, y = 774, p.w - 36, 0
        p.linha([(748, 34), (748, p.h - 34)], LINHA, surge(ts, 0.3), 1)
        t1, t2 = na_frase(c, 1, 0.1), na_frase(c, 1, 0.52)
        teoremas, casos = len(provas["teoremas"]) * surge(ts, t1, 0.8), provas["paridade"]["casos"] * surge(ts, t2, 1.0)
        blocos = ((f"{min(n, int(passo))} de {n}", "contas conferem quando refeitas por outro caminho", VERDE, inicio),
                  (br(teoremas), "teoremas sobre as regras, provados em Lean 4", TINTA, t1),
                  (br(casos), "casos comparados com outra implementação, sem divergência", TINTA, t2))
        for i, (numero, rotulo, cor, quando) in enumerate(blocos):
            y, a = 34 + 134 * i, surge(ts, quando, 0.45)
            if i:
                p.linha([(xc, y - 6), (x1, y - 6)], LINHA, a, 1)
            p.texto((xc, y + 34), numero, "Bold", 52, cor, a)
            p.paragrafo((xc, y + 76), rotulo, "Medium", 19, x1 - xc, SUAVE, a, 1.3)
        a, fundo = surge(ts, na_frase(c, 2, 0.05), 0.45), (248, 224, 212)
        p.ret((xc, p.h - 116, x1, p.h - 30), fundo, a, 14)
        p.ret((xc, p.h - 116, xc + 6, p.h - 30), VERMELHO, a, 3)
        p.texto((xc + 24, p.h - 90), "E se uma não conferir?", "SemiBold", 21, a=a, fundo=fundo)
        p.texto((xc + 24, p.h - 58), "O laudo diz: \u201cNão use esse número\u201d.", "Medium", 19, a=a, fundo=fundo)

    return _cena(c, t, "Contas conferidas", Painel(), desenhar)
