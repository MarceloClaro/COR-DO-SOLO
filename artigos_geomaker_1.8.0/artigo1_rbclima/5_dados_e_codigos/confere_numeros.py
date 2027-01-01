"""Refaz os principais números do artigo só com as três tabelas da pasta dados/, sem o repositório e sem internet.

Uso: python3 confere_numeros.py        (precisa de numpy e pandas)
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

D = Path(__file__).resolve().parent / 'dados'
est, mes, ari = (pd.read_csv(D / f, keep_default_na=False, na_values=['']) for f in ('S1_erro_por_estacao.csv', 'S2_estacao_mes.csv', 'S3_aridez_por_estacao.csv'))
falhas = 0


def confere(nome, valor, esperado, casas=1):
    global falhas
    ok = abs(round(valor, casas) - esperado) < 1e-9
    falhas += not ok
    print(f"{'confere ' if ok else 'NÃO BATE'}  {nome}: {valor:.{casas}f} (no artigo: {esperado:.{casas}f})")


def erro(d, coluna):
    x = d[coluna] - d.et_e
    return 100 * np.sqrt((x ** 2).mean()) / d.et_e.mean(), 100 * x.mean() / d.et_e.mean()


confere('estações', len(est), 477, 0)
confere('pares estação-mês', len(mes), 4112, 0)
confere('ET0 média das estações (mm por dia)', mes.et_e.mean(), 4.18, 2)
for regiao, antes, depois in ((None, 20.2, 9.3), ('N', 17.5, 8.4), ('NE', 25.9, 9.3), ('CO', 19.9, 9.4), ('SE', 18.2, 10.2), ('S', 13.3, 7.5)):
    d = mes if regiao is None else mes[mes.regiao == regiao]
    confere(f'RMSE mensal da POWER, {regiao or "Brasil"} (%)', erro(d, 'et_p')[0], antes)
    confere(f'RMSE mensal corrigido, {regiao or "Brasil"} (%)', erro(d, 'corrigida')[0], depois)
confere('viés da POWER no Brasil (%)', erro(mes, 'et_p')[1], 9.7)
confere('viés corrigido no Brasil (%)', erro(mes, 'corrigida')[1], 0.4)
confere('estações em que o erro diminui', (est.depois < est.antes).sum(), 381, 0)
confere('parte das estações em que diminui (%)', 100 * (est.depois < est.antes).mean(), 80, 0)
confere('estações com chuva e doze meses', len(ari), 133, 0)
confere('mudam de classe de aridez com a POWER', (ari.cl_E != ari.cl_Ep).sum(), 35, 0)
confere('mudam de classe depois da correção', (ari.cl_E != ari.cl_Ec).sum(), 20, 0)
print('tudo confere' if not falhas else f'{falhas} números não batem')
sys.exit(1 if falhas else 0)
