"""Caminhos usados pelos programas desta pasta (paths used by the programs). Mude aqui ou pelas variáveis de ambiente.

COR_DO_SOLO    clone do repositório do projeto na versão estudada (ver o arquivo LEIA-ME ou README)
DADOS_BRUTOS   pasta com os arquivos baixados das fontes públicas (raw public data)
"""
import os
from pathlib import Path

PROGRAMAS = next(p for p in Path(__file__).resolve().parents if (p / 'analises').is_dir())
RAIZ_ARTIGO = str(PROGRAMAS)
ANALISES = str(PROGRAMAS / 'analises')
FIGURAS = str(PROGRAMAS / 'figuras')
REPOSITORIO = os.environ.get('COR_DO_SOLO', str(PROGRAMAS / 'COR-DO-SOLO'))
DADOS = os.environ.get('DADOS_BRUTOS', str(PROGRAMAS / 'dados_brutos'))
