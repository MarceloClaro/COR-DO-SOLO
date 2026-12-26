"""Cenas do vídeo e do GIF com o aplicativo: o celular e a lupa, os mapas, o laudo, o navegador e os cartões de texto.

A lupa para em trechos achados pelo texto (Cena.achar) na página capturada por telas_demo.js. Se o app mudar de
tamanho, as paradas continuam certas; se o texto sumir, a geração falha, em vez de mostrar o lugar errado.
"""
import functools

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

from demo_base import (ACENTO, ACENTO_CLARO, AREIA, CLARO, CREME, CSS, ENDERECO, ESTADO, H, LINHA, PAGINAS, SUAVE,
                       TINTA, VERDE_WHATS, W, aproximar, arredondar, camada, camada_texto, com_alfa, com_sombra, entre,
                       escurecer, faixas, fim_frase, fonte, forma, ini_frase, legenda, lerp, mascara_redonda, na_frase,
                       pilula, projetar, rgba, selo_aula, some, suave, surge, texto_centro)
from demo_graficos import cabecalho, dados

FONE = (W * 0.235, H / 2 + 6, 0.5, 3, 12, -1)  # pose do celular ao lado da lupa
LUPA = (890, 316, 0.83)                         # centro e escala do cartão ampliado
JANELA = 262                                    # px CSS da página que a lupa mostra
NO_FONE = 110                                   # px CSS entre o cabeçalho do app e o trecho ampliado
MARCA = (255, 226, 142)                         # marca-texto

# mapas do território: a fonte, como o laudo cita, e quando cada um vem à frente (frase, fração da frase)
MAPAS = (("magnetismo", "NOAA, EMAG2v3", (0, 0.0)), ("ndvi", "NASA, MODIS de 250 m", (0, 0.22)),
         ("geologia", "IBGE, 1:250.000", (0, 0.47)), ("pedologia", "IBGE, 1:250.000", (0, 0.75)),
         ("topografia", "Terrain Tiles (SRTM e outros)", (0, 0.87)), ("vegetacao", "IBGE, 1:250.000", (0, 0.98)),
         ("declive", "calculado do relevo", (1, 0.55)), ("drenagem", "ANA, base hidrográfica", (2, 0.1)))

# legenda de cada aparelho e onde ela começa (px), ao lado dele
APARELHOS = (("Sem internet, a análise funciona", "no campo, na escola rural, longe do sinal", 462),
             ("O histórico fica no aparelho", "estatística, planilha e mapa no QGIS", 802),
             ("Dossiê de crédito rural", "organiza os documentos e faz triagem: não aprova crédito", 250))


def _escreve(d, xy, texto, f, cor, a, anchor="mm"):
    """Texto com a opacidade a; invisível, não é desenhado (o Pillow apagaria o que está embaixo)."""
    if a > 0.01:
        d.text(xy, texto, font=f, fill=rgba(cor, a), anchor=anchor)


def _fechar(tela, c, ts, esquerda=False):
    """Selo "Na aula" e faixas de cinema, por último."""
    selo_aula(tela, c, ts, esquerda)
    faixas(tela)
    return tela


# --------------------------------------------------------- celular e lupa --
def _no_alto(ts, paradas):
    """Px CSS da página no alto da lupa. Cada parada é (quando, y[, duração]): a rolagem até ela termina em `quando`."""
    y = antes = paradas[0][1]
    for quando, alvo, *dura in paradas[1:]:
        dura = dura[0] if dura else min(1.1, 0.5 + abs(alvo - antes) / 2500)
        y = lerp(y, alvo, suave(entre(ts, quando - dura, quando)))
        antes = alvo
    return y


def _caneta(img, caixa, risco, forca=1.0):
    """Marca-texto da esquerda para a direita (risco de 0 a 1): multiplica a cor do papel, e a letra segue legível."""
    x0, y0, x1, y1 = (round(v) for v in caixa)
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(round(lerp(x0, x1, risco)), img.width), min(y1, img.height)
    if x1 - x0 > 8 and y1 - y0 > 8:
        parte = img.crop((x0, y0, x1, y1))
        cor = tuple(round(lerp(255, v, forca)) for v in MARCA)
        img.paste(ImageChops.multiply(parte, Image.new("RGB", parte.size, cor)), (x0, y0),
                  mascara_redonda(x1 - x0, y1 - y0, 10))


def _trecho(c, y, rapidez, marcas, ts):
    """Recorte da página na lupa, com as marcas de caneta e o borrão do gesto de rolagem; e a fração de px que sobra.

    Cada marca é (caixa em px CSS, quando começa[, quando some]).
    """
    k, alt = c.k2, round(JANELA * c.k2)
    topo = min(max(y * k, 0.0), c.pagina.height - alt - 2)
    img = c.pagina.crop((0, int(topo), c.pagina.width, int(topo) + alt + 2))
    for (mx, my, mw, mh), quando, *ate in marcas:
        _caneta(img, ((mx - 5) * k, (my - 2) * k - int(topo), (mx + mw + 5) * k, (my + mh + 2) * k - int(topo)),
                surge(ts, quando, 0.45), some(ts, ate[0], 0.3) if ate else 1.0)
    if rapidez * k > 8:
        img = img.filter(ImageFilter.BoxBlur((0, min(40, rapidez * k / 4))))
    return img, topo - int(topo)


def _ao_lado(c, ts, paradas, marcas=(), entra=0.35):
    """Celular à esquerda, rolando a página, e a lupa com o trecho, ligada por um feixe ao lugar dele na tela."""
    y = _no_alto(ts, paradas)
    rolagem = min(max(y - c.pos["topo"] - NO_FONE, 0), c.pos["altura"] - (H + 80))
    tela = c.fundo(zoom=1.08, px=-10, py=10, desfoque=22, brilho=0.46)
    corpo = c.celular(c.tela_celular(rolagem))
    com_sombra(tela, camada(corpo, FONE), raio=26, desvio=(20, 30))
    e = surge(ts, entra, 0.9)
    if e < 0.01:
        return tela
    rapidez = abs(_no_alto(ts + 1 / 48, paradas) - _no_alto(ts - 1 / 48, paradas))  # px CSS por quadro
    trecho, sobra = _trecho(c, y, rapidez, marcas, ts)
    alt = round(JANELA * c.k2)
    pose = (lerp(FONE[0] + 80, LUPA[0], e), LUPA[1], lerp(0.3, LUPA[2], e), 0, lerp(24, -5, e), 0)
    v0 = 20 + ESTADO + (y - rolagem) * CSS
    v1 = v0 + JANELA * CSS
    no_fone = projetar(corpo.width, corpo.height, FONE, ((20, v0), (540, v0), (540, v1), (20, v1)))
    na_lupa = projetar(trecho.width, alt, pose)
    lay, d = camada_texto()
    d.polygon([no_fone[1], na_lupa[0], na_lupa[3], no_fone[2]], fill=ACENTO + (round(52 * e),))
    d.line(no_fone + no_fone[:1], fill=ACENTO_CLARO + (round(230 * e),), width=3)
    tela.alpha_composite(lay)
    cartao = camada(trecho, pose, (0, sobra, trecho.width, sobra + alt), mascara_redonda(trecho.width, alt, 18))
    com_sombra(tela, com_alfa(cartao, e), raio=30, desvio=(-10, 30), forca=0.6)
    return tela


def _legendas(tela, c, ts, trechos, x0=584):
    """Legendas em sequência, cada uma (início, título, complemento)."""
    for i, (ini, texto, sub) in enumerate(trechos):
        fim = trechos[i + 1][0] if i + 1 < len(trechos) else c.seg
        legenda(tela, texto, surge(ts, ini, 0.45) * some(ts, fim, 0.3), sub, x0=x0)


def _campo(c, nome):
    """Caixa (x, y, largura, altura) de um campo do app, pelo id."""
    k = c.pos["campos"][nome]
    return k["x"], k["y"], k["w"], k["h"]


def cena_entrada(c, t):
    """O formulário no ritmo da fala: foto, lugar, condição da amostra e o que se vê no campo."""
    ts = t * c.seg
    foto, local, cond, campo = (c.pos["secoes"][s]["y"] for s in ("foto", "local", "cond", "campo"))
    drenagem, relevo = (c.achar(s, "campo")[1] for s in ("Drenagem", "Relevo"))
    paradas = [(0, foto + 122), (na_frase(c, 0, 0.44), local + 34), (na_frase(c, 0, 0.74), cond + 36),
               (ini_frase(c, 1) + 0.2, campo + 6), (na_frase(c, 1, 0.66), drenagem - 14)]
    marcas = [(_campo(c, "lat"), na_frase(c, 0, 0.5)), (_campo(c, "lon"), na_frase(c, 0, 0.54)),
              (c.achar("Seca", "cond"), na_frase(c, 0, 0.8)), (c.achar("Blocos", "campo"), na_frase(c, 1, 0.42)),
              (c.achar("Não sei", "campo", drenagem), na_frase(c, 1, 0.76)),
              (c.achar("Não sei", "campo", relevo), na_frase(c, 1, 0.84))]
    tela = _ao_lado(c, ts, paradas, marcas)
    _legendas(tela, c, ts, [
        (0.5, "A foto da amostra", "só a área central entra na análise"),
        (na_frase(c, 0, 0.44), "O ponto no GPS", "ou a coordenada digitada"),
        (na_frase(c, 0, 0.74), "Seco ou úmido", "a cor do solo muda com a água"),
        (ini_frase(c, 1), "O que você vê no campo", "textura, estrutura, cerosidade, drenagem e relevo"),
        (na_frase(c, 1, 0.68), "O que não souber fica em branco", "as respostas aumentam o acerto")])
    return _fechar(tela, c, ts)


def cena_dolly(c, t):
    """A câmera avança até as cores medidas; a página volta e mostra o nome provável."""
    ts = t * c.seg
    cores = c.achar(c.exemplo["grupos"][0]["seca"]["notacao"].replace(".", ","))[1]
    nome = c.achar(c.exemplo["classes"][0]["nome"], depois=c.pos["campos"]["resultado"]["y"])[1] + 10
    volta = suave(entre(ts, na_frase(c, 1, 0.52), na_frase(c, 1, 0.52) + 0.9))
    e = suave(entre(ts, 0.0, 2.1))
    tela = c.fundo(zoom=1.08 + 0.26 * e, px=-10 - 50 * e, py=10, desfoque=lerp(22, 38, e), brilho=lerp(0.46, 0.4, e))
    pose = (lerp(FONE[0], W / 2, e), lerp(FONE[1], H / 2 + 8, e), lerp(FONE[2], 1.2, e), lerp(FONE[3], 0, e),
            lerp(FONE[4], 2.5, e), lerp(FONE[5], -0.8, e))
    com_sombra(tela, camada(c.celular(c.tela_celular(lerp(cores, nome, volta) - 378)), pose), raio=36, desvio=(24, 40))
    return _fechar(tela, c, ts)


def _tira(tela, c, ts, caixa, y, quando, some_em):
    """Uma linha da página (nome, chance e barra) que sai do celular e para ao lado dele."""
    e, k = surge(ts, quando, 0.55), c.k2
    if e < 0.01:
        return
    img = arredondar(c.pagina.crop((0, round((caixa[1] - 11) * k), c.pagina.width, round((caixa[1] + 44) * k))), 18)
    pose = (lerp(FONE[0], LUPA[0], e), lerp(FONE[1] - 90, y, e), lerp(0.32, LUPA[2], e), 0, lerp(12, -5, e), 0)
    com_sombra(tela, com_alfa(camada(img, pose), min(1.0, 2 * e) * some(ts, some_em, 0.35)), raio=22, desvio=(-6, 20),
               forca=0.5)


def cena_classificacao(c, t):
    """Os três nomes mais prováveis, as ordens possíveis, os motivos e o que só o perfil mostra."""
    ts, s = t * c.seg, "classificacao"
    nomes = [c.achar(f"{k['nome']} ({k['codigo']})", s) for k in c.exemplo["classes"][:3]]
    quando = [na_frase(c, 0, f) for f in (0.08, 0.2, 0.32)]
    outras, motivos, perfil = na_frase(c, 0, 0.62), ini_frase(c, 1) + 0.3, na_frase(c, 1, 0.72)
    ordem, criterio, so_perfil = (c.achar(nome, s) for nome in ("Ordem (1º nível", "Critério do SiBCS", "Só o perfil"))
    paradas = [(0, nomes[0][1] - 90), (quando[1], nomes[1][1] - 90), (quando[2], nomes[2][1] - 90),
               (outras + 0.4, ordem[1] - 14), (motivos, nomes[0][1] - 9), (perfil, so_perfil[1] - 104)]
    segunda = c.achar(c.exemplo["ordens"][1]["ordem"], s, ordem[1])
    terceira = c.achar(c.exemplo["ordens"][2]["ordem"], s, ordem[1])
    marcas = [(segunda, outras + 0.6), (terceira, outras + 0.9), (criterio, na_frase(c, 1, 0.42)),
              (so_perfil, perfil + 0.2)]
    tela = _ao_lado(c, ts, paradas, marcas, entra=outras)
    for caixa, y, q in zip(nomes, (190, 304, 418), quando):
        _tira(tela, c, ts, caixa, y, q, outras + 0.2)
    _legendas(tela, c, ts, [
        (0.4, "Classificação provável (SiBCS)", "os três primeiros nomes, com a chance de cada um"),
        (outras, "Outras ordens ainda são possíveis", "a chance somada no 1º nível do SiBCS"),
        (motivos - 0.3, "Os motivos de cada nome", "cor, critério do SiBCS, lugar e campo"),
        (perfil - 0.3, "O que conferir no perfil", "o que a foto e o laboratório não alcançam")])
    return _fechar(tela, c, ts)


def cena_sensibilidade(c, t):
    """Os índices estatísticos e a classificação refeita com uma entrada diferente por vez."""
    ts = t * c.seg
    sec = c.pos["secoes"]["sensibilidade"]["y"]
    intervalo, entropia, cor = (c.achar(s, "indices") for s in ("Estabilidade (IC", "Entropia", "ΔE2000"))
    arenosa, ultima = c.achar("Textura arenosa", "sensibilidade"), c.achar("Textura muito argilosa", "sensibilidade")
    resumo = c.achar("A classificação foi refeita", "sensibilidade")

    def linha(caixa):  # a linha inteira da tabela
        return (33, caixa[1], 324, caixa[3])

    paradas = [(0, intervalo[1] - 50), (na_frase(c, 0, 0.5), entropia[1] - 70), (ini_frase(c, 1) + 0.3, sec + 150),
               (na_frase(c, 1, 0.98), sec + 640, 0.42 * (fim_frase(c, 1) - ini_frase(c, 1))),
               (ini_frase(c, 2) + 0.5, sec + 4)]
    marcas = [(linha(intervalo), ini_frase(c, 0) + 0.1), (linha(entropia), na_frase(c, 0, 0.5)),
              (linha(cor), na_frase(c, 0, 0.66)), (resumo, na_frase(c, 2, 0.5)),
              ((33, arenosa[1], 324, ultima[1] + ultima[3] - arenosa[1]), na_frase(c, 1, 0.2), na_frase(c, 1, 0.62))]
    tela = _ao_lado(c, ts, paradas, marcas)
    _legendas(tela, c, ts, [
        (0.5, "Índices estatísticos", "intervalo de confiança, entropia e diferença de cor"),
        (ini_frase(c, 1), "E se a textura for outra?", "a classificação é refeita com cada resposta"),
        (na_frase(c, 1, 0.55), "Uma entrada muda por vez", "cor, lugar, folha branca e respostas de campo"),
        (ini_frase(c, 2) + 0.1, "O tamanho da dúvida", "em quantos cenários o nome continua o mesmo")])
    return _fechar(tela, c, ts)


def cena_culturas(c, t):
    """A aptidão das culturas, a correção para a escolhida e as hortaliças do mês."""
    ts, horta = t * c.seg, c.pos["secoes"]["horta"]["y"]
    lista = c.achar("Aptidão para", "culturas")[1]
    dose, gesso = c.achar("Calagem (", "culturas")[1], c.achar("Gessagem", "culturas")[1]
    meses = c.achar("Plante em", "horta")[1]
    paradas = [(0, lista + 44), (na_frase(c, 0, 0.42), dose - 44), (na_frase(c, 0, 0.72), gesso - 14),
               (ini_frase(c, 1) + 0.3, horta + 4), (na_frase(c, 1, 0.92), meses - 132)]
    marcas = [(c.achar("Hortaliças", "horta"), na_frase(c, 1, 0.12)),
              (c.achar("Plante em", "horta"), na_frase(c, 1, 0.95)),
              (c.achar("Servem em outros", "horta"), ini_frase(c, 2) + 0.2)]
    tela = _ao_lado(c, ts, paradas, marcas)
    _legendas(tela, c, ts, [
        (0.5, "Aptidão de 22 culturas", "com o motivo de cada nota"),
        (na_frase(c, 0, 0.36), f"Correção para {c.exemplo['cultura'].lower()}", "calagem, gesso e adubação"),
        (na_frase(c, 0, 0.72), "Trocar de cultura não gasta crédito", "um toque refaz a recomendação"),
        (ini_frase(c, 1), "48 hortaliças", "horta escolar e agricultura familiar"),
        (na_frase(c, 1, 0.82), "Os meses bons para plantar", "pela região, pelo clima e pela água do lugar")])
    return _fechar(tela, c, ts)


# --------------------------------------------------- mapas e páginas em 3D --
def _estante(tela, ts, figuras, instantes, centro, escala, passos=(275, 125)):
    """Estante de figuras (cover flow): uma por vez vem à frente nos instantes dados. Devolve a posição (com fração)."""
    p = sum(suave(entre(ts, q - 0.25, q + 0.25)) for q in instantes[1:])
    entra = surge(ts, instantes[0], 0.8)
    for j in sorted(range(len(figuras)), key=lambda j: -abs(j - p)):
        dist = abs(j - p)
        if dist > 2.6:
            continue
        lado, perto = (1 if j > p else -1), min(dist, 1.0)
        x = centro[0] + lado * (perto * passos[0] + max(dist - 1, 0) * passos[1]) + (1 - entra) * 420
        lay = camada(figuras[j], (x, centro[1], escala * (1 - 0.2 * perto), 2, -lado * perto * 40, 0))
        luz = 1 - 0.5 * min(dist, 1.6) / 1.6
        if luz < 0.99:
            r, g, b, a = lay.split()
            lay = Image.merge("RGBA", [canal.point(lambda v, l=luz: int(v * l)) for canal in (r, g, b)] + [a])
        com_sombra(tela, com_alfa(lay, entra), raio=26, desvio=(12 * lado, 26), forca=0.5)
    return p


@functools.lru_cache(maxsize=1)
def _quadros_dos_mapas(c):
    """Cada mapa do território num cartão, com o título e a fonte embaixo."""
    saida = []
    for chave, origem, _ in MAPAS:
        titulo, img = c.mapas[chave]
        q = Image.new("RGB", (560, 650), CREME)
        q.paste(img.resize((520, 520), Image.LANCZOS), (20, 20))
        d = ImageDraw.Draw(q)
        d.rectangle((20, 20, 539, 539), outline=LINHA, width=2)
        d.text((280, 578), titulo.split(" a 4 km")[0], font=fonte("SemiBold", 31), fill=TINTA, anchor="mm")
        d.text((280, 618), origem, font=fonte("Regular", 25), fill=SUAVE, anchor="mm")
        saida.append(arredondar(q, 20))
    return saida


def cena_territorio(c, t):
    """As camadas públicas consultadas no ponto, o que sai do aparelho e os mapas do território, um por vez."""
    ts = t * c.seg
    camadas = [f["camada"].split(" (")[0].split(",")[0] for f in dados("territorio")["fontes"]]
    tela = c.fundo(zoom=1.1, px=-30, py=20, desfoque=24, brilho=0.42)
    cabecalho(tela, c, ts, "O ponto no território")
    _estante(tela, ts, _quadros_dos_mapas(c), [na_frase(c, *quando) for _, _, quando in MAPAS], (920, H / 2 + 14), 0.74,
             (232, 100))
    troca = ini_frase(c, 1) - 0.1
    lay, d = camada_texto()
    a = surge(ts, 0.4) * some(ts, troca, 0.35)
    quantas = round(len(camadas) * suave(entre(ts, 0.5, na_frase(c, 0, 0.5))))
    _escreve(d, (60, 178), str(quantas), fonte("Bold", 112), ACENTO_CLARO, a, "lm")
    _escreve(d, (60, 252), "camadas públicas no ponto", fonte("SemiBold", 26), CLARO, a, "lm")
    anda = lerp(0, 34 * (len(camadas) - 8), suave(entre(ts, 0.8, troca - 0.3)))
    for i, nome in enumerate(camadas):  # a lista sobe e some nas pontas
        y = 310 + 34 * i - anda
        _escreve(d, (60, y), nome, fonte("Regular", 23), AREIA,
                 a * min(entre(y, 292, 326), 1 - entre(y, 566, 606)), "lm")
    ent, (ano, mes, dia) = c.exemplo["entrada"], c.exemplo["coleta"][:10].split("-")
    ponto = "  ".join(f"{ent[k]:.2f}".replace(".", ",").replace("-", "−") for k in ("lat", "lon"))
    _escreve(d, (60, 210), "Só saem do aparelho", fonte("SemiBold", 30), CLARO, surge(ts, troca + 0.1), "lm")
    for i, (valor, nome) in enumerate(((ponto, "as coordenadas"), (f"{dia}/{mes}/{ano}", "a data da coleta"))):
        b = surge(ts, na_frase(c, 1, 0.45 + 0.28 * i), 0.4)
        y = 290 + 124 * i + 8 * (1 - b)
        forma(d, (60, y - 32, 402, y + 74), (14, 12, 10, 175), b, 18)
        _escreve(d, (84, y + 4), valor, fonte("Bold", 38), ACENTO_CLARO, b, "lm")
        _escreve(d, (84, y + 46), nome, fonte("Regular", 23), AREIA, b, "lm")
    tela.alpha_composite(lay)
    return _fechar(tela, c, ts)


def cena_laudo(c, t):
    """As páginas do laudo passam em 3D; a lupa mostra a fonte de um dos mapas."""
    ts, i_mapa = t * c.seg, [p[0] for p in PAGINAS].index("sintese")
    tela = c.fundo(zoom=1.1, px=-40, py=20, desfoque=22, brilho=0.42)
    cabecalho(tela, c, ts, "Laudo em PDF")
    mapa, volta = na_frase(c, 1, 0.3), ini_frase(c, 2) + 0.6
    quando = [lerp(0.3, mapa, i / i_mapa) for i in range(i_mapa + 1)]
    quando += [lerp(volta, c.seg - 0.6, (i + 0.35) / 2) for i in range(len(PAGINAS) - i_mapa - 1)]
    p = _estante(tela, ts, [c.laudo[n] for n, _, _ in PAGINAS], quando, (W / 2, H / 2 - 4), 0.335)
    e = surge(ts, na_frase(c, 1, 0.55), 0.7) * some(ts, volta, 0.4)
    if e > 0.01:
        nota, (x0, y0, x1, y1) = c.laudo_fonte
        pagina = c.laudo["sintese"]
        origem = projetar(pagina.width, pagina.height, (W / 2, H / 2 - 4, 0.335, 2, 0, 0),
                          [(u * pagina.width, v * pagina.height) for u, v in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))])
        pose = (W / 2, lerp(origem[0][1], 512, e), lerp(0.24, 0.6, e), 0, 0, 0)
        alvo = projetar(nota.width, nota.height, pose)
        lay, d = camada_texto()
        d.polygon([origem[3], origem[2], alvo[1], alvo[0]], fill=ACENTO + (round(60 * e),))
        d.line(origem + origem[:1], fill=ACENTO + (round(235 * e),), width=3)
        tela.alpha_composite(lay)
        com_sombra(tela, com_alfa(camada(nota, pose), e), raio=26, desvio=(0, 24), forca=0.6)
    a = surge(ts, 0.6) * (1 - e)
    if a > 0.01:
        nome, rotulo, _ = PAGINAS[min(round(p), len(PAGINAS) - 1)]
        lay, d = camada_texto()
        pilula(d, (W / 2, H - 74), f"{rotulo}  ·  página {c.numeros[nome]} de {c.exemplo['laudo']['paginas']}",
               fonte("SemiBold", 23), ((14, 12, 10, 215), CLARO), a, pad=(22, 12))
        tela.alpha_composite(lay)
    return _fechar(tela, c, ts)


def cena_desktop(c, t):
    """O aplicativo no navegador: a página inicial, o lote de fotos e as medidas de acerto."""
    ts, medidas = t * c.seg, ini_frase(c, 1)
    # tela, quando ela entra e as linhas marcadas nela (texto, quando)
    ordem = (("inicio", 0.0, ()), ("lote", na_frase(c, 0, 0.68), (("6 fotos escolhidas", na_frase(c, 0, 0.85)),)),
             ("acerto", medidas - 0.1, (("Acurácia top-1", medidas + 0.2), ("Kappa de Cohen", na_frase(c, 1, 0.37)))),
             ("matriz", na_frase(c, 1, 0.48), ()))
    img = None
    for nome, quando, marcas in ordem:
        a = surge(ts, quando, 0.4) if quando else 1.0
        if a < 0.01:
            break
        nova = c.desk[nome].copy()
        for texto, risca in marcas:
            x, y, w, h = next(linha[:4] for linha in c.linhas_desk[nome] if linha[4].startswith(texto))
            _caneta(nova, (x - 12, y, x + w + 12, y + h), surge(ts, risca, 0.45))
        img = nova if a > 0.99 else Image.blend(img, nova, a)
    e, perto = suave(entre(ts, 0.0, 1.6)), suave(entre(ts, medidas - 0.5, medidas + 0.9))
    tela = c.fundo(zoom=1.08, px=30, py=-40, desfoque=20, brilho=0.46)
    pose = (W / 2 + lerp(60, 0, e), lerp(H / 2 - 4, H / 2 - 18, perto), lerp(lerp(0.52, 0.56, e), 0.6, perto),
            lerp(6, 1, max(e * 0.5, perto)), lerp(16, 6, e) * (1 - 0.8 * perto), 0)
    com_sombra(tela, camada(c.navegador(img), pose), raio=34, desvio=(18, 36))
    _legendas(tela, c, ts, [(0.5, "O mesmo aplicativo, no navegador", ENDERECO + "/app"),
                            (medidas, "Lote e validação", "seis fotos simuladas, só para mostrar as medidas")], x0=58)
    return _fechar(tela, c, ts)


def cena_aparelhos(c, t):
    """Três telas em profundidades diferentes; o foco passa de uma para a outra com a fala."""
    ts = t * c.seg
    marcos = (ini_frase(c, 1) - 0.1, na_frase(c, 1, 0.74), ini_frase(c, 2) + 0.1)
    foco = (sum(suave(entre(ts, m - 0.3, m + 0.4)) for m in marcos[:2])
            - 2 * suave(entre(ts, marcos[2] - 0.4, marcos[2] + 0.5)))
    tela = c.fundo(zoom=1.15, px=0, py=30, desfoque=24, brilho=0.44)
    fones = [(c.telas["escuro"], 300, 16), (c.telas["historico"], 640, 0), (c.telas["credito"], 980, -16)]
    for i in sorted(range(3), key=lambda i: -abs(i - foco)):
        img, x, ry = fones[i]
        longe = min(1.0, abs(i - foco))
        lay = camada(c.celular(img), (x, H / 2 + 2, lerp(0.5, 0.42, longe), 3, ry, 0))
        com_sombra(tela, lay, raio=28, desvio=(16, 32), desfoque=5 * longe)
    inicios = (0.4, *marcos, c.seg)
    for ini, fim, (texto, sub, x0) in zip(inicios, inicios[1:], APARELHOS + APARELHOS[:1]):
        legenda(tela, texto, surge(ts, ini + 0.1) * some(ts, fim, 0.3), sub, x0=x0)
    return _fechar(tela, c, ts)


# -------------------------------------------------------- cartões de texto --
def cena_gancho(c, t):
    """Macro do solo, abertura do preto e texto no ritmo da voz; a promessa do fim fica no rodapé."""
    ts = t * c.seg
    tela = c.fundo(zoom=lerp(1.3, 1.52, t), px=lerp(-60, 20, t), py=lerp(30, -10, t),
                   desfoque=lerp(12, 4, suave(entre(ts, 0, 2.5))), brilho=0.42)
    s1, s2, s3 = (ini_frase(c, i) for i in (1, 2, 3))
    for texto, ini, fim in (("Olhe para o chão.", ini_frase(c, 0), s1), ("Milhares de anos de história", s1, s2)):
        a = surge(ts, ini, 0.5) * some(ts, fim, 0.3)
        texto_centro(tela, texto, H / 2 - 24, fonte("Bold", 78), CLARO + (255,), a, dy=18 * (1 - a),
                     espac=int(lerp(12, 1, a)))
    a = surge(ts, na_frase(c, 1, 0.55)) * some(ts, s2, 0.3)
    texto_centro(tela, "e quase ninguém sabe o nome deste solo", H / 2 + 50, fonte("Medium", 30), AREIA + (255,), a)

    sobe = -40 * surge(ts, s3, 0.6)
    pistas, f = ("uma foto", "o lugar", "o que você vê no campo"), fonte("SemiBold", 32)
    lay, d = camada_texto()
    larguras = [d.textlength(p, font=f) + 52 for p in pistas]
    x = W / 2 - (sum(larguras) + 2 * 44) / 2
    for i, (p, larg) in enumerate(zip(pistas, larguras)):
        a = surge(ts, na_frase(c, 2, (0.08, 0.2, 0.32)[i]) - 0.1, 0.4)
        if i:
            _escreve(d, (x - 22, H / 2 - 84 + sobe), "+", f, ACENTO_CLARO, a)
        pilula(d, (x + larg / 2, H / 2 - 84 + sobe + 10 * (1 - a)), p, f, (CREME + (240,), TINTA), a, pad=(26, 12))
        x += larg + 44
    tela.alpha_composite(lay)
    a = surge(ts, na_frase(c, 2, 0.68), 0.5)
    texto_centro(tela, "que solo é este?", H / 2 + 24 + sobe, fonte("Bold", 86), CLARO + (255,), a, dy=18 * (1 - a),
                 espac=int(lerp(10, 1, a)))

    a = surge(ts, s3, 0.6)
    if a > 0.01:
        lay, d = camada_texto()
        f1, f2 = fonte("Bold", 18), fonte("SemiBold", 26)
        texto = "o primeiro código libera 15 análises completas do solo"
        w = d.textlength(texto, font=f2) + d.textlength("ATÉ O FIM", font=f1) + 70
        x0, y = W / 2 - w / 2, H - 154 + 14 * (1 - a)
        forma(d, (x0, y - 28, x0 + w, y + 28), (14, 12, 10, 215))
        larg = pilula(d, (x0 + 8, y), "ATÉ O FIM", f1, (ACENTO, CLARO), pad=(14, 9), anchor="lm")
        d.text((x0 + 24 + larg, y), texto, font=f2, fill=CLARO + (255,), anchor="lm")
        tela.alpha_composite(com_alfa(lay, a))
    faixas(tela, suave(entre(ts, 0.0, 1.0)))
    return escurecer(tela, 1 - suave(entre(ts, 0.0, 0.8)))


def _simbolo(d, tipo, cx, cy, cor):
    """Desenho simples de cada custo: relógio, olho ou alfinete de mapa no lugar errado."""
    if tipo == "relogio":
        d.ellipse((cx - 34, cy - 34, cx + 34, cy + 34), outline=cor, width=5)
        d.line((cx, cy, cx, cy - 22), fill=cor, width=5)
        d.line((cx, cy, cx + 17, cy + 6), fill=cor, width=5)
    elif tipo == "olho":
        d.ellipse((cx - 44, cy - 24, cx + 44, cy + 24), outline=cor, width=5)
        d.ellipse((cx - 13, cy - 13, cx + 13, cy + 13), fill=cor)
    else:
        d.ellipse((cx - 22, cy - 38, cx + 22, cy + 6), outline=cor, width=5)
        d.line((cx - 17, cy - 4, cx, cy + 30, cx + 17, cy - 4), fill=cor, width=5)
        d.line((cx + 28, cy - 40, cx + 48, cy - 20), fill=cor, width=5)
        d.line((cx + 48, cy - 40, cx + 28, cy - 20), fill=cor, width=5)


@functools.lru_cache(maxsize=1)
def _solo_frio(c):
    """O fundo de solo quase sem cor: a cena do problema contrasta com a paleta quente da solução."""
    a = np.asarray(c.fundo(zoom=1.2, px=10, py=0, desfoque=16, brilho=0.36).convert("RGB"), np.float32)
    cinza = a.mean(axis=2, keepdims=True)
    a = (cinza + (a - cinza) * 0.22) * np.array([0.9, 0.95, 1.04], np.float32)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert("RGBA")


def cena_dor(c, t):
    """Três custos de não conhecer o solo, em cartões que entram com a fala."""
    ts, tela = t * c.seg, _solo_frio(c).copy()
    a = surge(ts, ini_frase(c, 0), 0.5)
    texto_centro(tela, "Hoje, conhecer um solo custa caro.", 150, fonte("Bold", 52), CLARO + (255,), a, dy=12 * (1 - a))
    cartoes = (("relogio", "Dias ou semanas", "de espera pelo laboratório", ini_frase(c, 1)),
               ("olho", "Cor no olho", "depende da luz e de quem olha", na_frase(c, 1, 0.47)),
               ("alfinete", "Coleta no lugar errado", "tempo, dinheiro e aula perdidos", ini_frase(c, 2)))
    lay, d = camada_texto()
    for (tipo, titulo, sub, quando), x in zip(cartoes, (240, 640, 1040)):
        a = surge(ts, quando, 0.5)
        if a > 0.01:
            y = 420 + 26 * (1 - a)
            d.rounded_rectangle((x - 180, y - 135, x + 180, y + 125), 22, fill=(20, 20, 24, round(215 * a)),
                                outline=(140, 140, 150, round(110 * a)), width=2)
            _simbolo(d, tipo, x, y - 62, (232, 126, 96, round(255 * a)))
            d.text((x, y + 22), titulo, font=fonte("SemiBold", 29), fill=rgba(CLARO, a), anchor="mm")
            d.text((x, y + 66), sub, font=fonte("Regular", 21), fill=rgba((210, 205, 200), a), anchor="mm")
    tela.alpha_composite(lay)
    return _fechar(tela, c, ts)


def capa(c):
    """Capa do vídeo, também usada na prévia do site nas redes: o nome, o celular com o resultado e o laudo."""
    tela = c.fundo(zoom=1.06, px=-30, desfoque=14, brilho=0.46)
    for nome, pose in (("agua", (1112, 352, 0.4, 2, -16, 7)), ("sintese", (1010, 356, 0.42, 2, -14, 2))):
        com_sombra(tela, camada(c.laudo[nome], pose), raio=26, desvio=(16, 26))
    resultado = c.achar(c.exemplo["classes"][0]["nome"], depois=c.pos["campos"]["resultado"]["y"])[1] + 10
    com_sombra(tela, camada(c.celular(c.tela_celular(resultado - 378)), (820, H / 2 + 4, 0.58, 2, -12, -2)), raio=34,
               desvio=(22, 36))
    lay, d = camada_texto()
    lay.alpha_composite(c.icone.resize((84, 84), Image.LANCZOS), (64, 176))
    for texto, y, peso, tam, cor in (("GeoMaker Solo", 330, "Bold", 74, CLARO),
                                     ("Da foto ao laudo do solo", 398, "SemiBold", 37, AREIA),
                                     ("classe provável, mapas, água e culturas", 452, "Regular", 27, (222, 207, 190))):
        d.text((64, y), texto, font=fonte(peso, tam), fill=cor + (255,), anchor="ls")
    tela.alpha_composite(lay)
    return tela.convert("RGB")


def cena_titulo(c, t):
    """Cartão de título: o nome entra com o espaçamento das letras fechando e o fundo ganhando foco."""
    ts = t * c.seg
    tela = c.fundo(zoom=1.06, px=-20, desfoque=lerp(28, 9, suave(entre(ts, 0.0, 2.0))), brilho=0.48)
    a = surge(ts, 0.3, 1.1)
    texto_centro(tela, "GeoMaker Solo", H / 2 - 38, fonte("Bold", 92), CLARO + (255,), a, dy=18 * (1 - a),
                 espac=int(lerp(14, 2, a)))
    b = surge(ts, ini_frase(c, 1), 0.6)
    texto_centro(tela, "Triagem de solos por imagem, com os critérios do SiBCS", H / 2 + 44, fonte("Medium", 30),
                 AREIA + (255,), b, dy=10 * (1 - b))
    texto_centro(tela, "Android e navegador  ·  análise sem internet  ·  laudo em PDF", H / 2 + 94,
                 fonte("Regular", 23), (214, 198, 180, 255), surge(ts, na_frase(c, 1, 0.6), 0.6))
    faixas(tela, suave(entre(ts, 0.0, 0.9)))
    return aproximar(escurecer(tela, 1 - suave(entre(ts, 0.0, 0.6))), 1 + 0.035 * suave(t))


@functools.lru_cache(maxsize=1)
def _amostras():
    """Uma cor de solo para cada um de 24 estudantes, da carta Munsell do app: do vermelho ao amarelo, sem gleização."""
    matizes = {"10R", "2.5YR", "5YR", "7.5YR", "10YR", "2.5Y"}
    fichas = [f["rgb"] for f in dados("munsell_fichas") if f["pg"] in matizes and 3 <= f["v"] <= 6 and 3 <= f["c"] <= 8]
    return [tuple(fichas[(i * 7 % 24) * len(fichas) // 24]) for i in range(24)]


def cena_escola(c, t):
    """A turma com as amostras, a BNCC, a licenciatura e a sequência de quatro aulas, no ritmo da fala."""
    ts = t * c.seg
    tela = c.fundo(zoom=1.12, px=20, py=-10, desfoque=24, brilho=0.38)
    a = surge(ts, ini_frase(c, 0), 0.5)
    texto_centro(tela, "Na sala de aula", 146, fonte("Bold", 56), CLARO + (255,), a, dy=12 * (1 - a))
    texto_centro(tela, "a turma no pátio, cada estudante com uma amostra na mão", 198, fonte("Regular", 25),
                 AREIA + (255,), surge(ts, na_frase(c, 0, 0.4)))
    lay, d = camada_texto()
    for i, cor in enumerate(_amostras()):
        a = surge(ts, na_frase(c, 0, 0.38) + 0.07 * i, 0.4)
        x, y, r = W / 2 + 84 * (i % 12 - 5.5), 350 + 92 * (i // 12), 30 * (0.5 + 0.5 * a)
        a *= some(ts, ini_frase(c, 1), 0.4)
        forma(d, (x - r - 3, y - r - 3, x + r + 3, y + r + 3), CREME, a)
        forma(d, (x - r, y - r, x + r, y + r), cor, a)
    grupos = ((1, 262, "BNCC, ensino médio", ("Ciências Humanas", "Ciências da Natureza", "Matemática"), 24),
              (2, 374, "Licenciatura em Geografia",
               ("pedologia", "cartografia", "estatística", "educação ambiental", "extensão"), 22))
    for i, y, rotulo, itens, tam in grupos:
        _escreve(d, (W / 2, y), rotulo, fonte("SemiBold", 23), ACENTO_CLARO, surge(ts, ini_frase(c, i)))
        f = fonte("Medium", tam)
        larguras = [d.textlength(x, font=f) + 40 for x in itens]
        x = W / 2 - (sum(larguras) + 14 * (len(itens) - 1)) / 2
        for j, (item, larg) in enumerate(zip(itens, larguras)):
            a = surge(ts, na_frase(c, i, 0.3 + 0.55 * j / (len(itens) - 1)) - 0.3, 0.35)
            pilula(d, (x + larg / 2, y + 46 + 8 * (1 - a)), item, f, (CREME + (240,), TINTA), a, pad=(20, 11))
            x += larg + 14
    _escreve(d, (W / 2, 488), "Uma sequência possível em quatro aulas", fonte("SemiBold", 23), ACENTO_CLARO,
             surge(ts, ini_frase(c, 3)))
    xs, marcos = (250, 510, 770, 1030), [na_frase(c, 3, f) for f in (0.42, 0.55, 0.7, 0.82)]
    if ts > marcos[0]:
        d.line((xs[0], 546, lerp(xs[0], xs[3], entre(ts, marcos[0], marcos[3])), 546), fill=ACENTO_CLARO + (200,),
               width=4)
    for j, (x, passo) in enumerate(zip(xs, ("Coletar", "Comparar com a carta", "Mapear", "Debater a incerteza"))):
        a = surge(ts, marcos[j] - 0.15, 0.35)
        r = 24 * (0.6 + 0.4 * a)
        forma(d, (x - r, 546 - r, x + r, 546 + r), (255, 230, 210), a)
        forma(d, (x - r + 3, 549 - r, x + r - 3, 543 + r), ACENTO, a)
        _escreve(d, (x, 546), str(j + 1), fonte("Bold", 24), CLARO, a)
        _escreve(d, (x, 602), passo, fonte("Medium", 24), CLARO, a)
    tela.alpha_composite(lay)
    return _fechar(tela, c, ts)


def cena_oferta(c, t):
    """A promessa do começo: o contador até 15, ao lado da tela de créditos do app."""
    ts, x0 = t * c.seg, 880
    tela = c.fundo(zoom=1.1, px=-10, py=0, desfoque=24, brilho=0.4)
    e = surge(ts, 0.0, 0.9)
    pose = (lerp(-220, W * 0.25, e), H / 2 + 6, 0.5, 3, lerp(30, 12, e), lerp(-4, -1, e))
    com_sombra(tela, camada(c.celular(c.telas["creditos"]), pose), raio=28, desvio=(22, 32))
    s1 = ini_frase(c, 1)
    lay, d = camada_texto()
    _escreve(d, (x0, H / 2 - 20), "a promessa do começo", fonte("SemiBold", 44), CLARO,
             surge(ts, ini_frase(c, 0), 0.4) * some(ts, s1, 0.3))
    n = round(15 * suave(entre(ts, s1, s1 + 1.0)))
    brilho = (1 - entre(ts, s1 + 1.0, s1 + 1.6)) * (n == 15)
    _escreve(d, (x0, 212), str(n), fonte("Bold", 190), tuple(round(lerp(v, 255, brilho)) for v in ACENTO_CLARO),
             surge(ts, s1, 0.3))
    _escreve(d, (x0, 318), "análises completas", fonte("SemiBold", 40), CLARO, surge(ts, s1 + 0.6))
    _escreve(d, (x0, 362), "no primeiro código", fonte("Medium", 28), AREIA, surge(ts, s1 + 0.9))
    itens, f = ("classe", "estatística", "mapas", "água", "culturas", "laudo"), fonte("Medium", 23)
    for linha in range(2):
        grupo = itens[3 * linha:3 * linha + 3]
        larguras = [d.textlength(x, font=f) + 36 for x in grupo]
        x = x0 - (sum(larguras) + 24) / 2
        for j, (item, larg) in enumerate(zip(grupo, larguras)):
            a = surge(ts, na_frase(c, 2, 0.25 + 0.12 * (3 * linha + j)) - 0.2, 0.35)
            pilula(d, (x + larg / 2, 420 + 50 * linha + 6 * (1 - a)), item, f, (CREME + (240,), TINTA), a, pad=(18, 9))
            x += larg + 12
    a = surge(ts, ini_frase(c, 3) + 0.3, 0.4)
    pilula(d, (x0, 542 + 8 * (1 - a)), "Pedir chave no WhatsApp", fonte("SemiBold", 27),
           (VERDE_WHATS, (255, 255, 255)), a, pad=(30, 13))
    _escreve(d, (x0, 594), "cada nova chave soma mais 15", fonte("Medium", 24), AREIA, surge(ts, na_frase(c, 3, 0.75)))
    _escreve(d, (x0, 634), "baixar o laudo ou exportar não gasta crédito", fonte("Regular", 23), (214, 198, 180),
             surge(ts, ini_frase(c, 4)))
    tela.alpha_composite(lay)
    return _fechar(tela, c, ts)


def cena_convite(c, t):
    """Três degraus (hoje, amanhã, próxima aula) e a ressalva de triagem."""
    ts = t * c.seg
    tela = c.fundo(zoom=1.06, px=0, py=10, desfoque=22, brilho=0.38)
    lay, d = camada_texto()
    degraus = (("HOJE", "fotografe um solo", 0.0), ("AMANHÃ", "compare com a carta Munsell", 0.3),
               ("NA PRÓXIMA AULA", "a turma inteira no mapa", 0.58))
    for j, (rotulo, texto, quando) in enumerate(degraus):
        a = surge(ts, na_frase(c, 0, quando))
        x, y = 300 + 70 * j + 20 * (1 - a), 170 + 92 * j
        w = pilula(d, (x, y), rotulo, fonte("Bold", 20), (ACENTO, CLARO), a, pad=(16, 10), anchor="lm")
        _escreve(d, (x + w + 20, y), texto, fonte("SemiBold", 38), CLARO, a, "lm")
    a = surge(ts, ini_frase(c, 1), 0.5)
    y = 510 + 10 * (1 - a)
    d.rounded_rectangle((250, y - 62, 1030, y + 62), 20, fill=(14, 12, 10, round(205 * a)),
                        outline=ACENTO_CLARO + (round(150 * a),), width=2)
    forma(d, (282, y - 24, 330, y + 24), ACENTO_CLARO, a)
    forma(d, (286, y - 20, 326, y + 20), (14, 12, 10), a)
    _escreve(d, (306, y + 1), "i", fonte("Bold", 30), ACENTO_CLARO, a)
    _escreve(d, (356, y - 18), "É triagem: não substitui o laboratório.", fonte("SemiBold", 30), CLARO, a, "lm")
    _escreve(d, (356, y + 24), "Mostra onde coletar e o que confirmar.", fonte("Regular", 26), AREIA, a, "lm")
    tela.alpha_composite(lay)
    return _fechar(tela, c, ts)


def cena_final(c, t):
    """Cartão final: ícone, nome, endereço, versão, autoria e contato público."""
    ts, autor = t * c.seg, dados("autor")
    tela = c.fundo(zoom=1.04, px=0, desfoque=26, brilho=0.36)
    a = surge(ts, 0.0, 0.8)
    tela.alpha_composite(com_alfa(c.icone.resize((96, 96), Image.LANCZOS), a),
                         (W // 2 - 48, round(H / 2 - 196 + 12 * (1 - a))))
    texto_centro(tela, "GeoMaker Solo", H / 2 - 62, fonte("Bold", 64), CLARO + (255,), a, dy=12 * (1 - a))
    lay, d = camada_texto()
    pilula(d, (W / 2, H / 2 + 8), ENDERECO, fonte("SemiBold", 31), (ACENTO, (255, 255, 255)), surge(ts, 0.5, 0.6),
           pad=(28, 12))
    tela.alpha_composite(lay)
    texto_centro(tela, f"versão {c.versao}  ·  Android 7.0 ou mais novo e navegador  ·  código no GitHub", H / 2 + 78,
                 fonte("Medium", 25), AREIA + (255,), surge(ts, 1.0, 0.6))
    texto_centro(tela, f"{autor['autor']}  ·  ORCID {autor['orcid']}  ·  WhatsApp {autor['whatsapp']}", H / 2 + 120,
                 fonte("Regular", 23), (214, 198, 180, 255), surge(ts, 1.4, 0.6))
    faixas(tela)
    return escurecer(tela, suave(entre(ts, c.seg - 0.9, c.seg - 0.1)))
