"""Testes do site publicado no GitHub Pages (site/ + app offline em /app)."""
import functools
import http.server
import json
import pathlib
import re
import shutil
import subprocess
import threading
from html.parser import HTMLParser
from urllib.parse import urlsplit

import pytest

from geomaker_solo import motor
from geomaker_solo.cor import formatar_munsell
from geomaker_solo.imagem import abrir_imagem, reduzir

import montar_site  # ferramentas/ e ferramentas/video estão no pythonpath do pytest.ini
import roteiro

RAIZ = pathlib.Path(__file__).resolve().parents[1]
REPO = RAIZ.parent


@pytest.fixture(scope="module", name="site")
def fixture_site(tmp_path_factory):
    """Site montado uma vez por módulo em uma pasta temporária."""
    destino = tmp_path_factory.mktemp("pages") / "COR-DO-SOLO"
    montar_site.montar(destino)
    return destino


class _Coletor(HTMLParser):  # pylint: disable=abstract-method  # "error" só existe na base até o Python 3.9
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


@pytest.mark.parametrize("rel", [".", "..", "site", "site/video", "SOIL", "SOIL/web"])
def test_montar_recusa_destino_que_apagaria_o_repositorio(rel, monkeypatch):
    """O destino é apagado e recriado: não pode ser o repositório, uma pasta que o contém, nem site/ ou SOIL/."""
    def proibido(*_args, **_kwargs):
        raise AssertionError("montar não pode apagar nem copiar nada com um destino inseguro")

    monkeypatch.setattr(montar_site.shutil, "rmtree", proibido)
    monkeypatch.setattr(montar_site.shutil, "copytree", proibido)
    with pytest.raises(ValueError):
        montar_site.montar(REPO / rel)


def test_montar_aceita_a_pasta_padrao_dentro_do_repositorio(monkeypatch):
    """_site (o padrão da linha de comando) fica no repositório e é aceito; a cópia é interrompida aqui."""
    class Passou(Exception):
        """A verificação do destino deixou passar."""

    def parar(*_args, **_kwargs):
        raise Passou

    monkeypatch.setattr(montar_site.shutil, "rmtree", parar)
    monkeypatch.setattr(montar_site.shutil, "copytree", parar)
    with pytest.raises(Passou):
        montar_site.montar(REPO / "_site")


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
    c = _analisar(site / "video" / "index.html")
    capitulos = [a for t, a in c.tags if t == "button" and "cap" in a.get("class", "").split()]
    assert len(capitulos) == len(roteiro.CENAS)
    trilhas = [a for t, a in c.tags if t == "track"]
    assert len(trilhas) == 1 and trilhas[0]["srclang"] == "pt-BR" and "default" in trilhas[0]
    assert (site / "video" / trilhas[0]["src"]).is_file()


def test_video_cabe_no_repositorio(site):
    assert (site / "video" / "geomaker-solo-banca.mp4").stat().st_size < 25e6


# -------------------------------------------- coerência com o motor real --
def test_numeros_do_exemplo_batem_com_o_motor():
    """A página inicial mostra a análise de imagens/solo3.jpg com o motor de agora."""
    rgb = reduzir(abrir_imagem(str(REPO / "imagens" / "solo3.jpg")))
    r = motor.analisar_pixels(rgb, -5.18, -40.68, "seco", "media", horizonte="B", profundidade_cm=80)
    est = round(100 * r["incerteza"]["estabilidade"])
    prob = round(100 * r["classes"][0]["prob"])
    acerto = round(100 * r["desempenho"]["top1"])
    conjunto = len(r["conjunto"]["classes"])
    inicio = (REPO / "site" / "index.html").read_text(encoding="utf-8")
    estilo = (REPO / "site" / "assets" / "inicio.css").read_text(encoding="utf-8")
    for modo in ("medida", "umida"):
        cor = r["grupos"][0][modo]
        assert formatar_munsell(cor["notacao"]) in inicio
        hexa = "#" + "".join(f"{round(v):02x}" for v in cor["rgb"])
        assert f".chip-{modo} {{ background: {hexa}; }}" in estilo, (modo, hexa)
    assert f"{r['classes'][0]['nome']} <span class=\"codigo\">{r['classes'][0]['codigo']}</span>" in inicio
    for rotulo, valor in (("Probabilidade estimada", f"{prob}%"), ("Estabilidade da classe", f"{est}%"),
                          ("Classes no conjunto de 90%", str(conjunto)),
                          ("Acerto medido com estes dados", f"{acerto}%")):
        assert f"<dt>{rotulo}</dt><dd>{valor}</dd>" in inicio, (rotulo, valor)
    assert f"deixam {conjunto} classes possíveis" in inicio


def test_pagina_inicial_traz_os_numeros_dos_dados():
    """Perfis, culturas e hortaliças citados na página são os dos arquivos de dados; e a licença dos perfis aparece."""
    def dados(nome):
        return json.loads((RAIZ / "dados" / f"{nome}.json").read_text(encoding="utf-8"))

    inicio = (REPO / "site" / "index.html").read_text(encoding="utf-8")
    perfis = f"{dados('referencia_solos')['perfis']['usados']:,}".replace(",", ".")
    culturas, hortalicas = len(dados("culturas")["culturas"]), len(dados("hortalicas")["hortalicas"])
    assert f"<dt>{perfis} perfis</dt>" in inicio and f"{perfis} perfis descritos" in inicio
    assert f"<dt>{hortalicas} hortaliças</dt><dd>e {culturas} culturas" in inicio
    assert f"{culturas} culturas e {hortalicas} hortaliças" in inicio
    assert "BDSolos" in inicio and "CC BY-NC 4.0" in inicio


def test_pagina_do_video_diz_que_foi_gravado_com_o_motor_antigo():
    """O vídeo traz os números do motor 1.1.0: a página avisa e aponta o exemplo de agora, com o número certo."""
    rgb = reduzir(abrir_imagem(str(REPO / "imagens" / "solo3.jpg")))
    r = motor.analisar_pixels(rgb, -5.18, -40.68, "seco", "media", horizonte="B", profundidade_cm=80)
    prob = round(100 * r["classes"][0]["prob"])
    antes = json.loads((RAIZ / "ferramentas" / "video" / "dados_mc.json").read_text(encoding="utf-8"))
    pagina = (REPO / "site" / "video" / "index.html").read_text(encoding="utf-8")
    assert "motor 1.1.0" in pagina and 'href="../#exemplo"' in pagina
    assert f"é de {prob}%" in pagina and f"(era {round(100 * antes['classes'][0]['prob'])}%)" in pagina
    assert f"estabilidade é de {round(100 * antes['incerteza']['estabilidade'])}%" in pagina


# ------------------------------------------------------------ navegador --
def _playwright_ok():
    if shutil.which("node") is None:
        return False
    return subprocess.run(["node", "-e", "require('playwright')"], capture_output=True, check=False).returncode == 0


@pytest.mark.skipif(not _playwright_ok(), reason="Node.js com Playwright não disponível")
def test_site_no_navegador(site):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(site.parent))
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        base = f"http://127.0.0.1:{srv.server_address[1]}/{site.name}/"
        saida = subprocess.run(["node", str(RAIZ / "tests" / "site_navegador.js"), base],
                               capture_output=True, text=True, timeout=180, check=False)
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
