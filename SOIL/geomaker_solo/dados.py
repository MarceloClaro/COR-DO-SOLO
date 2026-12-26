"""Carrega os dados compartilhados (pasta SOIL/dados), usados também pelo APK."""
import json
import pathlib

RAIZ = pathlib.Path(__file__).resolve().parents[1]
PASTA_DADOS = RAIZ / "dados"


def _ler(nome):
    return json.loads((PASTA_DADOS / nome).read_text(encoding="utf-8"))


AUTOR = _ler("autor.json")
FICHAS = _ler("munsell_fichas.json")
_SOLOS = _ler("solos_sibcs.json")
CLASSES = _SOLOS["classes"]
PERFIL_TEXTURAL = _SOLOS["perfil_textural"]
PERGUNTAS = _SOLOS["perguntas"]
REFERENCIA = _ler("referencia_solos.json")
MODELO_SOLOS = _ler("modelo_solos.json")
CALIBRACAO = _ler("calibracao.json")
CONFORMAL = _ler("conformal.json")
TERRITORIO = _ler("territorio.json")
AGRO = _ler("agro.json")
BASES_AGRO = _ler("bases_agro.json")
AGUA = _ler("agua.json")
AJUSTE_ET0 = _ler("ajuste_et0.json")
IMOVEL = _ler("imovel.json")
CRUZAMENTOS = _ler("cruzamentos.json")
HORTALICAS = _ler("hortalicas.json")
# A tábua do ZARC fica em web/ porque o app só a lê quando a calculadora precisa (no APK, entre os arquivos do app)
ZARC_CE = json.loads((RAIZ / "web" / "zarc_ce.json").read_text(encoding="utf-8"))
CULTURAS = _ler("culturas.json")["culturas"]
_BIOMAS = _ler("biomas_ibge.json")
BIOMAS = _BIOMAS["biomas"]
FONTE_BIOMAS = _BIOMAS["fonte"]
