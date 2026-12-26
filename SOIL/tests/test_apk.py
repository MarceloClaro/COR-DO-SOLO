"""Testes do app offline (APK e /app do site): créditos, estatística, laudo em PDF, lote e validação.

    cd SOIL && python -m pytest -q tests/test_apk.py

Os testes de unidade em JavaScript ficam em tests/js/ (node --test). Aqui eles são
executados, e o resultado do app é conferido contra o motor Python e por leitores de
PDF independentes (pypdf e pdftotext).
"""
import base64
import contextlib
import csv
import datetime
import functools
import hashlib
import http.server
import io
import json
import math
import pathlib
import re
import shutil
import subprocess
import threading
import zipfile

import numpy as np
import pytest
from PIL import Image
from PIL.TiffImagePlugin import IFDRational

from avaliar import linhas_csv, processar
from geomaker_solo import agro as AG
from geomaker_solo import analisar_pixels
from geomaker_solo import laudo as laudo_md
from geomaker_solo import territorio as T
from geomaker_solo.cor import ganhos_branco, lab_para_linear, linear_para_srgb, rgb_da_notacao, rgb_para_lab
from geomaker_solo.dados import AGRO, AJUSTE_ET0, CALIBRACAO, TERRITORIO
from geomaker_solo.imagem import abrir_imagem, reduzir
from geomaker_solo.pesquisa import CAMPOS, avaliar, registro, sha256

SOIL = pathlib.Path(__file__).resolve().parents[1]
REPO = SOIL.parent
WEB = SOIL / "web"
NODE = shutil.which("node")
precisa_node = pytest.mark.skipif(NODE is None, reason="Node.js não instalado")


def _node(*args, entrada=None, timeout=240):
    r = subprocess.run(
        [NODE, *map(str, args)], capture_output=True, text=True, input=entrada, timeout=timeout, cwd=SOIL, check=False
    )
    assert r.returncode == 0, r.stdout[-4000:] + r.stderr[-4000:]
    return r.stdout


def _foto(notacao, semente=0, forma=(90, 120)):
    rng = np.random.default_rng(semente)
    img = np.array(rgb_da_notacao(notacao), float) + rng.normal(0, 5, forma + (3,))
    return np.clip(img, 0, 255).astype(np.uint8)


def _png(rgb):
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, "PNG")
    return buf.getvalue()


def _jpeg(img, lado=480):
    p = img.copy()
    p.thumbnail((lado, lado))
    buf = io.BytesIO()
    p.save(buf, "JPEG", quality=80)
    return buf.getvalue(), p.size


def _contraste(frente, fundo):
    """Contraste da WCAG entre duas cores "rgb(r, g, b)" do navegador."""
    def luz(cor):
        canais = [int(x) / 255 for x in re.findall(r"\d+", cor)[:3]]
        r, g, b = (x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in canais)
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    claro, escuro = sorted((luz(frente), luz(fundo)), reverse=True)
    return (claro + 0.05) / (escuro + 0.05)


def _corrido(texto):
    """Texto sem quebras de linha: uma frase do laudo pode quebrar em qualquer palavra."""
    return re.sub(r"\s+", " ", texto).strip()


def _texto_pdf(caminho):
    """Texto do PDF por dois leitores independentes; o pypdf em modo estrito falha em PDF malformado.
    Devolve o leitor, o texto corrido do pypdf e o do pdftotext (com as páginas separadas por \f)."""
    pypdf = pytest.importorskip("pypdf")  # requirements-ferramentas.txt
    leitor = pypdf.PdfReader(str(caminho), strict=True)
    paginas = [p.extract_text() for p in leitor.pages]
    pdftotext = ""
    if shutil.which("pdftotext"):
        pdftotext = subprocess.run(
            ["pdftotext", "-layout", str(caminho), "-"], capture_output=True, text=True, check=True
        ).stdout
    return leitor, _corrido("\n".join(paginas)), pdftotext


def _texto_por_celula(caminho):
    """Texto do PDF na ordem em que foi escrito: a citação quebrada dentro da célula de um quadro continua inteira."""
    if not shutil.which("pdftotext"):
        return _texto_pdf(caminho)[1]
    texto = _corrido(subprocess.run(["pdftotext", "-raw", str(caminho), "-"], capture_output=True, text=True,
                                    check=True).stdout)
    # cabeçalho e pé de página cortariam a referência que passa de uma página para a outra
    return re.sub(r"GeoMaker Solo · Laudo \S+(?: \d+)? Prof\. Marcelo Claro · ORCID \S+ · GeoMaker Solo \S+ ?", "",
                  texto)


def _citacoes(texto, chaves_conhecidas=()):
    """Chaves "Autor, ano" citadas num texto pelo sistema autor-data da ABNT NBR 10520:
    (Autor, 2018), (Autor, 2012a, 2012b; Outro; Mais, 2005) e Autor (2018), Um e Outro (2004)."""
    ano, chaves = r"\d{4}[a-z]?", set()
    for chave in chaves_conhecidas:   # entidade de nome composto na frase: "Embrapa Solos (2026)"
        nome, a = chave.rsplit(", ", 1)
        if " " in nome and "et al." not in nome and ";" not in nome and f"{nome} ({a})" in texto:
            texto = texto.replace(f"{nome} ({a})", " ")
            chaves.add(chave)
    for grupo in re.findall(r"\(([^()]*?\d{4}[a-z]?)\)", texto):
        autores = []   # "Sharma; Wu; Dalal, 2005": os autores de uma obra também são separados por ponto e vírgula
        for parte in grupo.split("; "):
            pedacos = parte.split(", ")
            anos = [x for x in pedacos if re.fullmatch(ano, x)]
            autores.append(", ".join(x for x in pedacos if not re.fullmatch(ano, x)))
            if anos:
                if all(x and x[0].isupper() for x in autores):
                    chaves.update("; ".join(autores) + ", " + a for a in anos)
                autores = []
    for autor, a in re.findall(
        r"((?:[A-ZÁÉÍÓÚ][\w.-]+)(?: et al\.|(?:, [A-ZÁÉÍÓÚ][\w.-]+)* e [A-ZÁÉÍÓÚ][\w.-]+)?) \((" + ano + r")\)", texto
    ):
        nomes = autor.replace(" e ", ", ").split(", ")
        chaves.add("; ".join(nomes) + ", " + a)
    return chaves


# Amostras sintéticas para o lote: (arquivo, notação Munsell, umidade, textura, lat, lon, classe_ref, munsell_umida_ref)
LOTE = [
    ("lv1.png", "2.5YR 3/6", "umido", "argilosa", -15.78, -47.93, "LV", "2.5YR 3/6"),
    ("lv2.png", "10R 3/6", "umido", "muito_argilosa", -16.50, -49.20, "LV", "10R 3/6"),
    ("la1.png", "10YR 5/6", "umido", "argilosa", -3.10, -60.00, "LA", "10YR 5/6"),
    ("rq1.png", "10YR 7/3", "seco", "arenosa", -5.18, -40.68, "RQ", ""),
    ("gx1.png", "5Y 5/1", "umido", "argilosa", -19.00, -57.60, "GX", "5Y 4/1"),
    ("pv1.png", "5YR 4/6", "umido", "media", -23.50, -46.60, "PVA", "5YR 4/6"),
]


# ------------------------------------------------------------------ unidade --
@precisa_node
def test_testes_de_unidade_em_javascript():
    """Créditos por chave prima, estatística de pesquisa e gerador de PDF (tests/js/*.test.js)."""
    arquivos = sorted((SOIL / "tests" / "js").glob("*.test.js"))
    assert len(arquivos) >= 3
    saida = _node("--test", *arquivos)
    assert re.search(r"# fail 0\b", saida), saida[-3000:]


# ------------------------------------------------- paridade com o Python --
@precisa_node
def test_validacao_e_registro_iguais_ao_app_streamlit(tmp_path):
    registros, casos = [], []
    for i, (arq, notacao, umid, tex, lat, lon, ref, mref) in enumerate(LOTE):
        rgb = _foto(notacao, semente=i)
        perfil = {"argila_a": 18, "argila_b": 42} if i in (0, 5) else {}
        res = analisar_pixels(rgb, lat, lon, umid, tex, horizonte="B", profundidade_cm=70, **perfil)
        extra = {"classe_ref": ref, "munsell_umida_ref": mref, "observacao": f"ponto {i}, teste"}
        registros.append(registro(res, arq[:-4], arq, sha256(_png(rgb)), extra))
        casos.append(
            {
                "rgb": rgb.reshape(-1).tolist(),
                "larg": rgb.shape[1],
                "alt": rgb.shape[0],
                "opcoes": {
                    "lat": lat,
                    "lon": lon,
                    "umidade": umid,
                    "textura": tex,
                    "horizonte": "B",
                    "profundidade_cm": 70,
                    **perfil,
                },
                "amostra": arq[:-4],
                "arquivo": arq,
                "sha256": registros[-1]["sha256"],
                "extra": extra,
            }
        )
    # uma referência Munsell malformada não derruba a validação
    registros[0]["munsell_seca_ref"] = "5YR4-6"
    entrada = tmp_path / "entrada.json"
    entrada.write_text(json.dumps({"registros": registros, "casos": casos}, ensure_ascii=False), encoding="utf-8")
    js = json.loads(_node(SOIL / "tests" / "pesquisa_paridade.js", entrada))

    py = avaliar(registros)
    mj = js["metricas"]
    assert mj["n_amostras"] == py["n_amostras"]
    cp, cj = py["classificacao"], mj["classificacao"]
    assert cj["rotulos"] == cp["rotulos"]
    assert cj["matriz"] == cp["matriz"]
    for ch in ("acuracia_top1", "acuracia_top3", "kappa", "estabilidade_media_acertos", "estabilidade_media_erros",
               "acuracia_ordem", "acuracia_ponderada", "kappa_ponderado", "brier", "n_brier"):
        assert cj[ch] == pytest.approx(cp[ch], abs=1e-12), ch
    assert cj["ic95_top1"] == pytest.approx(list(cp["ic95_top1"]), abs=1e-12)
    assert cj["ic95_ordem"] == pytest.approx(list(cp["ic95_ordem"]), abs=1e-12)
    assert cj["calibracao"]["ece"] == pytest.approx(cp["calibracao"]["ece"], abs=1e-12)
    for fj, fp in zip(cj["calibracao"]["faixas"], cp["calibracao"]["faixas"]):
        assert fj == pytest.approx(fp, abs=1e-12)
    for c, v in cp["por_classe"].items():
        for ch in ("n_ref", "precisao", "revocacao", "f1"):
            assert cj["por_classe"][c][ch] == pytest.approx(v[ch], abs=1e-12), (c, ch)
    for estado, m in py["cor"].items():
        for ch, v in m.items():
            assert mj["cor"][estado][ch] == pytest.approx(v, abs=1e-9), (estado, ch)
    assert mj["referencias_invalidas"] == [list(x) for x in py["referencias_invalidas"]]

    # o CSV do app offline tem as mesmas colunas e os mesmos valores do CSV do Streamlit
    linhas = list(csv.DictReader(io.StringIO(js["csv"])))
    assert list(linhas[0].keys())[:len(CAMPOS)] == CAMPOS
    for lj, rp in zip(linhas, registros):
        for k, v in rp.items():
            if v is None or v == "":
                assert lj[k] == "", k
            elif isinstance(v, bool):
                assert lj[k] == str(v), k
            elif isinstance(v, (int, float)):
                assert float(lj[k]) == pytest.approx(v, abs=1e-9), k
            else:
                assert lj[k] == str(v), k

    # o registro feito pelo motor JS bate com o do motor Python para a mesma foto
    for rj, rp in zip(js["registros_js"], registros):
        for k in ("classe_1", "classe_2", "classe_3", "munsell_medida", "munsell_umida", "munsell_seca", "bioma",
                  "confianca", "horizonte", "pixels_validos", "pixels_total", "sha256", "amostra", "classe_ref",
                  "argila_a", "argila_b", "conjunto_tipo", "textura_origem", "profundidade_solo", "drenagem",
                  "estrutura", "cerosidade", "relevo", "luz", "perfil_cor", "ordem_1"):
            assert rj[k] == rp[k], k
        for k in ("prob_1", "prob_2", "umida_h", "umida_v", "umida_c", "L", "a", "b", "argila_est", "v_pct_est",
                  "relacao_textural", "sigma_cor", "prob_outras", "prob_ordem_1", "acerto_medido"):
            assert rj[k] == pytest.approx(rp[k], abs=1e-3), k
        assert rj["estabilidade"] == pytest.approx(rp["estabilidade"], abs=0.02)


# ------------------------------------------------------------ relatórios --
def _territorio_de_teste():
    """Levantamento do ponto de teste (respostas gravadas) e mapas sintéticos, como o app monta com internet."""
    resp = json.loads((SOIL / "tests" / "territorio" / "respostas.json").read_text(encoding="utf-8"))
    urls = {c["url"]: c["id"] for c in T.consultas(-5.26, -40.78, "CE", datetime.date(2026, 12, 11))}
    lev = T.levantar(-5.26, -40.78, buscar=lambda u, lim: resp[urls[u]], hoje=datetime.date(2026, 12, 11))
    lev["quando"] = "2026-12-11T10:05:00Z"

    def b64(im):
        buf = io.BytesIO()
        im.convert("RGB").save(buf, "JPEG", quality=80)
        return base64.b64encode(buf.getvalue()).decode()
    imagens = {}
    for m, cor in zip(T.MAPAS["wms"], [(240, 128, 128), (120, 180, 220), (230, 200, 60), (110, 170, 80)]):
        mapa = Image.new("RGB", (512, 512), cor)
        imagens[m["id"]] = {
            "titulo": m["titulo"],
            "fonte": m["fonte"],
            "jpeg_b64": b64(mapa),
            "largura": 512,
            "altura": 512,
        }
        if m["legenda"]:
            leg = Image.open(SOIL / "tests" / "territorio" / "legenda_pedologia.png").convert("RGBA")
            px = list(leg.tobytes())
            y0 = T.inicio_ultima_secao(px, *leg.size)
            corte = leg.crop((0, y0, T.largura_util(px, leg.size[0], leg.size[1], y0), leg.size[1]))
            imagens[m["id"]]["legenda"] = {"jpeg_b64": b64(corte), "largura": corte.size[0], "altura": corte.size[1]}
    lado = 61
    geo = {"lado": lado, "mpp": 38.0, "c": 30}
    grade = [320 + 0.05 * 38 * j + 25 * math.sin(i / 9) for i in range(lado) for j in range(lado)]
    terreno = T.terreno(grade, geo)
    for modo, titulo in (("topografia", "Mapa topográfico"), ("declive", "Mapa de declive")):
        im = Image.frombytes("RGBA", (lado, lado), bytes(T.imagem_terreno(grade, geo, modo))).resize((300, 300))
        imagens[modo] = {
            "titulo": titulo,
            "fonte": T.MAPAS["terreno"]["fonte"],
            "jpeg_b64": b64(im),
            "largura": 300,
            "altura": 300,
        }
    return {"lev": lev, "terreno": terreno, "imagens": imagens}


@precisa_node
def test_laudo_completo_e_relatorio_de_validacao_em_pdf(tmp_path):
    img = abrir_imagem(str(REPO / "imagens" / "solo3.jpg"))
    rgb = reduzir(img)
    jpeg, (fw, fh) = _jpeg(img)
    casos = [{"rgb": rgb.reshape(-1).tolist(), "larg": rgb.shape[1], "alt": rgb.shape[0],
              "opcoes": {"lat": -5.18, "lon": -40.68, "umidade": "seco", "textura": "media", "horizonte": "B",
                         "profundidade_cm": 80, "simulacoes": 1000, "argila_a": 12, "argila_b": 14},
              "amostra": "Quixadá P3-Bi", "observacao": "Barranco de estrada, 80 cm", "arquivo": "solo3.jpg",
              "sha256": sha256((REPO / "imagens" / "solo3.jpg").read_bytes()), "precisao_gps_m": 7,
              "cultura": "Caju", "analise": {"v_pct": 38, "ctc_t": 5.1, "ph": 5.3, "m_pct": 25, "argila": 22},
              "foto": {"jpeg_b64": base64.b64encode(jpeg).decode(), "largura": fw, "altura": fh},
              "territorio": _territorio_de_teste()}]
    for i, (arq, notacao, umid, tex, lat, lon, ref, mref) in enumerate(LOTE):
        r = _foto(notacao, semente=i)
        casos.append(
            {
                "rgb": r.reshape(-1).tolist(),
                "larg": r.shape[1],
                "alt": r.shape[0],
                "opcoes": {"lat": lat, "lon": lon, "umidade": umid, "textura": tex},
                "amostra": arq[:-4],
                "arquivo": arq,
                "sha256": sha256(_png(r)),
                "extra": {"classe_ref": ref, "munsell_umida_ref": mref},
            }
        )
    entrada = tmp_path / "casos.json"
    entrada.write_text(json.dumps({"casos": casos, "saida": str(tmp_path)}), encoding="utf-8")
    resumo = json.loads(_node(SOIL / "tests" / "gerar_relatorios.js", entrada))
    autor = json.loads((SOIL / "dados" / "autor.json").read_text(encoding="utf-8"))

    # laudo completo da foto real (a mesma do vídeo), no formato de relatório técnico da ABNT NBR 10719
    laudo = resumo["laudos"][0]
    assert laudo["classe"] == "Neossolo Litólico" and laudo["classe_sibcs"] == "NEOSSOLO LITÓLICO (RL)"
    assert re.fullmatch(r"GMS-LT-20261211-[0-9A-F]{8}", laudo["codigo"])
    leitor, txt, txt2 = _texto_pdf(tmp_path / "laudo_0.pdf")
    assert 18 <= len(leitor.pages) <= 40
    info = leitor.metadata
    assert "Laudo" in info.title and info.author == "Prof. Marcelo Claro" and "SiBCS" in info["/Keywords"]
    for trecho in (
        "LAUDO DE TRIAGEM DE SOLO",
        "Quixadá P3-Bi",
        "Barranco de estrada",
        "SHA-256",
        "Identificação",
        "Caatinga",
        "Mapa",
        "Cor Munsell",
        "NEOSSOLO LITÓLICO (RL)",
        "Monte Carlo",
        "1.000 simulações",
        "IC 95%",
        "Entropia",
        "Sensibilidade",
        "Composição provável",
        "Argila",
        "Silte",
        "Areia",
        "Matéria orgânica",
        "pH",
        "CTC",
        "Aptidão",
        "Caju",
        "Correção do solo",
        "Calagem",
        "Gessagem",
        "PRNT",
        "Micronutrientes",
        "N (kg/ha)",
        "análise de laboratório",
        "Limites desta triagem",
        "REFERÊNCIAS",
        "0000-0001-8996-2887",
        "Conjunto de predição",
        # a chance, a conta aberta e o acerto medido em perfis reais; as calibrações por causa do celular
        "Ordem (1º nível)",
        "Outra classe, fora da lista",
        "O que esperar desta resposta",
        "3.021 perfis",
        "Conta da classificação das três classes mais prováveis",
        "Calibração da cor do celular",
        "Contraprova",
        "Com a folha branca na foto",
        "relação textural",
        "não atende",
        "Mapa do Registro de Imóveis",
        "ONR",
        "Reserva Legal",
        "Embargos",
        "Sítios arqueológicos",
        "Terras indígenas",
        "Faixa de fronteira",
        "-5.18000",
        # ABNT: elementos do relatório técnico, resumo com palavras-chave, sumário e formulário de identificação
        "RESUMO",
        "Palavras-chave: solos; classificação de solos; SiBCS;",
        "SUMÁRIO",
        "INTRODUÇÃO",
        "MATERIAL E MÉTODOS",
        "CARACTERIZAÇÃO DO LOCAL",
        "RESULTADOS",
        "APTIDÃO AGRÍCOLA E CORREÇÃO DO SOLO",
        "CONSIDERAÇÕES FINAIS",
        "FORMULÁRIO DE IDENTIFICAÇÃO",
        "Código de identificação: " + laudo["codigo"],
        "Como citar o aplicativo",
        "ABNT NBR 10719",
        "ABNT NBR 6023",
        "Autor do método e do aplicativo GeoMaker Solo",
        # IBGE: tabelas, quadros e figuras numerados, com fonte; coordenadas com hemisfério e datum
        "Tabela 1 –",
        "Quadro 1 –",
        "Figura 1 –",
        "Fonte: ",
        "sinais convencionais utilizados",
        "SIRGAS 2000",
        "5°10'48,0\" S, 40°40'48,0\" W",
        "Normas de apresentação tabular",
        # Embrapa: classe com símbolo, granulometria em g/kg, confirmação em laboratório, projeto independente
        "Símbolo",
        "g/kg",
        "Manual de métodos de análise de solo",
        "sem vínculo com a Embrapa",
    ):
        assert trecho in txt, trecho
    assert "Página 1 de" not in txt, "a paginação é a da ABNT: número no alto, à direita"
    assert "Mineralogia provável" in txt and "difratometria" in txt, "mineralogia sai mesmo sem internet"
    assert "das camadas e dos mapas do território não foi feito" in txt, "sem internet, o laudo diz que não levantou"
    assert "Mapas do território no laudo e motivo de cada ausência" in txt and txt.count("levantamento não feito") == 8
    assert laudo["bytes"] < 1_500_000

    # página a página (pdftotext): pré-textuais contadas e não numeradas; a numeração começa na introdução
    paginas = txt2.split("\f")[:len(leitor.pages)]
    corridas = [_corrido(x) for x in paginas]
    assert "NEOSSOLO LITÓLICO" in corridas[0] and "Calagem" in _corrido(txt2), "pdftotext lê o mesmo PDF"
    assert corridas[0].startswith("GEOMAKER") and corridas[0].endswith("2026") and "Prof. Marcelo Claro" in corridas[0]
    assert "RESUMO" in corridas[1] and "SUMÁRIO" in corridas[2] and "1 INTRODUÇÃO" in corridas[3]
    cabeca = "GeoMaker Solo · Laudo " + laudo["codigo"]
    for n, pagina in enumerate(corridas, start=1):
        if n == 1:
            assert cabeca not in pagina, "folha de rosto sem cabeçalho"
            continue
        assert pagina.startswith(cabeca), f"cabeçalho da página {n}"
        assert pagina.endswith(
            "Prof. Marcelo Claro · ORCID 0000-0001-8996-2887 · GeoMaker Solo " + autor["versao"]
        ), f"autoria no pé da página {n}"
        numero = re.match(re.escape(cabeca) + r" (\d+) ", pagina)
        assert (int(numero.group(1)) if numero else None) == (n if n >= 4 else None), f"número da página {n}"
    resumo_txt = corridas[1].split("RESUMO", 1)[1].split("Palavras-chave:")[0]
    assert 150 <= len(resumo_txt.split()) <= 500, "resumo de 150 a 500 palavras (NBR 6028)"
    # o sumário aponta para a página em que cada seção realmente está
    entradas = re.findall(r"^ *((?:\d+(?:\.\d+)*)?) *(\S.*?) {2,}(\d+) *$", paginas[2], flags=re.M)
    assert len(entradas) >= 20 and entradas[0] == ("1", "INTRODUÇÃO", "4")
    for numero, titulo, pagina in entradas:
        assert _corrido(numero + " " + titulo) in corridas[int(pagina) - 1], f"{numero} {titulo}: página {pagina}"
    assert [e[1] for e in entradas][-3:] == ["REFERÊNCIAS", "APÊNDICE A – MEMORIAL DE CÁLCULO E VERIFICAÇÃO",
                                             "FORMULÁRIO DE IDENTIFICAÇÃO"]
    assert f"Número de páginas {len(leitor.pages)}" in corridas[-1]
    # a foto da amostra é a Figura 1
    assert len(leitor.pages[0].images) == 1, "a foto da amostra vai no laudo"
    com_foto = [k for k, pg in enumerate(leitor.pages) if b" Do" in pg.get_contents().get_data()]
    assert len(com_foto) == 1 and "Figura 1 – Fotografia da amostra" in corridas[com_foto[0]]

    def confere_citacoes(texto):
        """NBR 10520 e 6023: toda citação tem a sua referência, e a lista só traz o que foi citado."""
        # o apêndice vem depois da lista e também cita
        antes, _, depois = texto.rpartition(" REFERÊNCIAS ")
        lista, _, apendice = depois.partition(" APÊNDICE A – ")
        corpo = antes + " " + apendice.split("FORMULÁRIO DE IDENTIFICAÇÃO")[0]
        # sem espaços nem hífens: um endereço longo quebra a linha no meio, e o pdftotext junta a palavra hifenizada
        lista = re.sub(r"[\s-]", "", lista)
        conhecidas = {r["chave"]: re.sub(r"[\s-]", "", r["texto"]) for r in resumo["referencias"]}
        citadas = _citacoes(corpo, conhecidas)
        assert citadas <= set(conhecidas), f"citação sem referência: {citadas - set(conhecidas)}"
        for chave, ref in conhecidas.items():
            assert (ref in lista) == (chave in citadas), f"{chave}: citada={chave in citadas}, na lista={ref in lista}"
        # ordem alfabética
        posicoes = [lista.index(ref) for chave, ref in conhecidas.items() if chave in citadas]
        assert posicoes == sorted(posicoes) and len(posicoes) >= 20
        return citadas

    citadas = confere_citacoes(_texto_por_celula(tmp_path / "laudo_0.pdf"))
    # o laudo em Markdown do app Streamlit usa as mesmas referências, letra por letra
    no_pdf = {r["texto"] for r in resumo["referencias"]}
    em_md = laudo_md.referencias(
        sorted(laudo_md.REFS), datetime.datetime(2026, 12, 11, 10, 0)
    )  # data de tests/gerar_relatorios.js
    assert len(em_md) >= 6
    for ref in em_md:
        assert ref.replace("*", "") in no_pdf, ref
    assert {"Santos et al., 2025", "Embrapa Solos, 2026", "Zaidi et al., 2013", "Li et al., 2025",
            "Bundesverband Druck und Medien, 2018", "IBGE, 1993", "Claro, 2026", "Teixeira et al., 2017",
            "Wilson, 1927",
            "Associação Brasileira de Normas Técnicas, 2025a"} <= citadas
    assert "Poggio et al., 2021" not in citadas, "sem levantamento, as fontes do levantamento não entram"

    # o mesmo laudo com o levantamento automático do ponto e os mapas do meio físico
    leitor, txt, txt2 = _texto_pdf(tmp_path / "laudo_0_territorio.pdf")
    assert 24 <= len(leitor.pages) <= 49
    for trecho in (
        "Levantamento automático das camadas no ponto",
        "Crateús – CE (IBGE 2304103)",
        "QUEIMADAS",
        "atenção",
        "MINÉRIO DE COBRE",
        "cadastro ativo",
        "Solos: mapa do IBGE e SoilGrids",
        "Mapa de solos",
        "Argissolo Vermelho Eutrófico",
        "inclusões",
        "SoilGrids",
        "Geologia do ponto",
        "gnaisse",
        "Depressão Sertaneja",
        "Relevo: mapa topográfico e mapa de declive",
        "Mapa topográfico",
        "Mapa de declive",
        "suave ondulado",
        "Posição na paisagem",
        "Vegetação e biomassa",
        "NDVI médio",
        "matéria seca",
        "Mineralogia provável",
        "feldspatos",
        "POGGIO, L.",
        "HORN, B. K. P.",
        "IPCC",
        "só as coordenadas",
        "Crateús – CE 2026",
        "no município de Crateús (CE)",
        "janela de 22 km × 22 km",
        "datum SIRGAS 2000",
        "(continua)",
        "(conclusão)",
    ):
        assert trecho in txt, trecho
    assert "Levantamento automático" in txt2
    assert {"Poggio et al., 2021", "Horn, 1981", "IPCC, 2006", "Weiss, 2001", "Didan, 2021"} <= confere_citacoes(
        _texto_por_celula(tmp_path / "laudo_0_territorio.pdf")
    )
    assert (tmp_path / "laudo_0_territorio.pdf").read_bytes().count(b"/Subtype /Image") == 1 + 4 + 3 + 2, \
        "foto, 4 mapas WMS, 3 legendas e 2 mapas de relevo"
    assert laudo["bytes_territorio"] < 2_500_000
    zap_t = (tmp_path / "laudo_0_territorio.txt").read_text(encoding="utf-8")
    for trecho in (
        "*Levantamento automático do ponto*",
        "Atenção: Territórios quilombolas (1); Florestas públicas (CNFP) (2); Processos minerários (1).",
        "Relevo: Altitude",
        "*Mineralogia provável*",
        "NDVI médio",
    ):
        assert trecho in zap_t, trecho

    # texto para WhatsApp: autoria no início e no fim, código do laudo e classe na grafia do SiBCS
    zap = (tmp_path / "laudo_0.txt").read_text(encoding="utf-8")
    for trecho in (
        "Quixadá P3-Bi",
        "NEOSSOLO LITÓLICO (RL)",
        "IC 95%",
        "Calagem",
        "simulações",
        "Conjunto",
        "Relação textural",
        "mapa.onr.org.br",
        "g/kg",
        laudo["codigo"],
        "Como citar: CLARO, M. GeoMaker Solo",
    ):
        assert trecho in zap, trecho
    linhas_zap = zap.split("\n")
    assert linhas_zap[0].startswith("*LAUDO DE TRIAGEM DE SOLO*")
    assert linhas_zap[1] == "Autor do método e do aplicativo: Prof. Marcelo Claro · ORCID 0000-0001-8996-2887"
    assert "Prof. Marcelo Claro" in linhas_zap[-1]

    # relatório de validação do lote
    leitor, txt, _ = _texto_pdf(tmp_path / "validacao.pdf")
    for trecho in (
        "Relatório de validação",
        "RELATÓRIO DE VALIDAÇÃO",
        "Acurácia top-1",
        "Acurácia top-3",
        "IC 95%",
        "Kappa de Cohen",
        "Matriz de confusão",
        "precisão",
        "revocação",
        "F1",
        "Cor Munsell",
        "E2000",
        "Mapa das amostras",
        "lv1",
        "gx1",
        "Wilson",
        "1º nível (ordem)",
        "Acurácia ponderada",
        "Kappa ponderado",
        "Rossiter",
        "Brier",
        "ECE",
        "Exatidão do usuário",
        "Exatidão do produtor",
        "Calibração",
        "Brus",
        "Prof. Marcelo Claro · ORCID 0000-0001-8996-2887",
        "Tabela 1 – Matriz de confusão",
        "Quadro 1 –",
        "Figura 1 – Mapa das amostras",
        "Fonte: ",
        "REFERÊNCIAS",
        "LOTE AVALIADO",
        "MÉTODO",
        "ABNT NBR 10719",
    ):
        assert trecho in txt, trecho
    met = json.loads((tmp_path / "metricas.json").read_text(encoding="utf-8"))
    assert met["classificacao"]["n"] == len(LOTE)
    md = (tmp_path / "validacao.md").read_text(encoding="utf-8")
    assert md.startswith("# Validação do GeoMaker Solo") and "Kappa de Cohen" in md
    for trecho in ("1º nível (ordem)", "Kappa ponderado", "Brier", "ECE", "Exatidão do usuário"):
        assert trecho in md, trecho

    gj = json.loads((tmp_path / "lote.geojson").read_text(encoding="utf-8"))
    assert len(gj["features"]) == len(LOTE) + 1
    linhas = list(csv.DictReader(io.StringIO((tmp_path / "lote.csv").read_text(encoding="utf-8"))))
    assert len(linhas) == len(LOTE) + 1 and linhas[0]["amostra"] == "Quixadá P3-Bi"


# ------------------------------------------------------------- navegador --
def _tem_playwright():
    if NODE is None:
        return False
    r = subprocess.run([NODE, "-e", "require('playwright')"], capture_output=True, cwd=SOIL, check=False)
    return r.returncode == 0


class _Arquivos(http.server.SimpleHTTPRequestHandler):
    """Servidor de arquivos sem uma linha de registro por pedido."""

    def log_message(self, *_args):
        """Não escreve nada."""


@contextlib.contextmanager
def _servidor(pasta):
    """Serve a pasta por HTTP numa porta livre e devolve o endereço."""
    manipulador = functools.partial(_Arquivos, directory=str(pasta))
    servidor = http.server.ThreadingHTTPServer(("127.0.0.1", 0), manipulador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{servidor.server_address[1]}/"
    finally:
        servidor.shutdown()


def _imagens_dos_servicos(pasta):
    """Imagens dos serviços simulados do levantamento: mapa WMS e tile de relevo (plano que sobe 3 m por pixel para
    leste)."""
    Image.new("RGB", (512, 512), (240, 128, 128)).save(pasta / "mapa.png")
    alt = np.zeros((256, 256, 3), np.uint8)
    e = 32768 + 300 + 3 * np.arange(256)[None, :].repeat(256, 0)
    alt[..., 0], alt[..., 1] = e // 256, e % 256
    Image.fromarray(alt).save(pasta / "tile.png")


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_no_navegador_creditos_laudo_lote_e_validacao(tmp_path):
    pasta = tmp_path / "entrada"
    (pasta / "lote").mkdir(parents=True)
    (pasta / "muitas").mkdir()
    (pasta / "amostra.png").write_bytes(_png(_foto("2.5YR 3/6", semente=9, forma=(240, 320))))
    meta = [
        "arquivo;amostra;lat;lon;umidade;textura;horizonte;profundidade_cm;classe_ref;munsell_umida_ref;"
        "lab_ph;produtividade"
    ]
    # laboratório na planilha do lote (1.6.0): "<1" é recusado com o motivo, e a foto é analisada assim mesmo
    lab_lote = {"lv1": ("5,1", "2800"), "lv2": ("4,8", ""), "la1": ("<1", "")}
    for i, (arq, notacao, umid, tex, lat, lon, ref, mref) in enumerate(LOTE[:3]):
        (pasta / "lote" / arq).write_bytes(_png(_foto(notacao, semente=i)))
        ph, prod = lab_lote[arq[:-4]]
        lat_br, lon_br = str(lat).replace(".", ","), str(lon).replace(".", ",")
        meta.append(f"{arq};{arq[:-4]};{lat_br};{lon_br};{umid};{tex};B;70;{ref};{mref};{ph};{prod}")
    (pasta / "metadados.csv").write_text("\n".join(meta) + "\n", encoding="utf-8")
    # planilha do laboratório importada na aba Estatística: pareia pela amostra; linha sem análise e valor não numérico
    # aparecem na prévia e não são gravados
    (pasta / "laboratorio.csv").write_text(
        "amostra;lab_ph;lab_argila;lab_p\nla1;6,0;;12\nlv2;;55;\nxx9;5,0;;\nlv1;abc;;\n", encoding="utf-8"
    )
    _imagens_dos_servicos(pasta)
    pequena = _png(_foto("5YR 4/6", forma=(60, 80)))
    for i in range(16):
        (pasta / "muitas" / f"m{i:02d}.png").write_bytes(pequena)

    with _servidor(WEB) as base:
        out = json.loads(_node(SOIL / "tests" / "apk_navegador.js", base, pasta, timeout=300))

    assert out["erros"] == [], out["erros"]
    # autoria na tela principal: nome no cabeçalho fixo (inteiro, em uma linha) e ORCID logo abaixo e no rodapé
    autor = json.loads((SOIL / "dados" / "autor.json").read_text(encoding="utf-8"))
    aut = out["autoria"]
    assert (
        aut["topo"] == f"{autor['app']} {autor['autor']}"
        and aut["linhas_do_nome"] == 1
        and not aut["autor_no_topo_cortado"]
    )
    assert aut["faixa_visivel"] and autor["autor"] in aut["faixa"] and autor["orcid"] in aut["faixa"]
    assert aut["orcid"] == autor["orcid_url"]
    assert autor["autor"] in aut["rodape"] and autor["orcid"] in aut["rodape"] and autor["versao"] in aut["rodape"]
    # o resultado começa logo abaixo do cabeçalho fixo; atalhos entre seções e barra de ações presa ao pé da tela
    assert 0 <= out["ux_resultado"]["folga"] <= 24, out["ux_resultado"]
    assert out["atalhos"] == [
        "Classificação",
        "Cor do celular",
        "Estatística",
        "Sensibilidade",
        "Mapa",
        "ONR e território",
        "Imóvel",
        "Meteorologia",
        "Água",
        "Análise integrada",
        "Hortaliças",
        "Composição",
        "Culturas",
    ]
    assert out["barra_botoes"] == ["Laudo (PDF)", "Compartilhar", "Seções"]
    for tela in (out["ux_resultado"], out["ux_secao"]):
        assert tela["barra"] and tela["janela"] - 2 <= tela["barra"]["base"] <= tela["janela"] + 1, tela
    assert out["secoes_volta_aos_atalhos"]
    assert out["laudo_pela_barra"]["nome"] == out["laudo"]["nome"]
    assert out["territorio_celula"]["celula"] >= 0.9 * out["territorio_celula"]["tabela"], out["territorio_celula"]
    # aviso amigável de erro: aparece só quando há erro, diz o que houve, leva ao autor e pode ser fechado
    assert not out["aviso_no_inicio"]
    av = out["aviso"]
    assert av["papel"] == "alert" and "falha simulada no teste" in av["texto"] and autor["versao"] in av["texto"]
    assert "continua aberto" in av["texto"] and autor["autor"] in av["texto"]
    assert av["contato"].startswith(autor["whatsapp_url"] + "?text=") and "falha%20simulada" in av["contato"]
    assert out["aviso_fecha"] and out["app_segue_aberto"]
    # modo seguro (o APK entra nele depois de uma queda do WebView): sem TensorFlow.js nem WebGL, e a análise sai igual
    seg = out["seguro"]
    assert out["normal_tf"] and not seg["tf_carregado"] and not seg["tf_usado"] and seg["erros"] == [], seg
    assert "reaberto" in seg["aviso"] and "modo seguro" in seg["aviso"]
    assert seg["classe"].startswith("Latossolo Vermelho") and "Modo seguro" in seg["estado"]
    ini = out["aviso_sem_iniciar"]
    assert (
        "não conseguiu iniciar" in ini["texto"]
        and ini["recarregar"]
        and ini["contato"].startswith(autor["whatsapp_url"])
    )
    # começa travado; analisar sem crédito abre a janela da chave e não analisa
    assert out["saldo_inicial"] == 0
    assert out["dialogo_creditos_aberto"] and not out["resultado_sem_credito"]
    # chaves: fora de ordem e não prima recusadas; 3 libera 15; repetir não soma
    assert out["chave_4"]["saldo"] == 0 and "inválida" in out["chave_4"]["msg"]
    assert out["chave_5"]["saldo"] == 0 and "inválida" in out["chave_5"]["msg"]
    assert out["chave_3"]["saldo"] == 15 and "aceita" in out["chave_3"]["msg"]
    assert out["chave_3_de_novo"]["saldo"] == 15 and "já foi usada" in out["chave_3_de_novo"]["msg"]
    # uma análise consome um crédito e mostra estatística, sensibilidade e mapa
    assert out["saldo_apos_analise"] == 14
    for trecho in (
        "Estabilidade",
        "IC 95%",
        "Simulações do erro de cor1.000, com semente",
        "Entropia",
        "Sensibilidade",
        "Mapa",
        "Cerrado",
        "Conjunto de predição",
        "Como a chance foi calculada",
        "Cor do celular",
        "Mapa do Registro de Imóveis (ONR)",
        "Reserva Legal",
        "Sítios arqueológicos",
    ):
        assert trecho in out["resultado_texto"], trecho
    assert out["mapa_resultado"] >= 6 and out["ponto_no_mapa"] == 1
    # perfil com dois horizontes digitado no app (vírgula decimal) chega ao laudo e ao registro
    assert "Relação textural B/A = 2,36" in out["resultado_texto"]
    assert out["registro_perfil"]["argila_a"] == 18 and out["registro_perfil"]["argila_b"] == 42.5
    assert out["registro_perfil"]["relacao_textural"] == pytest.approx(42.5 / 18, abs=1e-3)
    assert out["registro_perfil"]["conjunto_tipo"] == "perfis"
    assert out["mudar_cultura_nao_cobra"] == 14
    # laboratório da amostra (1.6.0): gravado com a análise; "<1" recusado com o motivo; a correção vira nova versão
    assert "Valor recusado" in out["lab_aviso"] and "Potássio “<1”: não é número" in out["lab_aviso"]
    assert (
        "Laboratório gravado com esta análise: pH em água 5,4; Argila 48%; Matéria orgânica 32 g/dm³; "
        "Produtividade 3.200 kg/ha." in out["lab_gravado"]
    )
    reg_lab = out["lab_registro"]
    assert reg_lab["valores"] == {"lab_ph": 5.6, "lab_argila": 48, "lab_mo": 32, "produtividade": 3200}, reg_lab
    assert reg_lab["origem"] == "formulario" and reg_lab["amostra"] == "P01-Bw"
    assert [a["valores"]["lab_ph"] for a in reg_lab["anteriores"]] == [5.4], "a versão anterior fica no histórico"
    assert "análise anterior" in out["lab_aviso_foto_nova"] and out["lab_registro_depois"]["lab_ph"] == 5.6, \
        "com outra foto carregada, o formulário não altera o laboratório da análise mostrada"
    # levantamento automático: só os serviços públicos listados, e o resultado aparece no cartão do ONR
    meteo = set(
        re.findall(
            r'"([^"]+)"',
            re.search(r"var HOSTS = \[([^\]]*)\]", (WEB / "meteorologia.js").read_text(encoding="utf-8")).group(1),
        )
    )
    assert set(out["hosts_externos"]) <= set(TERRITORIO["hosts"]) | meteo and "geo.anm.gov.br" in out["hosts_externos"]
    # geociências (1.6.0): bacia da ANA, anomalia magnética da NOAA e índices espectrais do ORNL
    assert {"www.snirh.gov.br", "gis.ngdc.noaa.gov", "modis.ornl.gov"} <= set(out["hosts_externos"])
    # condições meteorológicas: rascunho bloqueia o laudo; "Agora" não entra no laudo;
    # aprovada, o laudo sai e a emissão fica registrada
    assert (
        "Na coleta" in out["meteo_rascunho"]
        and "rascunho" in out["meteo_rascunho"]
        and "Auditoria" in out["meteo_rascunho"]
    )
    assert "Falta a sua aprovação" in out["meteo_bloqueio"] and "Aprovar e gerar o laudo" in out["meteo_bloqueio"]
    assert "Nada desta aba entra no laudo" in out["meteo_agora"] and "Falta a sua aprovação" not in out["meteo_agora"]
    assert "aprovada em" in out["meteo_aprovada"] and "Aprovar revisão" not in out["meteo_aprovada"]
    assert "Último laudo emitido" in out["meteo_emitido"]
    assert out["meteo_guardado"] == {"revisoes": 1, "aprovada": True, "emitidos": 1, "origem_hora": "arquivo"}
    for trecho in ("Atenção: Territórios quilombolas (1); Florestas públicas (CNFP) (2); Processos minerários (1).",
                   "QUEIMADAS", "Crateús", "Relevo:", "Vegetação e biomassa:", "Mapa de declive",
                   "Bacia hidrográfica e drenagem", "Anomalia magnética", "Campo magnético principal",
                   "Índices espectrais (MODIS)", "Mapa de drenagem",
                   "Geociências: índices espectrais de"):
        assert trecho in out["territorio_texto"], trecho
    assert out["territorio_mapas"] == 8 and out["territorio_alertas"] == 3
    # o levantamento do ponto fica no banco, ligado à análise, com a data de referência das geociências
    levs = {x["tipo"]: x for x in out["levantamentos_amostra"]}
    assert len(out["levantamentos_amostra"]) == 2 and set(levs) == {"territorio", "geociencias"}, \
        out["levantamentos_amostra"]
    assert all(x["analises"] == 1 and x["versao"] == autor["versao"] for x in levs.values())
    geo = levs["geociencias"]
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", geo["data_referencia"]) and geo["origem_data"]
    assert levs["territorio"]["altitude"] is not None and geo["altitude"] == levs["territorio"]["altitude"], \
        "IGRF na altitude do relevo"
    # laudo completo em PDF, com o levantamento e os mapas
    assert out["laudo"]["nome"].endswith(".pdf") and "P01-Bw" in out["laudo"]["nome"]
    _, txt, _ = _texto_pdf(out["laudo"]["arquivo"])
    assert "P01-Bw" in txt and "Correção do solo" in txt and "Mapa" in txt
    for trecho in (
        "Levantamento automático das camadas no ponto",
        "Mapa de solos",
        "Mapa topográfico",
        "Mapa de declive",
        "Vegetação e biomassa",
        "Mineralogia provável",
        "Condições meteorológicas na coleta",
        "Limitações",
        "Bacia hidrográfica e drenagem",
        "Campo magnético",
        "Índices espectrais da vegetação",
        "WDVI",
    ):
        assert trecho in txt, trecho
    assert pathlib.Path(out["laudo"]["arquivo"]).read_bytes().count(b"/Subtype /Image") >= 1 + 8 + 3
    # chave seguinte soma ao saldo (cumulativo)
    assert out["chave_5_depois"]["saldo"] == 29
    # lote com planilha: 3 fotos, 3 créditos, validação, mapa e exportações
    assert "3 fotos" in out["botao_lote"] and "3 créditos" in out["botao_lote"]
    assert out["saldo_apos_lote"] == 26
    for trecho in ("Acurácia top-1", "Kappa", "Matriz de confusão", "lv1", "la1", "Acurácia no 1º nível (ordem)",
                   "kappa ponderado", "Brier", "exatidão do produtor", "Simulações do erro de cor por foto1.000"):
        assert trecho in out["lote_texto"], trecho
    assert out["lote_pontos"] == 3
    assert "Com laboratório gravado (planilha)" in out["lote_texto"]
    assert "Valores de laboratório recusados" in out["lote_texto"]
    assert "la1.png: lab_ph “<1”: não é número" in out["lote_texto"] and "Completar levantamentos" in out["lote_texto"]
    linhas = list(csv.DictReader(io.StringIO(pathlib.Path(out["lote.csv"]["arquivo"]).read_text(encoding="utf-8"))))
    assert [l["amostra"] for l in linhas] == ["lv1", "lv2", "la1"] and linhas[0]["classe_ref"] == "LV"
    assert float(linhas[0]["latitude"]) == pytest.approx(-15.78)
    gj = json.loads(pathlib.Path(out["lote.geojson"]["arquivo"]).read_text(encoding="utf-8"))
    assert len(gj["features"]) == 3
    _, txt, _ = _texto_pdf(out["validacao.pdf"]["arquivo"])
    assert "Acurácia top-1" in txt and "Matriz de confusão" in txt
    # histórico com mapa e CSV
    assert out["historico_itens"] == 1 and out["mapa_historico"] == 1
    assert "P01-Bw" in pathlib.Path(out["historico.csv"]["arquivo"]).read_text(encoding="utf-8")
    # lote maior que o saldo é bloqueado antes de gastar créditos
    assert "insuficientes" in out["insuficiente"]["msg"] and out["insuficiente"]["saldo"] == 15
    # o saldo fica salvo no aparelho
    assert out["saldo_apos_recarregar"] == 26
    assert out["larguraDoc"] <= out["larguraJanela"]
    # consentimento LGPD: cartão discreto, escolha gravada e visível no "Sobre"
    assert out["cartao_consentimento"] and out["cartao_some"] and out["consentimento"] == "resultados"
    assert out["nivel_no_sobre"] == "resultados"
    # banco local: toda análise (amostra e lote) classificada, com rótulo e características do metatreino
    banco = out["banco"]
    assert len(banco) == 4 and out["banco_apos_recarregar"] == 4
    assert sorted(b["origem"] for b in banco) == ["amostra", "lote", "lote", "lote"]
    assert {b["amostra"] for b in banco} == {"P01-Bw", "lv1", "lv2", "la1"}
    assert all(
        b["ordem"] and b["n_carac"] == 23 and b["foto"] and b["prioridade"] in ("alta", "media", "baixa") for b in banco
    )
    assert len({b["aparelho"] for b in banco}) == 1 and banco[0]["aparelho"].startswith("ap-")
    unica = next(b for b in banco if b["origem"] == "amostra")
    assert unica["ref"] == "LV" and unica["confirmado"] and unica["bioma"] == "Cerrado"
    assert all(b["confirmado"] for b in banco if b["origem"] == "lote")
    assert "4 análises" in out["resumo_banco"] and "4 com rótulo" in out["resumo_banco"]
    # LGPD, art. 18: a pessoa precisa do código pseudônimo para pedir acesso ou exclusão
    assert re.search(r"Código deste aparelho: ap-[0-9a-f]{16}\b", out["resumo_banco"])
    assert out["resumo_banco"].split("Código deste aparelho: ")[1][:19] == banco[0]["aparelho"]
    linhas = pathlib.Path(out["banco.jsonl"]["arquivo"]).read_text(encoding="utf-8").strip().split("\n")
    assert len(linhas) == 4 and all(json.loads(l)["esquema"] == 1 for l in linhas)
    # banco local para auditoria (1.5.0): revisões meteorológicas e consultas com a proveniência de cada download
    versao = json.loads((SOIL / "dados" / "autor.json").read_text(encoding="utf-8"))["versao"]
    bm = out["banco_meteo"]
    assert bm["meteo"] == 1 and bm["aprovada"] and bm["emitidos"] >= 1
    assert bm["consultas"] >= 2 and bm["modos"] == ["agora", "coleta"] and bm["pedidos"] > 0
    assert bm["com_sha"] and bm["com_resumo"] and bm["agora_confere"] and bm["versao"] == [versao]
    assert out["banco_meteo_apos_recarregar"] == {"meteo": 1, "consultas": bm["consultas"]}
    arq = pathlib.Path(out["auditoria.json"]["arquivo"])
    m = re.fullmatch(r"banco_auditoria_.*_([0-9a-f]{12})\.json", out["auditoria.json"]["nome"])
    assert m and hashlib.sha256(arq.read_bytes()).hexdigest().startswith(
        m.group(1)
    ), "o nome leva o início do SHA-256 do conteúdo"
    aud = json.loads(arq.read_text(encoding="utf-8"))
    assert (
        aud["esquema"] == "geomaker-auditoria-4"
        and aud["app_versao"] == versao
        and aud["aparelho"] == banco[0]["aparelho"]
    )
    assert len(aud["analises"]) == 4 and len(aud["meteo"]) == 1 and len(aud["consultas"]) == bm["consultas"]
    assert all("pedidos" in c and "resumo" in c for c in aud["consultas"])
    amostra = next(a["id"] for a in aud["analises"] if a["origem"] == "amostra")
    assert [(c["tipo"], c["id"], len(c["itens"])) for c in aud["calibracoes"]] == [("analise", amostra, 10)]
    var = {v["amostra"]: v for v in aud["variaveis"]}
    assert len(aud["variaveis"]) == 4 and set(var) == {"P01-Bw", "lv1", "lv2", "la1"}
    assert var["P01-Bw"]["meteo_aprovada"] is True and var["P01-Bw"]["coleta_utc"] and var["P01-Bw"]["meteo_resumo"]
    # sem dado de chuva, a célula fica vazia: ausência de dado não é 0 mm
    assert var["P01-Bw"]["chuva_24h_mm"] is None and var["P01-Bw"]["chuva_modelo_24h_mm"] is None
    assert (
        var["lv1"]["meteo_revisao"] is None
        and var["lv1"]["latitude"] == pytest.approx(-15.78)
        and var["lv1"]["origem"] == "lote"
    )
    tab = list(
        csv.DictReader(io.StringIO(pathlib.Path(out["variaveis.csv"]["arquivo"]).read_text(encoding="utf-8-sig")))
    )
    assert out["variaveis.csv"]["nome"].startswith("variaveis_estatistica") and len(tab) == 4
    assert list(tab[0])[:4] == ["analise_id", "analise_utc", "origem", "amostra"]
    for col in ("classe_1", "L", "argila_est", "chuva_24h_mm", "chuva_modelo_72h_mm", "seca_classe", "meteo_resumo"):
        assert col in tab[0], col
    p01 = next(t for t in tab if t["amostra"] == "P01-Bw")
    assert p01["meteo_aprovada"] == "1" and p01["chuva_24h_mm"] == "" and p01["classe_1"]
    _confere_estatistica(out, aud, tab)
    _confere_credito(out, aud, versao)


# --------------------------------------------------------------- cor no app --
SAMSUNG, XIAOMI = ("samsung", "SM-G991B"), ("Xiaomi", "2306EPN60G")
FICHAS_DA_CARTA = ["2.5YR 3/4", "2.5YR 4/6", "5YR 5/6", "7.5YR 5/6", "10YR 6/4", "10YR 8/2", "5YR 3/3", "10YR 3/2",
                   "10R 4/6", "2.5Y 7/4", "7.5YR 8/3", "5YR 7/6"]
FOLHA_NA_FOTO = np.array([226, 229, 240.0])


def _camera(lab):
    """Pixel sRGB que o celular grava para uma cor: jeito próprio de ler as cores e branco errado (o da folha)."""
    lido = np.asarray(lab, float) * [0.86, 0.9, 0.88] + [9, 2.5, -2]
    return np.clip(255 * linear_para_srgb(lab_para_linear(lido) / ganhos_branco(FOLHA_NA_FOTO, "ar_livre")), 0, 255)


def _foto_de_celular(cena, celular=None, exposicao=(1, 1000), iso=50, quando="2026:12:20 10:00:00"):
    """JPEG da cena (alt x larg x 3, em sRGB) com ruído e, se dado, o EXIF do celular (marca, modelo, exposição e
    hora local da foto)."""
    rgb = np.clip(cena + np.random.default_rng(3).normal(0, 1, cena.shape), 0, 255).astype(np.uint8)
    exif = Image.Exif()
    if celular:
        exif[0x010F], exif[0x0110] = celular
        ifd = exif.get_ifd(0x8769)
        ifd[0x829A], ifd[0x829D], ifd[0x8827] = IFDRational(*exposicao), IFDRational(18, 10), iso
        ifd[0x9003] = quando
    buf = io.BytesIO()
    Image.fromarray(rgb).save(buf, "JPEG", quality=95, exif=exif)
    return buf.getvalue()


def _cenas_da_cor(pasta):
    """Fotos do teste da cor no navegador e cena.json com os pontos a tocar."""
    alt, larg = 480, 640
    folha = np.empty((alt, larg, 3))
    folha[:] = FOLHA_NA_FOTO
    solo = folha.copy()
    solo[60:420, 190:590] = _camera(rgb_para_lab(rgb_da_notacao("2.5YR 4/6")))
    solo[430:, :] = 255                                             # beira da folha estourada pelo sol
    carta = np.full((alt, larg, 3), 74.0)
    carta[:, :150] = FOLHA_NA_FOTO
    fichas = []
    for i, n in enumerate(FICHAS_DA_CARTA):
        x, y = 200 + 110 * (i % 4), 30 + 150 * (i // 4)
        carta[y:y + 110, x:x + 80] = _camera(rgb_para_lab(rgb_da_notacao(n)))
        fichas.append({"notacao": n, "x": (x + 40) / larg, "y": (y + 55) / alt})
    cartela = folha.copy()
    for k, c in enumerate(CALIBRACAO["cartela24"]["cores"]):
        x, y = int(150 + 70 * (k % 6)), int(130 + 75 * (k // 6))
        cartela[y:y + 60, x:x + 55] = _camera(c["lab"])
    cantos = [[(150 + 27 + 350 * i) / larg, (130 + 30 + 225 * j) / alt] for i, j in ((0, 0), (1, 0), (1, 1), (0, 1))]
    for nome, foto, celular in (("folha", folha, SAMSUNG), ("solo", solo, SAMSUNG), ("solo_sem_modelo", solo, None),
                                ("outro_celular", solo, XIAOMI), ("carta", carta, SAMSUNG),
                                ("cartela", cartela, SAMSUNG)):
        (pasta / f"{nome}.jpg").write_bytes(_foto_de_celular(foto, celular))
    cena = {"folha": [0.1, 0.4], "solo": [0.6, 0.5], "estourado": [0.5, 0.96], "carta": fichas, "cartela": cantos}
    (pasta / "cena.json").write_text(json.dumps(cena), encoding="utf-8")
    # lote: folha à direita; numa linha a planilha diz onde ela está, na outra não
    for nome in ("lote_direita", "lote_sem_posicao"):
        rgb = _foto("5YR 4/6", 5, (120, 160))
        rgb[:, 128:] = np.clip(np.array([150, 160, 190]) + np.random.default_rng(1).normal(0, 1, (120, 32, 3)), 0, 255)
        (pasta / f"{nome}.png").write_bytes(_png(rgb))
    (pasta / "lote.csv").write_text(
        "arquivo;umidade;textura;horizonte;drenagem;luz;ref_branco_x;ref_branco_y\n"
        "lote_direita.png;seco;media;B;boa;interior;0,9;0,5\nlote_sem_posicao.png;seco;media;B;boa;;;\n",
        encoding="utf-8")


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_folha_branca_respostas_de_campo_e_calibracao_do_celular(tmp_path):
    """Seção 7 de docs/CALIBRACAO_ESPEC.md, no navegador."""
    _cenas_da_cor(tmp_path)
    with _servidor(WEB) as base:
        out = json.loads(_node(SOIL / "tests" / "cor_navegador.js", base, tmp_path, timeout=180))
    assert out["erros"] == [], out["erros"]
    assert out["topo_cortado"] == 0
    assert "não foi calibrado" in out["aparelho_inicial"] and "folha branca na foto também" in out["esperado_inicial"]
    # folha sozinha: luz sugerida pela exposição e próximo passo
    assert "Luz pareja" in out["folha"] and "fotografe o solo sobre esta folha" in out["folha"]
    assert "ar livre" in out["luz_sugerida"] and out["luz_marcada"] == "ar_livre"
    # folha achada na foto do solo; ponto estourado e ponto escuro recusados (critério 3)
    achada = out["achada"]
    assert achada["ligada"] and achada["dica"].startswith("Folha encontrada") and achada["ponto"][0] < 0.3
    assert not out["estourada"]["ligada"] and "clara demais neste ponto" in out["estourada"]["dica"]
    assert "escuro demais" in out["no_solo"]
    assert out["tocada"]["ligada"] and not out["tocada"]["erro"]
    # acerto esperado no formulário = o do resultado (critério 1)
    d = out["analise"]["desempenho"]
    assert out["perguntas"] == 5 and out["ajuda_visivel"]
    assert out["esperado"] != out["esperado_sem_respostas"]
    for trecho in (*(f"{math.floor(100 * d[k] + 0.5)}%" for k in ("top1", "ordem")), f"{d['n']:,}".replace(",", ".")):
        assert trecho in out["esperado"] and trecho in out["acerto_medido"], trecho
    # a análise usa folha, luz e respostas, e a tela mostra as calibrações (critério 2)
    e = out["analise"]["entrada"]
    assert (e["luz"], e["estrutura"], e["cerosidade"], e["drenagem"], e["relevo"], e["textura"]) == (
        "ar_livre", "blocos", "nao", "boa", "ondulado", "media")
    assert e["ref_branco"] == pytest.approx(FOLHA_NA_FOTO.tolist(), abs=1.5) and out["analise"]["erro"]["camera"] == 4
    situacao = {i["id"]: i["situacao"] for i in out["analise"]["itens"]}
    assert out["cartao"]["titulo"] == "Cor do celular" and out["cartao"]["itens"] == len(situacao) == 10
    assert situacao["branco"] == "ok" and situacao["aparelho"] == "nao_usada"
    for i in out["analise"]["itens"]:
        assert i["titulo"] in out["cartao"]["texto"] and _corrido(i["contraprova"]) in out["cartao"]["texto"], i["id"]
    assert "Estrutura do torrão: Blocos" in out["conta"] and "Chance da classe" in out["conta"]
    # respostas da amostra anterior: aviso e limpeza (critério 4)
    limpas = out["depois_de_limpar"]
    assert out["aviso_campo"] and not limpas["aviso"] and set(limpas["campo"].values()) == {""}
    assert limpas["marcadas"] == [""] * 6
    # calibração do aparelho: erro menor em cores deixadas de fora; foto de outro celular recusada
    assert out["cores"] == len(FICHAS_DA_CARTA) and "outro celular" in out["outro_na_calibracao"]
    antes, depois = (float(x.replace(",", ".")) for x in
                     re.search(r"Erro antes: ([\d,]+)\. Erro depois: ([\d,]+)\.", out["ajuste"]).groups())
    assert depois < 1 < 2.35 < antes, (antes, depois)
    assert "SM-G991B" in out["guardada"] and "em uso" in out["guardada"]
    assert out["largura_dialogo"][0] <= out["largura_dialogo"][1]
    # foto sem o modelo: a pessoa confirma (critério 5)
    sem = out["sem_modelo"]
    assert sem["pergunta"] and "confirme" in sem["estado"] and "SM-G991B" in sem["rotulo"]
    assert "mas não nesta foto" not in out["confirmada"]
    # mesmo celular: calibração usada e erro no piso; outro celular: fica de fora, com o motivo
    mesmo, outro = out["mesmo_celular"], out["outro_celular"]
    assert not mesmo["pergunta"] and mesmo["analise"]["entrada"]["perfil_cor"]["modelo"] in ("reta", "afim")
    assert mesmo["analise"]["erro"]["camera"] == 2.35
    assert outro["analise"]["entrada"]["perfil_cor"] is None and outro["analise"]["erro"]["camera"] == 4
    item = next(i for i in outro["analise"]["itens"] if i["id"] == "aparelho")
    assert item["situacao"] == "atencao" and "mas não nesta foto" in outro["estado"], item
    # o laudo e a tela dizem o mesmo (critério 2)
    texto = _texto_por_celula(out["laudo"])
    for i in outro["analise"]["itens"]:
        assert i["titulo"] in texto, i["id"]
    # cartela de 24 cores: quatro toques bastam
    assert "Cartela lida: 13 cores" in out["cartela"]["passo"] and not out["cartela"]["erro"], out["cartela"]
    assert "com 13 cores conhecidas" in out["cartela"]["ajuste"]
    # lote: folha lida no ponto da planilha; sem posição, sem correção. O registro é o mesmo do Python
    linhas = linhas_csv((tmp_path / "lote.csv").read_text(encoding="utf-8"))
    regs, falhas = processar(tmp_path, linhas, {}, 0.7, 4)
    assert not falhas and "Fotos com a cor corrigida pela folha 1" in out["lote_resumo"]
    for js, py in zip(out["lote"], regs):
        assert (js["arquivo"], js["luz"], js["sigma_cor"]) == (py["arquivo"], py["luz"], py["sigma_cor"])
        assert (js["classe_1"], js["munsell_medida"]) == (py["classe_1"], py["munsell_medida"])
    assert [r["luz"] for r in out["lote"]] == ["interior", None]
    # banco v5: a calibração do aparelho e o relatório de cada análise
    tipos = [c["tipo"] for c in out["banco"]]
    assert tipos.count("aparelho") == 1 and tipos.count("analise") == 3
    aparelho = next(c for c in out["banco"] if c["tipo"] == "aparelho")
    assert aparelho["ativa"] and aparelho["pares"] == len(FICHAS_DA_CARTA) and aparelho["camera"] == "SM-G991B"
    assert all(c["itens"] == 10 and c["luz"] == "ar_livre" for c in out["banco"] if c["tipo"] == "analise")
    assert sum(1 for c in out["banco"] if c["tipo"] == "analise" and c["aparelho"]) == 1
    assert out["larguras"][0] <= out["larguras"][1]


MAPAS_DO_LAUDO = ["pedologia", "geologia", "topografia", "declive", "drenagem", "vegetacao", "ndvi", "magnetismo"]


def _quadro_dos_mapas(caminho):
    """Texto do laudo e quantas vezes cada situação aparece no quadro "Mapas do território"."""
    texto = _texto_por_celula(caminho)
    ini = texto.rindex("Mapas do território no laudo e motivo de cada ausência")
    quadro = texto[ini:texto.index("Fonte:", ini)]
    return texto, quadro.count("no laudo –"), quadro.count("ausente")


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_mapas_no_laudo_guardados_e_analise_reaberta(tmp_path):
    """Seções 3 e 7 de docs/AGUA_SOLO_ESPEC.md no navegador: A5, A6, A8, A9, A43, A46, A48 e A49."""
    _imagens_dos_servicos(tmp_path)
    for nome, cor in (("campo", "2.5YR 4/6"), ("outra", "10YR 6/4")):
        cena = np.empty((360, 480, 3))
        cena[:] = _camera(rgb_para_lab(rgb_da_notacao(cor)))
        foto = _foto_de_celular(cena, SAMSUNG, quando="2026:12:16 10:00:00")
        (tmp_path / f"{nome}.jpg").write_bytes(foto)
    sha = {n: hashlib.sha256((tmp_path / f"{n}.jpg").read_bytes()).hexdigest() for n in ("campo", "outra")}
    with _servidor(WEB) as base:
        out = json.loads(_node(SOIL / "tests" / "mapas_navegador.js", base, tmp_path, timeout=180))
    assert out["erros"] == [], out["erros"]

    # A5: a meteorologia em rascunho bloqueia na hora; com ela aprovada, o laudo espera os mapas que estão chegando
    campo = out["campo"]
    assert campo["espera_meteo"].startswith("Aguardando a meteorologia") and "aprov" in campo["bloqueio"]
    assert campo["livre_no_bloqueio"] and "Falta a sua aprovação" in campo["bloqueio"]
    assert "Aprovar e gerar o laudo" in campo["bloqueio"] and "aprovada em" in campo["aprovada"]
    assert campo["espera"]["texto"].startswith("Aguardando os mapas") and campo["espera"]["desabilitados"] == 3
    assert campo["espera"]["baixados"] == 0 and campo["botao_depois"] == campo["botao_antes"]
    texto, no_laudo, ausentes = _quadro_dos_mapas(tmp_path / "laudo_espera.pdf")
    assert (no_laudo, ausentes) == (8, 0) and "Os oito mapas do território estão neste laudo" in texto
    assert sha["campo"] in texto.replace(" ", "") and campo["barra_estourada"] == 0
    assert "ficaram guardados neste aparelho" in campo["cartao"]
    # a composição que a NASA não consegue ler não derruba o NDVI nem os índices: o cartão e o laudo dizem qual é
    sem_ela = "Ficou de fora, por falha do serviço: composição de 25/11/2026."
    assert "NDVI médio" in campo["cartao"] and "Índices espectrais do MODIS" in campo["cartao"]
    assert campo["cartao"].count(sem_ela) >= 2 and texto.count(sem_ela) >= 2
    assert campo["auditoria"] and all("_" not in x.split(":")[0] for x in campo["auditoria"]), campo["auditoria"]
    assert any(x.startswith("ok · Localização · Consulta: ") for x in campo["auditoria"])
    assert campo["sobra_camadas"] and max(campo["sobra_camadas"]) == 0
    assert len(campo["granulo"]) == 3 and min(_contraste(*par) for par in campo["granulo"]) >= 4.5, campo["granulo"]

    # A46: consulta que falhou, parcial ou sem internet não apaga o que já estava na tela
    assert campo["falhou"]["figuras"] == 8 and "Nenhum serviço respondeu agora" in campo["falhou"]["cartao"]
    antigos = ["drenagem", "geologia", "ndvi", "pedologia", "vegetacao"]
    assert campo["parcial"]["figuras"] == 8 and sorted(campo["parcial"]["antigos"]) == antigos
    # A66: a camada sem resposta fica com a da consulta anterior, com a data dela, no cartão e no laudo
    camadas = {k: "ok" for k in ("car", "ndvi", "npp", "bacia", "espectral")}
    assert dict(campo["parcial"]["camadas"]) == camadas
    datas = re.findall(r"\(consulta de \d\d/\d\d/\d{4}, \d\d:\d\d\)", campo["parcial"]["cartao"])
    assert len(datas) == len(antigos) + len(camadas)
    texto = _texto_por_celula(tmp_path / "laudo_parcial.pdf")
    assert "a consulta seguinte não trouxe este mapa" in texto
    assert texto.count("a consulta seguinte não trouxe esta camada") == len(camadas)
    assert "sem resposta" not in texto.lower() and campo["sem_relevo"][0] == campo["sem_relevo"][1] > 0

    # A48: outra foto escolhida depois da análise não entra no laudo da análise mostrada
    texto = _texto_por_celula(tmp_path / "laudo_outra_foto.pdf").replace(" ", "")
    assert campo["sha_formulario"] == sha["outra"] and sha["campo"] in texto and sha["outra"] not in texto

    # A9: a exportação leva os mapas só como metadados
    aud = json.loads((tmp_path / "auditoria.json").read_text(encoding="utf-8"))
    assert aud["esquema"] == "geomaker-auditoria-4" and "agua" in aud and "resultados" not in aud
    assert len(aud["mapas"]) == 1 and list(aud["mapas"][0]["imagens"]) == MAPAS_DO_LAUDO
    for im in aud["mapas"][0]["imagens"].values():
        assert re.fullmatch(r"[0-9a-f]{64}", im["sha256"]) and im["bytes"] > 500 and "jpeg" not in im

    # A49: página recarregada e celular sem internet; a análise reabre inteira, sem crédito e sem pedido à rede
    re_ = out["reaberta"]
    assert re_["botoes"] == 1 and re_["saldo"][0] == re_["saldo"][1] and re_["pedidos"] == 0
    assert re_["figuras"] == 8 and "Mapas salvos em 16/12/2026" in re_["cartao"]
    assert re_["campos"] == {"lab-ph": "5,4", "prnt": "90", "obs": "Barranco de estrada"}
    assert re_["cultura"] == "Milho" and "aprovada" in re_["meteo"]
    texto, no_laudo, ausentes = _quadro_dos_mapas(tmp_path / "laudo_reaberto.pdf")
    assert (no_laudo, ausentes) == (8, 0) and "restaurados do banco do aparelho" in texto
    assert sha["campo"] in texto.replace(" ", "") and "Barranco de estrada" in texto
    assert re_["sem_internet"]["figuras"] == 8 and "Sem internet agora" in re_["sem_internet"]["cartao"]
    # análise nova no mesmo ponto: usa o mesmo levantamento, ligado às duas
    assert re_["nova"]["figuras"] == 8 and re_["nova"]["analises"] == [2, 2]
    # outra versão do motor não reabre, e a pessoa sabe por quê
    assert "motor 1.2.0" in re_["motor_antigo"] and re_["depois_de_apagar"] == [0, 0]

    # A8: análise feita sem internet; quando o sinal volta, os mapas e a meteorologia vêm sozinhos
    volta = out["volta"]
    assert "Sem internet agora" in volta["cartao_antes"]
    texto, no_laudo, ausentes = _quadro_dos_mapas(tmp_path / "laudo_sem_internet.pdf")
    assert (no_laudo, ausentes) == (0, 8) and "sem internet" in texto
    assert volta["figuras"] == 8 and "rascunho" in volta["meteo"]

    # A6: esgotados os 120 s, o laudo sai com o que chegou
    texto, no_laudo, ausentes = _quadro_dos_mapas(tmp_path / "laudo_limite.pdf")
    assert (no_laudo, ausentes) == (1, 7) and texto.count("tempo esgotado") >= 7

    # A43: o banco v4 passa a v5 com os dados
    mig = out["migracao"]
    assert mig["versao"] == 5 and {"mapas", "agua", "calibracoes", "resultados"} <= set(mig["lojas"])
    assert mig["analises"] == ["v4-1"] and mig["dossies"] == 1 and len(mig["lojas"]) == 11


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_cartao_agua_no_solo(tmp_path):
    """Cartão "Água no solo e irrigação" no navegador (docs/AGUA_SOLO_ESPEC.md, 6.1): A37 e A38."""
    _imagens_dos_servicos(tmp_path)
    cena = np.empty((360, 480, 3))
    cena[:] = _camera(rgb_para_lab(rgb_da_notacao("2.5YR 4/6")))
    (tmp_path / "campo.jpg").write_bytes(_foto_de_celular(cena, SAMSUNG, quando="2026:12:16 10:00:00"))
    with _servidor(WEB) as base:
        out = json.loads(_node(SOIL / "tests" / "agua_navegador.js", base, tmp_path, timeout=120))
    assert out["erros"] == [] and out["estouro"] == [], (out["erros"], out["estouro"])
    assert max(out["largura"]) <= 360, out["largura"]

    # A38: em rascunho, o cartão diz o que falta; a argila do laboratório (25%) já está no campo, em g/kg
    assert out["rascunho"]["situacao"] == "Ainda não calculado: falta a revisão aprovada."
    assert 'Faça a consulta "Na coleta" e aprove a revisão' in out["rascunho"]["texto"]
    assert out["rascunho"]["argila"] == "250" and out["aberto"]
    assert out["invalido"]["situacao"] == "Corrija o dado para calcular." and "PST" in out["invalido"]["erro"]
    assert out["guardado_vazio"] is None and out["guardado_sem_calculo"]["campos"]["pst"] == "", "o dado apagado some"
    assert "Série diária da NASA POWER de 18/08/2026 a 15/12/2026 (120 dias)" in out["lista_meteo"]

    # A37: o cálculo acompanha a cultura, a fase e cada campo
    milho, final, completo = out["milho"], out["final"], out["completo"]
    assert milho["situacao"] == "Calculado para Milho com a revisão 1 da consulta." and milho["decisao"] == "Irrigar"
    for trecho in ("Milho, fase intermediária · situação em 15/12/2026", "e 250 g/kg", "argila do laboratório",
                   "117 de 120 dias com dado", "outubro", "não avaliados: informe a CE da água",
                   "Antes da correção pelas estações do INMET"):
        assert trecho in milho["texto"], trecho
    assert out["sobra"] == [0, 0], "as tabelas do cartão cabem em 360 px"
    # a conta da ET0 em cada mês e as estações, no quadro que abre
    assert "Crateús (CE), a 1 km" in out["correcao"] and out["correcao"].count("→") == 13, out["correcao"]
    assert "Feijão-caupi" in out["caupi"]["situacao"] and out["caupi"]["texto"] != milho["texto"]
    assert final["marcada"] == "final" and "Milho, fase final" in final["texto"] and final["texto"] != milho["texto"]
    assert completo["linhas"] == 1 and "Gotejamento 95%" in completo["texto"]
    assert "leve a moderada" in completo["texto"] and "lava os sais" in completo["texto"]
    assert "10% do chão" in out["ajuda"]

    # a loja agua traz o que foi digitado, a revisão usada e o resumo do resultado
    reg = out["guardado"]
    assert reg["cultura"] == "Milho" and reg["revisao"]["numero"] == 1 and reg["resultado"]["situacao"] == "ok"
    assert reg["campos"] == {"areia": "", "silte": "", "argila": "", "fase": "intermediaria", "sistema": "gotejamento",
                             "ecw": "1,2", "ras": "4", "cees": "", "pst": "", "zr": ""}

    # o laudo traz a mesma decisão e os mesmos números do cartão
    laudo = _texto_por_celula(tmp_path / "laudo_agua.pdf")
    frase = re.search(r"Toda a faixa provável.*?de ([\d,]+) a ([\d,]+) mm e a RAW, de ([\d,]+) mm", completo["texto"])
    assert frase and all(n in laudo for n in frase.groups()), completo["texto"][:400]
    assert "argila do laboratório e silte estimado pela imagem" in laudo

    # reaberto sem internet, o cartão volta como estava; a análise nova começa vazia
    volta = out["reaberto"]
    assert volta["texto"] == completo["texto"] and volta["pedidos"] == 0 and volta["mesmo_registro"]
    digitado = {k: volta["campos"][k] for k in ("ecw", "sistema", "argila")}
    assert digitado == {"ecw": "1,2", "sistema": "gotejamento", "argila": "250"}
    assert set(out["nova"]["campos"].values()) == {""} and out["nova"]["fase"] == "intermediaria"
    assert out["nova"]["situacao"].startswith("Ainda não calculado")


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_no_navegador_imovel_no_app(tmp_path):
    """Cartão "Imóvel e melhor uso da área" no navegador (docs/IMOVEL_USO_ESPEC.md): I22."""
    _imagens_dos_servicos(tmp_path)
    cena = np.empty((360, 480, 3))
    cena[:] = _camera(rgb_para_lab(rgb_da_notacao("2.5YR 4/6")))
    (tmp_path / "campo.jpg").write_bytes(_foto_de_celular(cena, SAMSUNG, quando="2026:12:16 10:00:00"))
    with _servidor(WEB) as base:
        out = json.loads(_node(SOIL / "tests" / "imovel_navegador.js", base, tmp_path, timeout=120))
    assert out["erros"] == [] and out["estouro"] == [], (out["erros"], out["estouro"])
    assert max(out["largura"]) <= 360 and out["sobra"] == [0], (out["largura"], out["sobra"])
    assert out["esperando"].startswith("Esperando as camadas, o relevo e a drenagem")

    # o cartão: polígono do CAR, mapa, legenda e os quadros fechados
    cartao, texto = out["cartao"], out["cartao"]["texto"]
    codigo = "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2"
    assert texto.startswith("Imóvel do Cadastro Ambiental Rural (CAR) que contém a amostra") and codigo in texto
    assert "A área calculada" in texto and "difere da declarada (163,9 ha)" in texto
    assert cartao["mapa"].startswith("Mapa síntese do imóvel: classes de uso") and cartao["partes"] >= 1
    assert cartao["legenda"] >= 2 and cartao["abertos"] == 0

    # o arquivo tem o imóvel, uma feição por gleba e um ponto por gleba, com as áreas do cartão
    assert re.fullmatch(r"imovel_CRA-IMOVEL_2026-12-16_\d{4}\.geojson", out["arquivo"])
    mapa = json.loads((tmp_path / "imovel.geojson").read_text(encoding="utf-8"))["features"]
    tipos = {t: [f["properties"] for f in mapa if f["properties"]["tipo"] == t]
             for t in ("imovel", "gleba", "ponto_de_referencia", "amostra")}
    glebas = tipos["gleba"]
    assert len(tipos["imovel"]) == len(tipos["amostra"]) == 1 and tipos["imovel"][0]["codigo"] == codigo
    assert len(glebas) == len(tipos["ponto_de_referencia"]) == out["guardado"]["mapas"] >= 1
    assert out["guardado"]["levantamento"] == len(glebas) and not out["guardado"]["grade"]
    assert f"Glebas e pontos para as próximas amostras ({len(glebas)})" in texto
    maior = f"{glebas[0]['area_ha']:.1f}".replace(".", ",") + " ha"
    assert glebas[0]["uso"] in out["aberto"] and maior in out["aberto"]

    # o laudo traz a mesma divisão, os vértices e o aviso
    laudo = _corrido(_texto_pdf(tmp_path / "laudo_imovel.pdf")[1])
    for trecho in ("7.1 Polígono analisado", "7.2 Mapa síntese", "Vértices do polígono", codigo, maior,
                   "desmembramento, loteamento nem georreferenciamento"):
        assert trecho in laudo, trecho

    # sem internet volta igual; sem o SICAR, fica o polígono de antes; mapas antigos pedem a consulta e ela refaz tudo
    assert out["reaberto"] == {"texto": texto, "pedidos": 0}
    assert out["sem_sicar"] == {"texto": texto, "car": "ok"}
    assert "versão anterior do aplicativo" in out["antigo"] and out["antigo"].endswith("Consultar de novo")
    assert out["refeito"] == texto


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_no_navegador_analise_integrada(tmp_path):
    """Cartão "Análise integrada do solo" no navegador (docs/CRUZAMENTOS_ESPEC.md): A1 a A4."""
    _imagens_dos_servicos(tmp_path)
    cena = np.empty((360, 480, 3))
    cena[:] = _camera(rgb_para_lab(rgb_da_notacao("2.5YR 4/6")))
    (tmp_path / "campo.jpg").write_bytes(_foto_de_celular(cena, SAMSUNG, quando="2026:12:16 10:00:00"))
    with _servidor(WEB) as base:
        out = json.loads(_node(SOIL / "tests" / "integrada_navegador.js", base, tmp_path, timeout=120))
    assert out["erros"] == [] and out["estouro"] == [], (out["erros"], out["estouro"])
    assert max(out["largura"]) <= 360 and out["sobra"] == [0], (out["largura"], out["sobra"])
    assert out["sobra_pior"] == 0

    # antes do clima, o cartão diz o que falta e leva à meteorologia; depois, a classe e os itens por gravidade
    assert out["antes"]["texto"].startswith("Ainda não dá para dizer a classe de aptidão agrícola: falta")
    assert "cartao-meteo" in out["antes"]["botoes"] and "cartao-agua" not in out["antes"]["botoes"]
    depois = out["depois"]
    assert depois["texto"].startswith("Aptidão agrícola: ") and depois["falta"] == ["cartao-agua"]
    ordem = ["alerta", "atenção", "informativo", "favorável"]
    niveis = [ordem.index(nivel) for _, nivel, _ in depois["itens"]]
    assert niveis == sorted(niveis) and all(aberto == (nivel == "alerta") for _, nivel, aberto in depois["itens"])
    for trecho in ("O fósforo de 6,0 mg/dm³ fica na classe", "O potássio de 30 mg/dm³ é"):
        assert trecho in depois["texto"], trecho

    # a água digitada muda os sais, o laudo sai com as mesmas frases e a análise reaberta sem internet volta igual
    com_agua = out["com_agua"]["texto"]
    sais = "Cada 100 mm de uma água com CE de 1,2 dS/m deixam cerca de 840 kg de sais"
    assert sais in com_agua
    laudo = _corrido(_texto_pdf(tmp_path / "laudo_integrada.pdf")[1])
    classe = re.match(r"Aptidão agrícola: (\S+) ", com_agua).group(1)
    for trecho in ("8 ANÁLISE INTEGRADA DO SOLO", f"A classe é {classe}", sais):
        assert trecho in laudo, trecho
    assert out["reaberto"] == com_agua


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_no_navegador_hortalicas(tmp_path):
    """Cartão "Hortaliças" no navegador (docs/HORTALICAS_ESPEC.md, seção 6): do solo ao mês, ao laudo e à reabertura."""
    _imagens_dos_servicos(tmp_path)
    cena = np.empty((360, 480, 3))
    cena[:] = _camera(rgb_para_lab(rgb_da_notacao("2.5YR 4/6")))
    (tmp_path / "campo.jpg").write_bytes(_foto_de_celular(cena, SAMSUNG, quando="2026:12:16 10:00:00"))
    with _servidor(WEB) as base:
        out = json.loads(_node(SOIL / "tests" / "horta_navegador.js", base, tmp_path, timeout=120))
    assert out["erros"] == [] and out["estouro"] == [], (out["erros"], out["estouro"])
    assert max(out["largura"]) <= 360, out["largura"]

    # sem o clima, a época sai do mapa e do solo, e o cartão leva à meteorologia; com ele, a rega entra e só falta o sal
    conta = r"Das 48 hortaliças, .+ não são indicadas neste local\."
    antes, depois = out["antes"], out["depois"]
    assert antes["texto"].startswith("Em dezembro, ") and re.search(conta, antes["texto"])
    assert "cartao-meteo" in antes["botoes"] and "L/m² por dia" not in antes["texto"]
    assert depois["texto"].startswith("Em dezembro, ") and depois["botoes"] == ["cartao-agua"]
    assert "L/m² por dia no mês mais exigente" in depois["texto"] and depois["regiao_oculta"] is True
    # o mapa diz que é Ceará: morango fica de fora com o motivo
    assert "Morango. A Embrapa não recomenda o plantio no Nordeste em nenhum mês." in depois["texto"]

    # o mês escolhido vai para o laudo e volta com a análise reaberta sem internet
    marco = out["marco"]
    assert marco.startswith("Em março, ") and marco != depois["texto"]
    laudo = _corrido(_texto_pdf(tmp_path / "laudo_horta.pdf")[1])
    frases = [re.match(r"Em março, [^.]+\.", marco).group(0), re.search(conta, marco).group(0)]
    for trecho in ["9 HORTALIÇAS PARA HORTA ESCOLAR", "10 CONSIDERAÇÕES FINAIS"] + frases:
        assert trecho in laudo, trecho
    assert out["reaberto"] == marco and out["mes_reaberto"] == "3"

    # contas refeitas: poucas só com a foto, todas com a água e o mapa, e a mesma lista no laudo (docs/PROVAS_ESPEC.md)
    poucas, todas = antes["contas"], depois["contas"]
    n = [int(re.fullmatch(r"(\d+) de \1", c["pilula"]).group(1)) for c in (poucas, todas)]
    assert 7 <= n[0] < 12 and n[1] >= 19 and "Água que falta" not in poucas["texto"], n
    assert "ET0 de 13/12/2026" in todas["texto"]
    assert "A decisão da irrigação" in todas["texto"] and out["contas_estouro"] == []
    for trecho in ("APÊNDICE A – MEMORIAL DE CÁLCULO E VERIFICAÇÃO", "contas, todas conferem", "ET0 de 13/12/2026"):
        assert trecho in laudo, trecho

    # laboratório digitado depois: os critérios do SiBCS e a contraprova da calagem se refazem, e a classe não muda
    vazio, medido = out["criterios"]["antes"], out["criterios"]["depois"]
    assert vazio["classe"] == medido["classe"] and out["criterios"]["estouro"] == [], out["criterios"]
    assert "Contraprova:" not in vazio["correcao"] and "Contraprova: Outro método usa" in medido["correcao"]
    assert re.fullmatch(r"\d não atendidos?", medido["selo"]) and "e não troca de classe" in medido["texto"]
    # as duas camadas não se misturam: a de cima muda a calagem e as faixas; a de baixo, os critérios do B e o gesso
    cima, recusado = out["criterios"]["cima"], out["criterios"]["recusado"]
    assert cima["selo"] == vazio["selo"] and "Contraprova:" in cima["correcao"]
    assert "laboratório 5,6: " in cima["faixas"]
    assert "laboratório" not in vazio["faixas"].split("São faixas")[0] and cima["faixas"] == medido["faixas"]
    assert "Subsolo pobre, medido na camada de baixo: saturação por Al de 31%" in medido["correcao"]
    assert "Subsolo pobre" not in cima["correcao"] + recusado["correcao"]
    assert "m% da camada de baixo “310”: fora da faixa" in recusado["aviso"] and "310" not in recusado["correcao"]

    # observação de campo que a meteorologia não sustenta: o aviso diz onde corrigir, sem botão de aprovar
    assert "Afirmação sem suporte (tornado)" in out["sem_suporte"] and "no passo 3 do formulário" in out["sem_suporte"]
    assert "Aprovar" not in out["sem_suporte"]


def _confere_estatistica(out, aud, tab):
    """Aba Estatística (1.6.0): levantamentos completados, laboratório importado e cálculos gravados no banco."""
    assert "Análises no aparelho 4" in out["est_resumo_antes"] and "Com território 1" in out["est_resumo_antes"]
    assert "Com laboratório 3 (lab_ph 3, lab_argila 1, lab_mo 1, produtividade 2)" in out["est_resumo_antes"]
    assert "Pendente: 3 pontos sem território; 3 pontos e datas sem geociências." in out["est_resumo_antes"]
    assert out["est_completar"] == "Concluído. 6 levantamentos gravados.", out["est_completar"]
    for trecho in ("Com território 4", "Com geociências 4", "Todas as análises com coordenadas já têm levantamento."):
        assert trecho in out["est_resumo"], trecho
    prev = out["est_lab_previa"]
    for trecho in ("laboratorio.csv", "4 linhas", "prontas para gravar 2", "sem análise correspondente 1",
                   "sem valor aceito 1", "Linha 4 (xx9): sem análise correspondente.",
                   "Linha 5, lab_ph “abc”: não é número", "Gravar 2 linhas"):
        assert trecho in prev, trecho
    assert out["est_lab_gravado"].startswith("2 análises atualizadas") and "laboratorio.csv" in out["est_lab_gravado"]
    assert out["est_opcoes_alvo"] == ["lab_ph", "lab_argila", "lab_mo", "lab_p", "produtividade"]
    cor = out["est_correlacoes"]
    assert "ρ de Spearman entre pH em água" in cor and "em 4 análises" in cor and "Benjamini-Hochberg" in cor
    assert "Amostra pequena" in cor and cor.count("Associação não é causa.") == 1, "o aviso aparece uma vez, no fim"
    assert "Kruskal-Wallis" in out["est-grupo-resultado"] or "pelo menos dois grupos" in out["est-grupo-resultado"]
    assert out["est-pca-resultado"]
    assert "O I de Moran precisa de pelo menos 10 análises com coordenadas e valor (há 4)" in out["est-esp-resultado"]
    assert "Alvo: pH em água" in out["est_preditores"] and "a predição exige 30" in out["est_preditores"]
    calc = out["est_calculos"]
    assert sorted(c["tipo"] for c in calc) == ["componentes", "correlacoes", "espacial", "grupos", "preditores"], calc
    assert len({c["sha"] for c in calc}) == 1 and re.fullmatch(r"[0-9a-f]{64}", calc[0]["sha"]), \
        "mesma tabela, mesmo SHA-256"
    assert out["largura_estatistica"] <= 400
    # tabela exportada na aba = a do "Sobre"; laboratório e geociências entram como colunas. Entre as duas exportações,
    # a aba Crédito rural consultou de novo o território do ponto P01-Bw: muda só a data da consulta (o relevo vai
    # junto)
    t2 = list(csv.DictReader(io.StringIO(pathlib.Path(out["tabela.csv"]["arquivo"]).read_text(encoding="utf-8-sig"))))
    assert out["tabela.csv"]["nome"].startswith("variaveis_estatistica")
    antes, depois = (next(t for t in x if t["amostra"] == "P01-Bw") for x in (t2, tab))
    assert depois["terr_consulta_utc"] > antes["terr_consulta_utc"]

    def sem_data(tabela):
        return [
            {k: v for k, v in t.items() if not (t["amostra"] == "P01-Bw" and k == "terr_consulta_utc")} for t in tabela
        ]

    assert sem_data(t2) == sem_data(tab)
    por = {t["amostra"]: t for t in tab}
    assert [por[a]["lab_ph"] for a in ("P01-Bw", "lv1", "lv2", "la1")] == ["5.6", "5.1", "4.8", "6"]
    assert por["lv2"]["lab_argila"] == "55" and por["la1"]["lab_p"] == "12" and por["lv1"]["produtividade"] == "2800"
    assert por["la1"]["lab_origem"] == "importacao" and por["lv1"]["lab_origem"] == "planilha do lote"
    assert all(t["esp_ndvi"] and t["terr_consulta_utc"] and t["geo_consulta_utc"] for t in tab), "levantamento em todas"
    texto_dic = pathlib.Path(out["dicionario.csv"]["arquivo"]).read_text(encoding="utf-8-sig")
    dic = list(csv.DictReader(io.StringIO(texto_dic)))
    assert out["dicionario.csv"]["nome"].startswith("dicionario_variaveis")
    assert [d["campo"] for d in dic] == list(tab[0])
    # auditoria: todas as lojas do banco. O território do ponto P01-Bw foi consultado quatro vezes: na análise, no lote
    # e duas na aba Crédito rural; as que caem no mesmo segundo têm o mesmo código e viram um registro
    do_ponto = sorted((x for x in aud["levantamentos"] if x["tipo"] == "territorio"
                       and x["ponto"] == "-15.780000,-47.930000"), key=lambda x: x["consultado_em"])
    assert len(aud["levantamentos"]) - len(do_ponto) == 6 and len(do_ponto) in (2, 3, 4)
    assert len(aud["laboratorio"]) == 4 and len(aud["estatisticas"]) == 5
    relevo = do_ponto[-1]["resultado"]["terreno"]
    assert relevo and relevo["altitude_m"] == pytest.approx(float(depois["terr_altitude_m"]))
    assert {x["origem"] for x in aud["laboratorio"]} == {"formulario", "planilha do lote", "importacao"}
    assert all(x["arquivo"]["sha256"] for x in aud["laboratorio"] if x["origem"] != "formulario")
    assert [d["campo"] for d in aud["dicionario"]] == list(tab[0])


# ----------------------------------------------------------------- versão --
def test_apk_publicado_e_versao_coerente():
    autor = json.loads((SOIL / "dados" / "autor.json").read_text(encoding="utf-8"))
    versao = autor["versao"]
    gradle = (SOIL / "android" / "app" / "build.gradle").read_text(encoding="utf-8")
    assert f"versionName = '{versao}'" in gradle
    assert int(re.search(r"versionCode = (\d+)", gradle).group(1)) >= 3
    apk = SOIL / "dist" / f"geomaker-solo-v{versao}.apk"
    assert apk.is_file(), apk
    assert [p.name for p in (SOIL / "dist").glob("*.apk")] == [apk.name], "só o APK da versão atual"
    for doc in (REPO / "README.md", SOIL / "README.md", REPO / "site" / "index.html"):
        txt = doc.read_text(encoding="utf-8")
        assert f"geomaker-solo-v{versao}.apk" in txt, doc
        assert "geomaker-solo-v1.1.0.apk" not in txt, doc
    # o APK leva exatamente o app web atual (nada esquecido de recompilar)
    with zipfile.ZipFile(apk) as z:
        nomes = set(z.namelist())
        for arq in sorted(WEB.rglob("*")):
            if arq.is_file():
                rel = "assets/" + arq.relative_to(WEB).as_posix()
                assert rel in nomes, rel
                assert z.read(rel) == arq.read_bytes(), f"{rel} desatualizado no APK"


# ---------------------------------------------------------------- Android --
ANDROID = SOIL / "android" / "app" / "src" / "main"


def _br(x, casas=1):
    """Número como o app escreve (n1): ponto de milhar, vírgula decimal e até `casas` decimais."""
    t = f"{x:,.{casas}f}".replace(",", "_").replace(".", ",").replace("_", ".")
    return t.rstrip("0").rstrip(",") if "," in t else t


def _confere_credito(out, aud, versao):
    """Aba Crédito rural (1.7.0): dossiê de triagem no ponto P01-Bw com as respostas gravadas das fontes online
    (tests/agro/online), conferidas contra o módulo Python; banco, exportação, minuta e auditoria na versão 3."""
    c = out["credito"]
    online = SOIL / "tests" / "agro" / "online"
    assert c["aviso"] == (
        "O app organiza o dossiê e faz triagem: não aprova crédito. Quem decide é o agente financeiro, e o parecer "
        "é do profissional habilitado."
    )
    assert re.match(
        r"Dossiê GMS-DC-\d{8}-[0-9A-F]{6} · Impedimentos sociais, ambientais e climáticos \(MCR 2-9\)", c["codigo"]
    )
    assert (c["selo_novo"], c["selo_alterado"], c["selo_salvo"]) == (
        "Dossiê novo, ainda não salvo",
        "Alterações não salvas",
        "Tudo salvo",
    )
    assert c["perfis"] == [x["id"] for x in AGRO["perfis"]]
    assert c["lista_inicial"] == "Nenhum dossiê salvo neste aparelho."
    # ponto: o levantamento gravado na análise (CAR de Crateús) e depois o completo, com o relevo, feito agora
    car = "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2"
    assert "copiado para o dossiê" in c["ponto_msg_gravado"]
    for trecho in (
        "Crateús – CE (IBGE 2304103)", f"CAR do ponto {car}", "Situação e tipo ativo · imóvel rural",
        "Área declarada 163,8851 ha", "Módulos fiscais no CAR 2,0486", "Classe do imóvel pequena propriedade",
        "confere com o CAR", "Semiárido sim", "Área de atuação da SUDENE sim", "Módulo fiscal 80,00 ha",
    ):
        assert trecho in c["ponto"], trecho
    assert c["modulos_car"] == "Vazio usa o do CAR do ponto: 2,0486."
    n = len(TERRITORIO["fontes"])
    assert re.fullmatch(rf"Território consultado em .+: {n} de {n} camadas responderam\.", c["ponto_msg_agora"])
    assert c["car"] == car
    assert re.fullmatch(rf"Território consultado em .+: {n - 1} de {n} camadas responderam; "
                        r"1 ficou com a resposta da consulta anterior\.", c["ponto_msg_sem_car"])
    assert re.search(rf"CAR do ponto {car} \(consulta de \d\d/\d\d/\d{{4}}", c["ponto_sem_car"])
    assert c["relevo_sem_servico"]["altitude_m"] > 0
    assert f"O CAR {car} não consta da lista" in c["lista_mma"] and "Não constar não prova" in c["lista_mma"]
    # evidência: só o tipo, o SHA-256, o tamanho e a data
    conteudo = b"%PDF-1.4\n% recibo de teste do e2e\n"
    sha = hashlib.sha256(conteudo).hexdigest()
    ev = "ev-" + sha[:12]
    assert c["evidencia_msg"] == f"Evidência {ev} anexada: guardados só o tipo, o SHA-256, o tamanho e a data."
    assert f"{ev} · SHA-256 {sha[:12]}… · {len(conteudo)} bytes" in c["evidencias"]
    # requisitos: a triagem do app fica pendente até a pessoa registrar; o do edital sem cláusula fica pendente
    assert c["requisito_car_triagem"] == "CAR do imóvel inscrito, sem cancelamento nem suspensão pendente"
    assert c["requisito_car_aberto"] and c["requisito_car"].startswith(
        "CAR do imóvel inscrito, sem cancelamento nem suspensão atendido (documentado) Cláusula: MCR 2-9-2 e 2-9-3"
    )
    assert "sem cláusula de base: fica pendente" in c["extras"]
    assert c["requisito_edital"] == "Declaração de aptidão do edital (edital) pendente"
    # calculadoras e fontes online: os números da tela são os do módulo Python (paridade com web/agro.js nos testes
    # de agro)
    solo = AG.zarc_solo(50, 30, 20, {})
    assert f"Tipo {solo['tipo']['tipo']} (IN SPA/MAPA 2/2021)" in c["solo"] and solo["tipo"]["tipo"] == 2
    assert f"AD {_br(solo['ad']['ad'], 2)} mm/cm, classe {solo['ad']['classe']}" in c["solo"]
    assert c["solo_lab"] == (
        "Argila de laboratório da análise do ponto: 48,0% (referência; o campo não é preenchido sozinho)."
    )
    agua = AG.agua_soilgrids(json.loads((online / "soilgrids_agua.json").read_text(encoding="utf-8")), 100)
    assert f"Água disponível estimada pelo SoilGrids até 100 cm: {_br(agua['total_mm'])} mm" in c["soilgrids"]
    assert c["zarc"].startswith("Feijão, solo AD5:") and "Confira a portaria vigente" in c["zarc"] and not c["zarc_msg"]
    power = json.loads((online / "power_mensal_2001_2025.json").read_text(encoding="utf-8"))
    clima = AG.clima_power(power)
    clima = AG.et0_mensal(clima, AG.ajuste_inmet(clima["lat"], clima["lon"], AJUSTE_ET0))
    et0 = [float(x.replace(",", ".")) for x in c["et0"]]
    assert et0 == pytest.approx([m["et0_mm"] for m in clima["meses"]], abs=0.051), "ET0 da POWER nos 12 meses, editável"
    assert f"{_br(clima['total_et0_mm'], 0)} mm no ano" in c["power"] and "não é medição no imóvel" in c["power"]
    assert f"{_br(clima['total_et0_nasa_mm'], 0)} mm sem a correção pelas estações do INMET" in c["power"]
    # dossiê preenchido até a 1.7.0: a ET0 da NASA sem a correção é apontada, e preencher de novo resolve
    assert "sem a correção" not in c["et0_antiga"]["antes"] and "Preencha de novo" in c["et0_antiga"]["aviso"]
    assert c["et0_antiga"]["depois"] == "" and c["et0_antiga"]["valores"] == c["et0"]
    meses = [{"mes": m, "et0_mm": et0[m - 1], "kc": 1.05, "chuva_efetiva_mm": 0, "contribuicao_solo_mm": 0}
             for m in range(7, 13)]
    irr = AG.irrigacao_mensal(2, 0.85, meses)
    volume, pico = _br(irr["total_m3"]), _br(irr["pico"]["volume_m3"])
    assert c["irrigacao"].startswith(
        f"Volume nos meses calculados: {volume} m³; maior em outubro ({pico} m³)."
    ), c["irrigacao"]
    assert "Fora do cálculo (sem ET0 ou sem Kc): janeiro, fevereiro, março, abril, maio, junho." in c["irrigacao"]
    assert c["chuva_visivel"] == [""] * 6 + ["0"] * 6, "vazio vira 0 visível só nos meses que entram no cálculo"
    periodos = [{"receita": r, "custo": 0, "investimento": i, "liberacao": 0, "servico_divida": 0}
                for r, i in ((0, 1000), (600, 0), (600, 0))]
    vb = AG.viabilidade({"taxa": 0.1, "periodos": periodos})
    assert _br(vb["vpl"], 2) == "41,32"
    assert c["viabilidade"].startswith(f"VPL {_br(vb['vpl'], 2)} · TIR {_br(100 * vb['tir'], 2)}% por período")
    assert "Receita com um período de atraso" in c["viabilidade"] and c["custo_visivel"] == ["0", "0", "0"]
    for serie, unidade in (("432", "% a.a."), ("13522", "%"), ("20770", "% a.a.")):
        resposta = json.loads((online / f"sgs_{serie}.json").read_text(encoding="utf-8"))
        u = AG.ler_sgs(resposta, datetime.date.today().isoformat())["ultimo"]
        dia = datetime.date.fromisoformat(u["data"]).strftime("%d/%m/%Y")
        assert f"{serie} " in c["sgs"] and f"{_br(u['valor'], 2)}{unidade} em {dia}" in c["sgs"], (serie, c["sgs"])
    pam = AG.ler_pam(json.loads((online / "pam_crateus.json").read_text(encoding="utf-8")))
    milho = next(x for x in pam["produtos"] if x["codigo"] == "40122")["rendimento"]
    assert f"Milho (em grão) {_br(milho['media'], 0)} {_br(milho['min'], 0)}–{_br(milho['max'], 0)} nenhum" in c["pam"]
    assert "Soja (em grão) — — sem área plantada no período" in c["pam"]
    # resultado: só a linha registrada está atendida; o resto pede análise. Nada de "aprovado"
    assert c["resultado_antes"].startswith("pendências para análise")
    assert "atendido (documentado) 1" in c["resultado_antes"]
    assert c["largura"] <= 400 and c["transbordam"] == [], c["transbordam"]
    # banco: um dossiê, normalizado (sem nome de arquivo), com as fontes consultadas
    banco = c["banco"]
    assert len(banco) == 1
    d = banco[0]
    assert d["perfil"] == "mcr_2_9" and d["perfil_revisado_em"]
    assert d["operacao"] == {
        "data": "2027-02-10", "recursos": "controlados", "finalidade": "custeio", "modulos_fiscais": None,
        "coletivo": None,
    }
    evidencias = [(e["id"], e["tipo"], e["sha256"], e["bytes"]) for e in d["evidencias"]]
    assert evidencias == [(ev, "car_demonstrativo", sha, len(conteudo))]
    reg = d["requisitos"]["mcr_2_9_3"]
    assert reg["estado"] == "ATENDIDO_DOCUMENTADO" and reg["evidencias"] == [ev] and reg["conferido_em"]
    assert [x["id"] for x in d["extras"]] == ["edital-1"] and not d["extras"][0]["base"]
    assert set(d["fontes"]) == {"lista_mma", "power", "soilgrids", "pam", "sgs_432", "sgs_13522", "sgs_20770"}
    assert all(d["fontes"][k]["resultado"]["situacao"] == "ok" for k in d["fontes"]), d["fontes"]
    assert d["fontes"]["lista_mma"]["resultado"]["consta"] is False
    assert all(d["calculos"][k] for k in ("solo", "irrigacao", "viabilidade"))
    janela = d["calculos"]["solo"]["janela"]
    assert janela["solo"] == "AD5" and janela["resultado"]["situacao"] == "INDICADO"
    assert janela["fonte"]["url"].startswith("https://")
    # exportação: geomaker-dossie-1, igual ao banco, com o início do SHA-256 no nome
    arq = pathlib.Path(c["exportado"]["arquivo"])
    m = re.fullmatch(
        r"dossie_GMS-DC-\d{8}-[0-9A-F]{6}_\d{4}-\d{2}-\d{2}_\d{4}_([0-9a-f]{12})\.json", c["exportado"]["nome"]
    )
    assert m and hashlib.sha256(arq.read_bytes()).hexdigest().startswith(m.group(1)), c["exportado"]["nome"]
    exp = json.loads(arq.read_text(encoding="utf-8"))
    assert exp["esquema"] == "geomaker-dossie-1" and exp["app_versao"] == versao and exp["dossie"] == d
    assert exp["avaliacao"]["situacao"] == "PENDENCIAS_PARA_ANALISE"
    assert exp["registro_normas"]["versao"] == AGRO["versao"]
    # minuta: MINUTA em todas as páginas, o código do dossiê e a evidência pelo SHA-256
    assert re.fullmatch(r"minuta_GMS-DC-\d{8}-[0-9A-F]{6}_\d{4}-\d{2}-\d{2}_\d{4}\.pdf", c["minuta"]["nome"])
    leitor, minuta, _ = _texto_pdf(c["minuta"]["arquivo"])
    assert all("MINUTA" in p.extract_text() for p in leitor.pages) and len(leitor.pages) >= 11
    codigo = re.search(r"GMS-DC-\d{8}-[0-9A-F]{6}", c["codigo"]).group(0)
    assert codigo in minuta and "DOSSIÊ DE TRIAGEM PARA CRÉDITO RURAL" in minuta and sha[:16] in minuta.replace(" ", "")
    # auditoria na versão 3 com o dossiê; reaberto depois de recarregar, igual
    assert aud["dossies"] == [d]
    r = out["credito_reaberto"]
    assert r == {
        "codigo": c["codigo"], "selo": "Tudo salvo", "resultado": c["resultado_antes"], "data": "2027-02-10", "car": car
    }
    # privacidade e linguagem: o nome do arquivo da evidência não aparece; nada diz "aprovado" ou "aprovada" (A15)
    textos = {
        "tela": c["tela"], "banco": json.dumps(banco, ensure_ascii=False),
        "exportação": arq.read_text(encoding="utf-8"), "minuta": minuta,
        "auditoria": json.dumps(aud["dossies"], ensure_ascii=False),
    }
    for onde, txt in textos.items():
        assert c["nome_evidencia"] not in txt, onde
        assert not re.search(r"aprovad[oa]", txt, re.I), onde


def _permissoes_do_manifesto():
    return set(
        re.findall(
            r'<uses-permission android:name="([^"]+)"', (ANDROID / "AndroidManifest.xml").read_text(encoding="utf-8")
        )
    )


def _corpo_do_metodo(java, nome):
    """Texto de um método Java, do nome até a chave que o fecha."""
    i = java.index(nome + "(")
    i = java.index("{", i)
    nivel, j = 0, i
    while True:
        nivel += {"{": 1, "}": -1}.get(java[j], 0)
        if nivel == 0:
            return java[i:j + 1]
        j += 1


def test_android_14_ou_superior_abre_com_o_envio_diario_agendado():
    """Android 14+ (API 34) lança SecurityException em JobScheduler.schedule quando o trabalho exige rede e o
    app não declara ACCESS_NETWORK_STATE. O agendamento roda na abertura do app (com o envio autorizado):
    sem a permissão, o app fechava ao abrir no Android 14, 15 e 16."""
    fontes = {
        f.name: f.read_text(encoding="utf-8") for f in (ANDROID / "java" / "org" / "geomaker" / "solo").glob("*.java")
    }
    permissoes = _permissoes_do_manifesto()
    if any(re.search(r"setRequiredNetwork(Type)?\(", t) for t in fontes.values()):
        assert "android.permission.ACCESS_NETWORK_STATE" in permissoes
    if any("setPersisted(true)" in t for t in fontes.values()):
        assert "android.permission.RECEIVE_BOOT_COMPLETED" in permissoes
    # o envio para a pesquisa é acessório: uma falha ao agendar não pode impedir o app de abrir
    coleta = fontes["Coleta.java"]
    for metodo in ("static void agendar", "static boolean agendarTrabalho"):
        assert "catch (RuntimeException" in _corpo_do_metodo(coleta, metodo), metodo
    abrir = _corpo_do_metodo(fontes["MainActivity.java"], "void onCreate")
    assert "Coleta.iniciar(this)" in abrir and "agendarTrabalho" not in abrir
    assert "catch (RuntimeException" in _corpo_do_metodo(coleta, "static void iniciar")
    assert "catch (RuntimeException" in _corpo_do_metodo(fontes["ReceptorColeta.java"], "void onReceive")
    # o envio roda fora da tela (linha de execução própria): exceção não tratada ali fecharia o app em segundo plano
    assert "| RuntimeException e)" in _corpo_do_metodo(coleta, "static boolean enviarPendentes")


def test_apk_publicado_declara_as_permissoes_do_manifesto():
    versao = json.loads((SOIL / "dados" / "autor.json").read_text(encoding="utf-8"))["versao"]
    with zipfile.ZipFile(SOIL / "dist" / f"geomaker-solo-v{versao}.apk") as z:
        binario = z.read("AndroidManifest.xml")
    for p in sorted(_permissoes_do_manifesto()):
        assert (
            p.encode("utf-16-le") in binario or p.encode("utf-8") in binario
        ), f"{p} não está no APK publicado: recompile"
    assert (
        "android.permission.ACCESS_NETWORK_STATE".encode("utf-16-le") in binario
        or b"android.permission.ACCESS_NETWORK_STATE" in binario
    )


def test_paginas_do_app_carregam_os_modulos_novos():
    html = (WEB / "index.html").read_text(encoding="utf-8")
    ordem = [m.group(1) for m in re.finditer(r'<script src="([^"]+)"', html)]
    # estatistica.js, agro.js e agua.js antes de meteorologia.js, que usa GeoAgua; laudo_*.js antes de relatorio.js
    assert ordem == ["erros.js", "dados.js", "modelo.js", "motor.js", "pesquisa.js", "calibracao.js", "telas.js",
                     "mapa.js", "territorio.js", "estatistica.js", "agro.js", "agua.js", "meteorologia.js",
                     "geociencias.js", "imovel.js", "cruzamentos.js", "hortalicas.js", "preditores.js", "variaveis.js",
                     "pdf.js", "laudo_agua.js", "laudo_solo.js", "laudo_imovel.js", "laudo_cruzamentos.js",
                     "laudo_hortalicas.js", "verificacao.js", "laudo_memorial.js", "criterios.js",
                     "laudo_criterios.js", "relatorio.js",
                     "dossie.js", "minuta.js", "creditos.js", "coleta.js", "aba_estatistica.js", "aba_credito.js",
                     "tela_calibracao.js", "tela_agua.js", "tela_imovel.js", "tela_cruzamentos.js",
                     "tela_hortalicas.js", "tela_memorial.js", "tela_criterios.js", "guardados.js",
                     "app.js"]
    for arq in ordem:
        assert (WEB / arq).is_file(), arq
    # o TensorFlow.js (1,4 MB) é carregado pelo app depois que a tela está pronta, e não no modo seguro
    assert (WEB / "vendor" / "tf.min.js").is_file() and '"vendor/tf.min.js"' in (WEB / "app.js").read_text(
        encoding="utf-8"
    )



def test_autor_e_orcid_na_tela_principal_e_no_aviso_de_erro():
    """O nome do autor e o ORCID ficam no HTML (aparecem mesmo sem JavaScript) e conferem com dados/autor.json."""
    autor = json.loads((SOIL / "dados" / "autor.json").read_text(encoding="utf-8"))
    html = (WEB / "index.html").read_text(encoding="utf-8")
    tela = re.sub(r"<dialog.*?</dialog>", "", html, flags=re.S)  # o que se vê sem abrir nenhuma janela
    topo = re.search(r'<header class="topo">.*?</header>', tela, re.S).group(0)
    assert autor["autor"] in topo
    faixa = re.search(r'<p class="autoria" id="autoria">.*?</p>', tela, re.S).group(0)
    assert autor["autor"] in faixa and autor["orcid"] in faixa and f'href="{autor["orcid_url"]}"' in faixa
    rodape = re.search(r'<footer class="rodape" id="rodape">.*?</footer>', tela, re.S).group(0)
    assert autor["autor"] in rodape and autor["orcid"] in rodape and "sem vínculo com a Embrapa" in rodape
    # o aviso de erro não depende de nenhum outro arquivo: leva o contato do autor embutido
    erros = (WEB / "erros.js").read_text(encoding="utf-8")
    assert autor["whatsapp_url"] in erros and autor["autor"] in erros
    assert "GEO_DADOS" in erros, "usa a versão de dados.js quando ele carregou"


def test_sem_webview_o_app_avisa_em_vez_de_fechar():
    """Sem o componente WebView do sistema (desativado ou em atualização), criar a WebView lança exceção:
    o app mostra um aviso com o que fazer e não fecha sozinho."""
    java = (ANDROID / "java" / "org" / "geomaker" / "solo" / "MainActivity.java").read_text(encoding="utf-8")
    criar = _corpo_do_metodo(java, "protected void onCreate")
    assert "criarWeb(" in criar and "avisarSemWebView(" in criar
    assert "catch (RuntimeException" in _corpo_do_metodo(java, "private WebView criarWeb")
    aviso = _corpo_do_metodo(java, "private void avisarSemWebView")
    assert "Android System WebView" in aviso
    for metodo in ("protected void onResume", "protected void onPause", "protected void onDestroy",
                   "protected void onSaveInstanceState", "public void onBackPressed"):
        assert "web == null" in _corpo_do_metodo(java, metodo) or "web != null" in _corpo_do_metodo(
            java, metodo
        ), metodo


def test_queda_do_webview_reabre_o_app_em_modo_seguro():
    """Se o processo que desenha a página cair (falha do WebView ou da GPU, ou falta de memória) e o app não tratar,
    o Android fecha o app inteiro. O app troca a WebView, reabre a página e, depois de uma falha, entra em modo seguro
    (sem TensorFlow.js nem WebGL); se continuar caindo, explica o que fazer."""
    java = (ANDROID / "java" / "org" / "geomaker" / "solo" / "MainActivity.java").read_text(encoding="utf-8")
    queda = _corpo_do_metodo(java, "public boolean onRenderProcessGone")
    assert "recarregarAposQueda(" in queda and "return true" in queda and "return false" not in queda
    rec = _corpo_do_metodo(java, "private void recarregarAposQueda")
    for trecho in (
        "removeView(",
        ".destroy()",
        "criarWeb()",
        "configurarWeb(",
        "MODO_SEGURO, true",
        "avisarSemWebView(",
    ):
        assert trecho in rec, trecho
    assert "seguro=1" in _corpo_do_metodo(java, "private String inicio")
    assert "inicio()" in _corpo_do_metodo(java, "protected void onCreate")
    # a pessoa pode voltar ao modo normal em "Sobre"
    assert "public void modoSeguro(boolean" in java
    app = (WEB / "app.js").read_text(encoding="utf-8")
    assert "seguro" in app and "GeoAndroid.modoSeguro" in app


def test_o_app_conta_a_pagina_se_ha_internet():
    """navigator.onLine e os eventos online/offline da página vêm de WebView.setNetworkAvailable (documentação do
    Android). Sem isso o app não sabe quando usar os mapas salvos nem quando retomar a consulta com a volta do sinal."""
    java = (ANDROID / "java" / "org" / "geomaker" / "solo" / "MainActivity.java").read_text(encoding="utf-8")
    assert "observarRede()" in _corpo_do_metodo(java, "protected void onCreate")
    observar = _corpo_do_metodo(java, "private void observarRede")
    assert "getActiveNetwork()" in observar and "registerDefaultNetworkCallback(" in observar
    assert "catch (RuntimeException" in observar, "sem o aviso do sistema o app continua, como se houvesse rede"
    assert "avisarRede(true)" in _corpo_do_metodo(java, "public void onAvailable")
    assert "avisarRede(false)" in _corpo_do_metodo(java, "public void onLost")
    assert "setNetworkAvailable(" in _corpo_do_metodo(java, "private void avisarRede")
    # página nova (abertura ou WebView trocada depois de uma queda) começa com o estado certo
    assert "setNetworkAvailable(" in _corpo_do_metodo(java, "public void onPageFinished")
    assert "unregisterNetworkCallback(" in _corpo_do_metodo(java, "protected void onDestroy")
    assert "android.permission.ACCESS_NETWORK_STATE" in _permissoes_do_manifesto()


def test_meteorologia_pela_ponte_nativa_so_nos_hosts_permitidos():
    """No APK, web/meteorologia.js baixa pela ponte nativa (GeoAndroid.meteoBaixar): fora da tela, só nos hosts
    públicos de GeoMeteo.HOSTS, sem seguir redirecionamento para outro host e com o nome do app no User-Agent
    (o INMET recusa clientes sem identificação; o app não se passa por navegador)."""
    fontes = ANDROID / "java" / "org" / "geomaker" / "solo"
    meteo, main = (fontes / "Meteo.java").read_text(encoding="utf-8"), (fontes / "MainActivity.java").read_text(
        encoding="utf-8"
    )
    js = (WEB / "meteorologia.js").read_text(encoding="utf-8")
    hosts_js = set(re.findall(r'"([^"]+)"', re.search(r"var HOSTS = \[([^\]]*)\]", js).group(1)))
    bloco = re.search(r"HOSTS = new java\.util\.HashSet<>\(java\.util\.Arrays\.asList\(([^;]*)\)\);", meteo).group(1)
    assert set(re.findall(r'"([^"]+)"', bloco)) == hosts_js
    assert '"GeoMakerSolo/"' in meteo and not re.search(r"Mozilla|Chrome|Safari", meteo), "User-Agent honesto"
    assert "setInstanceFollowRedirects(false)" in meteo and "permitido(destino)" in meteo
    assert "Log." not in meteo, "nada de URL (com o token do INMET) no log"
    corpo = _corpo_do_metodo(main, "public void meteoBaixar")
    assert "Meteo.FILA.execute" in corpo, "fora da linha da tela"
    assert "Meteo.permitido(url)" in corpo and "GeoMeteo.retorno" in corpo
    assert "catch (IOException | RuntimeException" in corpo
    assert "Meteo.inflar" in _corpo_do_metodo(main, "public String inflar")
