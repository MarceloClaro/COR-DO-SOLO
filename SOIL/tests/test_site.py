"""Testes do site publicado no GitHub Pages (site/ + app offline em /app)."""
import functools
import html
import http.server
import json
import pathlib
import re
import shutil
import subprocess
import sys
import threading
from html.parser import HTMLParser
from urllib.parse import urlsplit

import pytest

RAIZ = pathlib.Path(__file__).resolve().parents[1]
REPO = RAIZ.parent
sys.path.insert(0, str(RAIZ / "ferramentas"))

import montar_site  # noqa: E402


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    destino = tmp_path_factory.mktemp("pages") / "COR-DO-SOLO"
    montar_site.montar(destino)
    return destino


class _Coletor(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs, self.imgs, self.tags = [], [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags.append((tag, a))
        for chave in ("href", "src", "poster"):
            if a.get(chave):
                self.refs.append(a[chave])
        if tag == "img":
            self.imgs.append(a)


def _analisar(arq):
    c = _Coletor()
    c.feed(arq.read_text(encoding="utf-8"))
    return c


def _paginas(site):
    return sorted(site.rglob("*.html"))


# ------------------------------------------------------------- montagem --
def test_montar_copia_site_e_app(site):
    for rel in ("index.html", ".nojekyll", "app/index.html", "app/motor.js", "app/dados.js", "app/vendor/tf.min.js",
                "video/index.html", "video/geomaker-solo-banca.mp4", "video/legendas_pt-BR.vtt", "video/capa.jpg"):
        assert (site / rel).is_file(), rel


def test_montar_substitui_destino_antigo(tmp_path):
    destino = tmp_path / "s"
    (destino / "lixo").mkdir(parents=True)
    (destino / "lixo" / "velho.txt").write_text("x")
    montar_site.montar(destino)
    assert not (destino / "lixo").exists()
    assert (destino / "app" / "index.html").is_file()


def test_workflow_testa_e_monta_com_o_mesmo_script():
    wf = (REPO / ".github" / "workflows" / "pages.yml").read_text()
    passos = wf[wf.index("\njobs:"):]  # ignora os gatilhos em on.paths
    assert "python SOIL/ferramentas/montar_site.py _site" in passos
    assert (passos.index("pytest") < passos.index("montar_site.py")
            < passos.index("upload-pages-artifact"))
    assert "cp -r" not in passos  # a montagem é só a do script testado


# --------------------------------------------------------------- links --
def test_links_internos_existem(site):
    quebrados = []
    for pag in _paginas(site):
        conteudo = _analisar(pag)
        ids = {a["id"] for _, a in conteudo.tags if "id" in a}
        for ref in conteudo.refs:
            u = urlsplit(ref)
            if pag == site / "index.html" and ref.startswith("#") and u.fragment not in ids:
                quebrados.append(f"{pag.relative_to(site)} -> {ref}")
            if u.scheme or ref.startswith(("#", "//")) or not u.path:
                continue
            alvo = (pag.parent / u.path).resolve()
            if u.path.endswith("/") or alvo.is_dir():
                alvo = alvo / "index.html"
            if not alvo.is_file():
                quebrados.append(f"{pag.relative_to(site)} -> {ref}")
    assert not quebrados, quebrados


# -------------------------------------------------------- acessibilidade --
@pytest.mark.parametrize("rel", ["index.html", "video/index.html", "app/index.html"])
def test_paginas_tem_idioma_titulo_viewport_e_alt(site, rel):
    texto = (site / rel).read_text(encoding="utf-8")
    c = _analisar(site / rel)
    assert re.search(r'<html[^>]*lang="pt-BR"', texto)
    assert re.search(r"<title>[^<]+</title>", texto)
    assert any(t == "meta" and a.get("name") == "viewport" for t, a in c.tags)
    assert all("alt" in img for img in c.imgs), c.imgs


def test_pagina_inicial_nao_promete_gratuidade():
    """O app offline funciona por créditos (chaves pedidas pelo WhatsApp): a página não pode dizer "grátis"."""
    texto = (REPO / "site" / "index.html").read_text(encoding="utf-8").lower()
    assert "gratuit" not in texto and "grátis" not in texto and "gratis" not in texto


def test_pagina_inicial_tem_previa_para_redes_sociais(site):
    """Link compartilhado no WhatsApp, Instagram etc. mostra título, texto e imagem."""
    base = "https://marceloclaro.github.io/COR-DO-SOLO/"
    meta = {(a.get("property") or a.get("name")): a.get("content")
            for t, a in _analisar(site / "index.html").tags if t == "meta"}
    for chave in ("og:title", "og:description", "og:image", "og:url", "og:locale", "twitter:card"):
        assert meta.get(chave), chave
    assert meta["og:url"] == base
    assert meta["og:image"].startswith(base)
    assert (site / meta["og:image"][len(base):]).is_file()


def test_pagina_do_video_tem_capitulos_e_legenda_padrao(site):
    sys.path.insert(0, str(RAIZ / "ferramentas" / "video"))
    import roteiro
    c = _analisar(site / "video" / "index.html")
    capitulos = [a for t, a in c.tags if t == "button" and "cap" in a.get("class", "").split()]
    assert len(capitulos) == len(roteiro.CENAS)
    trilhas = [a for t, a in c.tags if t == "track"]
    assert len(trilhas) == 1 and trilhas[0]["srclang"] == "pt-BR" and "default" in trilhas[0]
    assert (site / "video" / trilhas[0]["src"]).is_file()


def test_video_cabe_no_repositorio(site):
    assert (site / "video" / "geomaker-solo-banca.mp4").stat().st_size < 25e6


GRATUIDADE = re.compile(r"gratuit|gr[áa]tis|de\s+graça", re.IGNORECASE)
DADOS_PUBLICOS = ("SoilGrids", "ONR")  # dados públicos podem ser chamados de gratuitos; o app, não


def test_pagina_do_video_nao_promete_gratuidade():
    """O app offline funciona por créditos (cada chave pedida pelo WhatsApp libera 15 análises): a página do vídeo
    não pode dizer que ele é grátis. Só a linha de um dado público no quadro comparativo pode falar em gratuito."""
    texto = html.unescape((REPO / "site" / "video" / "index.html").read_text(encoding="utf-8"))
    for linha in re.findall(r"<tr\b.*?</tr>", texto, re.S):
        if "GeoMaker" not in linha and any(d in linha for d in DADOS_PUBLICOS):
            texto = texto.replace(linha, "")
    achados = [texto[max(0, m.start() - 60):m.end() + 40] for m in GRATUIDADE.finditer(texto)]
    assert not achados, achados


# -------------------------------------------- coerência com o motor real --
def test_numeros_do_exemplo_batem_com_o_motor():
    """A página inicial e o vídeo mostram a análise de imagens/solo3.jpg."""
    from geomaker_solo import motor
    from geomaker_solo.cor import formatar_munsell
    from geomaker_solo.imagem import abrir_imagem, reduzir
    rgb = reduzir(abrir_imagem(str(REPO / "imagens" / "solo3.jpg")))
    r = motor.analisar_pixels(rgb, -5.18, -40.68, "seco", "media", horizonte="B", profundidade_cm=80)
    est = round(100 * r["incerteza"]["estabilidade"])
    prob = round(100 * r["classes"][0]["prob"])
    pagina = (REPO / "site" / "video" / "index.html").read_text(encoding="utf-8")
    assert r["classes"][0]["nome"] == "Neossolo Litólico"
    assert f"estabilidade é de {est}%" in pagina
    assert f"{prob}% de probabilidade" in pagina
    lo, hi = (round(100 * x) for x in r["incerteza"]["prob_intervalo"])
    assert f"entre {lo}% e {hi}%" in pagina
    inicio = (REPO / "site" / "index.html").read_text(encoding="utf-8")
    for modo in ("medida", "umida"):
        assert formatar_munsell(r["grupos"][0][modo]["notacao"]) in inicio
    assert r["classes"][0]["nome"] in inicio
    assert f"<dd>{prob}%</dd>" in inicio and f"<dd>{est}%</dd>" in inicio


# ------------------------------------------------------------ navegador --
def _playwright_ok():
    if shutil.which("node") is None:
        return False
    return subprocess.run(["node", "-e", "require('playwright')"], capture_output=True).returncode == 0


@pytest.mark.skipif(not _playwright_ok(), reason="Node.js com Playwright não disponível")
def test_site_no_navegador(site):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(site.parent))
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        base = f"http://127.0.0.1:{srv.server_address[1]}/{site.name}/"
        saida = subprocess.run(["node", str(RAIZ / "tests" / "site_navegador.js"), base],
                               capture_output=True, text=True, timeout=180)
        assert saida.returncode == 0, saida.stderr
        resultados = json.loads(saida.stdout)
    finally:
        srv.shutdown()
    assert len(resultados) == 9
    for r in resultados:
        assert not r["erros"], r
        assert not r["falhas"], r
        assert r["larguraDoc"] <= r["larguraJanela"], r
        if r["rota"] == "video/":
            assert r["legendas"] > 50 and r["duracao"] > 300, r
