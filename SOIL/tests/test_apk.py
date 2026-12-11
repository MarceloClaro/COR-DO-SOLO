"""Testes do app offline (APK e /app do site): créditos, estatística, laudo em PDF, lote e validação.

    cd SOIL && python -m pytest -q tests/test_apk.py

Os testes de unidade em JavaScript ficam em tests/js/ (node --test). Aqui eles são
executados, e o resultado do app é conferido contra o motor Python e por leitores de
PDF independentes (pypdf e pdftotext).
"""
import base64
import csv
import functools
import http.server
import io
import json
import pathlib
import re
import shutil
import subprocess
import threading
import zipfile

import numpy as np
import pytest
from PIL import Image

from geomaker_solo import analisar_pixels
from geomaker_solo.cor import rgb_da_notacao
from geomaker_solo.imagem import abrir_imagem, reduzir
from geomaker_solo.pesquisa import CAMPOS, avaliar, registro, sha256

SOIL = pathlib.Path(__file__).resolve().parents[1]
REPO = SOIL.parent
WEB = SOIL / "web"
NODE = shutil.which("node")
precisa_node = pytest.mark.skipif(NODE is None, reason="Node.js não instalado")


def _node(*args, entrada=None, timeout=240):
    r = subprocess.run([NODE, *map(str, args)], capture_output=True, text=True, input=entrada, timeout=timeout, cwd=SOIL)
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


def _texto_pdf(caminho):
    """Texto do PDF por dois leitores independentes; o pypdf em modo estrito falha em PDF malformado."""
    from pypdf import PdfReader
    leitor = PdfReader(str(caminho), strict=True)
    paginas = [p.extract_text() for p in leitor.pages]
    pdftotext = ""
    if shutil.which("pdftotext"):
        pdftotext = subprocess.run(["pdftotext", "-layout", str(caminho), "-"], capture_output=True, text=True, check=True).stdout
    return leitor, "\n".join(paginas), pdftotext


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
        casos.append({"rgb": rgb.reshape(-1).tolist(), "larg": rgb.shape[1], "alt": rgb.shape[0],
                      "opcoes": {"lat": lat, "lon": lon, "umidade": umid, "textura": tex, "horizonte": "B", "profundidade_cm": 70,
                                 **perfil},
                      "amostra": arq[:-4], "arquivo": arq, "sha256": registros[-1]["sha256"], "extra": extra})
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
                  "argila_a", "argila_b", "conjunto_tipo"):
            assert rj[k] == rp[k], k
        for k in ("prob_1", "prob_2", "umida_h", "umida_v", "umida_c", "L", "a", "b", "argila_est", "v_pct_est",
                  "relacao_textural"):
            assert rj[k] == pytest.approx(rp[k], abs=1e-3), k
        assert rj["estabilidade"] == pytest.approx(rp["estabilidade"], abs=0.02)


# ------------------------------------------------------------ relatórios --
def _territorio_de_teste():
    """Levantamento do ponto de teste (respostas gravadas) e mapas sintéticos, como o app monta com internet."""
    import datetime
    import math
    from geomaker_solo import territorio as T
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
        imagens[m["id"]] = {"titulo": m["titulo"], "fonte": m["fonte"], "jpeg_b64": b64(mapa), "largura": 512, "altura": 512}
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
        imagens[modo] = {"titulo": titulo, "fonte": T.MAPAS["terreno"]["fonte"], "jpeg_b64": b64(im), "largura": 300, "altura": 300}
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
        casos.append({"rgb": r.reshape(-1).tolist(), "larg": r.shape[1], "alt": r.shape[0],
                      "opcoes": {"lat": lat, "lon": lon, "umidade": umid, "textura": tex}, "amostra": arq[:-4],
                      "arquivo": arq, "sha256": sha256(_png(r)), "extra": {"classe_ref": ref, "munsell_umida_ref": mref}})
    entrada = tmp_path / "casos.json"
    entrada.write_text(json.dumps({"casos": casos, "saida": str(tmp_path)}), encoding="utf-8")
    resumo = json.loads(_node(SOIL / "tests" / "gerar_relatorios.js", entrada))

    # laudo completo da foto real (a mesma do vídeo)
    assert resumo["laudos"][0]["classe"] == "Neossolo Litólico"
    leitor, txt, txt2 = _texto_pdf(tmp_path / "laudo_0.pdf")
    assert 3 <= len(leitor.pages) <= 8
    info = leitor.metadata
    assert "Laudo" in info.title and info.author == "Prof. Marcelo Claro"
    for trecho in ("Laudo de triagem de solo", "Quixadá P3-Bi", "Barranco de estrada", "SHA-256", "Identificação",
                   "Caatinga", "Mapa", "Cor Munsell", "Neossolo Litólico", "Monte Carlo", "1000 simulações",
                   "IC 95%", "Entropia", "Sensibilidade", "Composição provável", "Argila", "Silte", "Areia",
                   "Matéria orgânica", "pH", "CTC", "Aptidão", "Caju", "Correção do solo", "Calagem", "Gessagem",
                   "PRNT", "Micronutrientes", "N (kg/ha)", "análise de laboratório", "Limites", "Referências",
                   "0000-0001-8996-2887", "Página 1 de", "Conjunto de predição", "Monte Carlo (não calibrado)",
                   "Relação textural", "não atende", "Mapa do Registro de Imóveis", "ONR", "Reserva Legal",
                   "Embargos", "Sítios arqueológicos", "Terras indígenas", "Faixa de fronteira", "-5,18000"):
        assert trecho in txt, trecho
    assert "Neossolo Litólico" in txt2 and "Calagem" in txt2, "pdftotext lê o mesmo PDF"
    assert len(leitor.pages[0].images) == 1, "a foto da amostra vai no laudo"
    assert resumo["laudos"][0]["bytes"] < 1_500_000
    assert "Mineralogia provável" in txt and "difratometria" in txt, "mineralogia sai mesmo sem internet"
    assert "Levantamento automático das camadas e mapas" in txt and "não feito" in txt

    # o mesmo laudo com o levantamento automático do ponto e os mapas do meio físico
    leitor, txt, txt2 = _texto_pdf(tmp_path / "laudo_0_territorio.pdf")
    for trecho in ("Levantamento automático das camadas no ponto", "Crateús – CE (IBGE 2304103)", "QUEIMADAS", "atenção",
                   "MINÉRIO DE COBRE", "cadastro ativo", "Solos: mapa do IBGE e SoilGrids", "Mapa de solos",
                   "Argissolo Vermelho Eutrófico", "inclusões", "SoilGrids", "Geologia do ponto", "gnaisse",
                   "Depressão Sertaneja", "Relevo: mapa topográfico e mapa de declive", "Mapa topográfico", "Mapa de declive",
                   "suave ondulado", "Posição na paisagem", "Vegetação e biomassa", "NDVI médio", "matéria seca",
                   "Mineralogia provável", "feldspatos", "Poggio", "Horn", "IPCC", "só as coordenadas"):
        assert trecho in txt, trecho
    assert "Levantamento automático" in txt2
    assert (tmp_path / "laudo_0_territorio.pdf").read_bytes().count(b"/Subtype /Image") == 1 + 4 + 3 + 2, \
        "foto, 4 mapas WMS, 3 legendas e 2 mapas de relevo"
    assert resumo["laudos"][0]["bytes_territorio"] < 2_500_000
    zap_t = (tmp_path / "laudo_0_territorio.txt").read_text(encoding="utf-8")
    for trecho in ("*Levantamento automático do ponto*", "Atenção: Territórios quilombolas (1); Processos minerários (1).",
                   "Relevo: Altitude", "*Mineralogia provável*", "NDVI médio"):
        assert trecho in zap_t, trecho

    # texto para WhatsApp
    zap = (tmp_path / "laudo_0.txt").read_text(encoding="utf-8")
    for trecho in ("Quixadá P3-Bi", "Neossolo Litólico", "IC 95%", "Calagem", "simulações", "Conjunto",
                   "Relação textural", "mapa.onr.org.br"):
        assert trecho in zap, trecho

    # relatório de validação do lote
    leitor, txt, _ = _texto_pdf(tmp_path / "validacao.pdf")
    for trecho in ("Relatório de validação", "Acurácia top-1", "Acurácia top-3", "IC 95%", "Kappa de Cohen",
                   "Matriz de confusão", "Precisão", "Revocação", "F1", "Cor Munsell", "E2000", "Mapa das amostras",
                   "lv1", "gx1", "Wilson", "1º nível (ordem)", "Acurácia ponderada", "Kappa ponderado", "Rossiter",
                   "Brier", "ECE", "Exatidão do usuário", "Exatidão do produtor", "Calibração", "Brus"):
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
    return subprocess.run([NODE, "-e", "require('playwright')"], capture_output=True, cwd=SOIL).returncode == 0


@pytest.mark.skipif(not _tem_playwright(), reason="Node.js com Playwright não instalado")
def test_app_no_navegador_creditos_laudo_lote_e_validacao(tmp_path):
    pasta = tmp_path / "entrada"
    (pasta / "lote").mkdir(parents=True)
    (pasta / "muitas").mkdir()
    (pasta / "amostra.png").write_bytes(_png(_foto("2.5YR 3/6", semente=9, forma=(240, 320))))
    meta = ["arquivo;amostra;lat;lon;umidade;textura;horizonte;profundidade_cm;classe_ref;munsell_umida_ref"]
    for i, (arq, notacao, umid, tex, lat, lon, ref, mref) in enumerate(LOTE[:3]):
        (pasta / "lote" / arq).write_bytes(_png(_foto(notacao, semente=i)))
        meta.append(f"{arq};{arq[:-4]};{str(lat).replace('.', ',')};{str(lon).replace('.', ',')};{umid};{tex};B;70;{ref};{mref}")
    (pasta / "metadados.csv").write_text("\n".join(meta) + "\n", encoding="utf-8")
    # imagens dos serviços simulados do levantamento: mapa WMS e tile de relevo (plano que sobe 3 m por pixel para leste)
    Image.new("RGB", (512, 512), (240, 128, 128)).save(pasta / "mapa.png")
    alt = np.zeros((256, 256, 3), np.uint8)
    e = 32768 + 300 + 3 * np.arange(256)[None, :].repeat(256, 0)
    alt[..., 0], alt[..., 1] = e // 256, e % 256
    Image.fromarray(alt).save(pasta / "tile.png")
    pequena = _png(_foto("5YR 4/6", forma=(60, 80)))
    for i in range(16):
        (pasta / "muitas" / f"m{i:02d}.png").write_bytes(pequena)

    manipulador = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(WEB))
    manipulador.log_message = lambda *a: None
    servidor = http.server.ThreadingHTTPServer(("127.0.0.1", 0), manipulador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    try:
        base = f"http://127.0.0.1:{servidor.server_address[1]}/"
        out = json.loads(_node(SOIL / "tests" / "apk_navegador.js", base, pasta, timeout=300))
    finally:
        servidor.shutdown()

    assert out["erros"] == [], out["erros"]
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
    for trecho in ("Estabilidade", "IC 95%", "Entropia", "Sensibilidade", "Mapa", "Cerrado", "Conjunto de predição",
                   "Monte Carlo (não calibrado)", "Mapa do Registro de Imóveis (ONR)", "Reserva Legal", "Sítios arqueológicos"):
        assert trecho in out["resultado_texto"], trecho
    assert out["mapa_resultado"] >= 6 and out["ponto_no_mapa"] == 1
    # perfil com dois horizontes digitado no app (vírgula decimal) chega ao laudo e ao registro
    assert "Relação textural B/A = 2,36" in out["resultado_texto"]
    assert out["registro_perfil"]["argila_a"] == 18 and out["registro_perfil"]["argila_b"] == 42.5
    assert out["registro_perfil"]["relacao_textural"] == pytest.approx(42.5 / 18, abs=1e-3)
    assert out["registro_perfil"]["conjunto_tipo"] == "monte_carlo"
    assert out["mudar_cultura_nao_cobra"] == 14
    # levantamento automático: só os serviços públicos listados, e o resultado aparece no cartão do ONR
    from geomaker_solo.dados import TERRITORIO
    assert set(out["hosts_externos"]) <= set(TERRITORIO["hosts"]) and "geo.anm.gov.br" in out["hosts_externos"]
    for trecho in ("Atenção: Territórios quilombolas (1); Processos minerários (1).", "QUEIMADAS", "Crateús", "Relevo:",
                   "Vegetação e biomassa:", "Mapa de declive"):
        assert trecho in out["territorio_texto"], trecho
    assert out["territorio_mapas"] == 6 and out["territorio_alertas"] == 2
    # laudo completo em PDF, com o levantamento e os mapas
    assert out["laudo"]["nome"].endswith(".pdf") and "P01-Bw" in out["laudo"]["nome"]
    _, txt, _ = _texto_pdf(out["laudo"]["arquivo"])
    assert "P01-Bw" in txt and "Correção do solo" in txt and "Mapa" in txt
    for trecho in ("Levantamento automático das camadas no ponto", "Mapa de solos", "Mapa topográfico", "Mapa de declive",
                   "Vegetação e biomassa", "Mineralogia provável"):
        assert trecho in txt, trecho
    assert pathlib.Path(out["laudo"]["arquivo"]).read_bytes().count(b"/Subtype /Image") >= 1 + 6 + 3
    # chave seguinte soma ao saldo (cumulativo)
    assert out["chave_5_depois"]["saldo"] == 29
    # lote com planilha: 3 fotos, 3 créditos, validação, mapa e exportações
    assert "3 fotos" in out["botao_lote"] and "3 créditos" in out["botao_lote"]
    assert out["saldo_apos_lote"] == 26
    for trecho in ("Acurácia top-1", "Kappa", "Matriz de confusão", "lv1", "la1", "Acurácia no 1º nível (ordem)",
                   "kappa ponderado", "Brier", "exatidão do produtor"):
        assert trecho in out["lote_texto"], trecho
    assert out["lote_pontos"] == 3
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
    assert all(b["ordem"] and b["n_carac"] == 23 and b["foto"] and b["prioridade"] in ("alta", "media", "baixa") for b in banco)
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


def test_paginas_do_app_carregam_os_modulos_novos():
    html = (WEB / "index.html").read_text(encoding="utf-8")
    ordem = [m.group(1) for m in re.finditer(r'<script src="([^"]+)"', html)]
    assert ordem == ["vendor/tf.min.js", "dados.js", "modelo.js", "motor.js", "pesquisa.js", "mapa.js",
                     "territorio.js", "pdf.js", "relatorio.js", "creditos.js", "coleta.js", "app.js"]
    for arq in ordem:
        assert (WEB / arq).is_file(), arq
