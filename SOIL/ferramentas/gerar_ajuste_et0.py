"""Vento, umidade e fator das estações automáticas do INMET que corrigem a ET0 da NASA POWER (dados/ajuste_et0.json).

Grava também tests/agua/estacoes_2026.json: dias de 2026, ano fora da tabela, com que os testes refazem a correção e o
erro com a função do app.

Uso (da pasta SOIL):
  python3 -I ferramentas/baixar_estacoes.py PASTA
  python3 ferramentas/gerar_ajuste_et0.py PASTA municipios.csv estados.csv

O que faz (docs/AGUA_SOLO_FONTES.md, seção 2a):

1. Transforma as horas de cada estação em dias completos, sem preencher lacunas, e descarta os dias fora dos limites
   físicos e os meses em que o sensor de radiação ou o de vento não merece confiança.
2. Calcula a ET0 de cada dia (FAO-56, Eq. 6) com os dados da estação e com os da POWER no mesmo ponto e no mesmo dia.
3. Para cada estação e mês do ano, de 2020 a 2025: vento médio a 2 m, umidade relativa mínima média e fator = ET0 da
   estação / ET0 calculada com a POWER e o vento médio da estação. O vento é o que a POWER mais erra; o fator corrige o
   que sobra das outras entradas.
4. Mede o erro da correção em cada estação sem usar a própria estação, em 2026 (ano que não entra nos fatores) e nas
   normais de 1991 a 2020 das estações convencionais, que são outros aparelhos.

municipios.csv e estados.csv (códigos e nomes do IBGE) servem só para devolver os acentos aos nomes das estações.
"""
import csv
import io
import json
import multiprocessing
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd

SOIL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SOIL))
sys.path.insert(0, str(SOIL / "ferramentas"))
from baixar_estacoes import DIARIOS, cabecalho  # noqa: E402  pylint: disable=wrong-import-position
from geomaker_solo import agro  # noqa: E402  pylint: disable=wrong-import-position

SAIDA = SOIL / "dados" / "ajuste_et0.json"
AMOSTRA = SOIL / "tests" / "agua" / "estacoes_2026.json"
ANOS, ANO_TESTE, DIAS_DA_AMOSTRA = range(2020, 2026), 2026, 400
METODO = {"vizinhas": 8, "d0_km": 50, "expoente": 2, "raio_terra_km": 6371, "distancia_maxima_km": 250}
MIN_ANOS, MIN_DIAS, MIN_DIAS_MES = 2, 40, 15
VENTO_2M = 4.87 / np.log(67.8 * 10 - 5.42)      # FAO-56, Eq. 47: o anemômetro das estações fica a 10 m
REGIOES = {"N": "AC AM AP PA RO RR TO", "NE": "AL BA CE MA PB PE PI RN SE", "CO": "DF GO MS MT", "SE": "ES MG RJ SP",
           "S": "PR RS SC"}
NOMES_REGIOES = {"N": "Norte", "NE": "Nordeste", "CO": "Centro-Oeste", "SE": "Sudeste", "S": "Sul"}
REGIAO = {uf: r for r, ufs in REGIOES.items() for uf in ufs.split()}
MINUSCULAS = {"Da", "Das", "De", "Do", "Dos", "E"}


# ----------------------------------------------------------------- dias das estações --
def _coluna(colunas, *partes):
    """Primeira coluna cujo nome contém todas as partes."""
    return next(c for c in colunas if all(p in c.upper() for p in partes))


def dias_da_estacao(tarefa):
    """(cabeçalho, dias completos) de um arquivo anual. O dia é o do fuso da estação e a leitura das HH UTC é a da hora
    que termina em HH. Dia completo: 24 leituras de temperatura, orvalho e vento e 12 das 13 horas de sol."""
    arquivo, nome = tarefa
    with zipfile.ZipFile(arquivo) as pacote:
        texto = pacote.read(nome).decode("latin-1")
    linhas = texto.split("\n", 8)
    est = cabecalho(linhas[:8])
    df = pd.read_csv(io.StringIO(linhas[8]), sep=";", decimal=",", na_values=["-9999", ""], low_memory=False)
    c = list(df.columns)
    hora = df[_coluna(c, "HORA")].astype(str).str.slice(0, 2).astype(float)
    fuso = -3 if est["lon"] > -52.5 else -4 if est["lon"] > -67.5 else -5
    t = pd.to_datetime(df[c[0]].astype(str).str.replace("-", "/"), format="%Y/%m/%d", errors="coerce")
    t = t + pd.to_timedelta(hora + fuso - 1, unit="h")
    v = pd.DataFrame({
        "chuva": df[_coluna(c, "PRECIPITA")], "ps": df[_coluna(c, "PRESSAO", "NIVEL DA ESTACAO")] / 10,
        "rs": df[_coluna(c, "RADIACAO")], "t": df[_coluna(c, "TEMPERATURA DO AR")],
        "td": df[_coluna(c, "TEMPERATURA DO PONTO")], "tmax": df[_coluna(c, "TEMPERATURA M", "XIMA")],
        "tmin": df[_coluna(c, "TEMPERATURA M", "NIMA")], "urmin": df[_coluna(c, "UMIDADE REL. MIN")],
        "vento": df[_coluna(c, "VENTO, VELOCIDADE")]})
    v = v.apply(pd.to_numeric, errors="coerce")
    v = v.mask(v <= -900)
    v["calma"] = (v.vento < 0.05).astype(float)
    dia = t.dt.floor("D")
    g = v.groupby(dia)
    n = g.count()
    d = pd.DataFrame({"tmax": g.tmax.max(), "tmin": g.tmin.min(), "td": g.td.mean(), "vento": g.vento.mean(),
                      "ps": g.ps.mean(), "urmin": g.urmin.min(), "chuva": g.chuva.sum(min_count=24),
                      "calmas": g.calma.sum()})
    sol = v.rs[t.dt.hour.between(6, 18)].groupby(dia)
    d["rs"] = sol.apply(lambda x: x.clip(lower=0).sum()) / 1000
    completo = (n[["t", "td", "vento", "tmax"]] == 24).all(axis=1) & (sol.count().reindex(d.index) >= 12)
    d = d[completo].astype(float)
    d.index.name = "dia"
    return est, d.reset_index()


def _pressao_vapor(t):
    return 0.6108 * np.exp(17.27 * t / (t + 237.3))


def _radiacao_extraterrestre(lat, dia_ano):
    f, w = np.radians(lat), 2 * np.pi * dia_ano / 365
    d = 0.409 * np.sin(w - 1.39)
    ws = np.arccos(np.clip(-np.tan(f) * np.tan(d), -1, 1))
    return (24 * 60 / np.pi * 0.082 * (1 + 0.033 * np.cos(w)) *
            (ws * np.sin(f) * np.sin(d) + np.cos(f) * np.cos(d) * np.sin(ws)))


def termos(d, ra, alt):
    """Termos da ET0 diária em vetor (FAO-56, Eq. 6, G = 0): ET0(u2) = (a + b u2) / (c + d u2). O d tem tmax, tmin, td,
    rs e ps."""
    es, ea = (_pressao_vapor(d.tmax) + _pressao_vapor(d.tmin)) / 2, _pressao_vapor(d.td)
    tm = (d.tmax + d.tmin) / 2
    delta, gama = 4098 * _pressao_vapor(tm) / (tm + 237.3) ** 2, 0.000665 * d.ps
    rnl = (4.903e-9 * ((d.tmax + 273.16) ** 4 + (d.tmin + 273.16) ** 4) / 2 * (0.34 - 0.14 * np.sqrt(ea)) *
           (1.35 * np.minimum(d.rs / ((0.75 + 2e-5 * alt) * ra), 1) - 0.35))
    return pd.DataFrame({"a": 0.408 * delta * (0.77 * d.rs - rnl), "b": gama * 900 / (tm + 273) * (es - ea),
                         "c": delta + gama, "d": 0.34 * gama})


def et0(t, u2):
    """ET0 (mm/dia) dos termos com o vento a 2 m."""
    return (t.a + t.b * u2) / (t.c + t.d * u2)


def conferir_vetor(d, dia_ano, lat, alt, valores):
    """A conta em vetor tem de dar o mesmo que a do app (geomaker_solo.agro) em dias tirados ao acaso."""
    for i in np.random.default_rng(1).integers(0, len(d), 3):
        x = d.iloc[i]
        certo = agro.et0_fao56({"tmax": x.tmax, "tmin": x.tmin, "tdew": x.td, "u2": x.u2, "rs": x.rs, "lat": lat,
                                "dia_ano": int(dia_ano[i]), "altitude": alt, "pressao_kpa": x.ps, "g": 0})["et0"]
        if abs(certo - valores.iloc[i]) > 1e-9:
            raise AssertionError(f"ET0 em vetor {valores.iloc[i]} e do app {certo}")


def pares_da_estacao(tarefa):
    """Dias bons da estação com a ET0, o vento, a URmín e a chuva das duas fontes e os termos da ET0 da POWER (a, b, c
    e d). None se sobrarem menos de 60."""
    codigo, est, d, npz = tarefa
    z = np.load(npz)
    datas = pd.to_datetime(z["datas"], format="%Y%m%d")
    nasa = pd.DataFrame(z["valores"].T.astype(float), columns=DIARIOS, index=datas)
    x = d.set_index("dia").join(nasa, how="inner")
    alt = est["alt"] if est["alt"] is not None else 300.0
    dia_ano = x.index.dayofyear.to_numpy()
    x["ra"] = _radiacao_extraterrestre(est["lat"], dia_ano)
    x["rso"] = (0.75 + 2e-5 * alt) * x.ra
    bom = (x.tmax.between(0, 46) & x.tmin.between(-12, 32) & (x.tmax > x.tmin) & (x.td <= x.tmax) & (x.vento <= 20) &
           (x.rs >= 0.03 * x.ra) & (x.rs <= 1.12 * x.rso) & (x.calmas < 24) & x[DIARIOS].notna().all(axis=1))
    x = x[bom].copy()
    if len(x) < 60:
        return None
    dia_ano = x.index.dayofyear.to_numpy()
    x["ps"] = x.ps.fillna(101.3 * ((293 - 0.0065 * alt) / 293) ** 5.26)
    x["u2"] = x.vento * VENTO_2M
    p = pd.DataFrame({"tmax": x.T2M_MAX, "tmin": x.T2M_MIN, "td": x.T2MDEW, "rs": x.ALLSKY_SFC_SW_DWN, "ps": x.PS})
    r = termos(p, x.ra, float(z["alt"]))
    r["et_e"], r["et_p"] = et0(termos(x, x.ra, alt), x.u2), et0(r, x.WS2M)
    r["u_e"], r["u_p"], r["h_e"] = x.u2, x.WS2M, x.urmin
    r["h_p"] = np.minimum(100 * _pressao_vapor(p.td) / _pressao_vapor(p.tmax), 100)
    r["ch_e"], r["ch_p"] = x.chuva, x.PRECTOTCORR
    conferir_vetor(x, dia_ano, est["lat"], alt, r.et_e)
    r["ano"], r["mes"] = x.index.year, x.index.month
    # O 95º percentil de Rs/Rso de cada bimestre (os dias limpos) tem de bater com o do satélite, com folga de 10%.
    bimestre = [r.ano, (r.mes - 1) // 2]
    limpo = [(x[k] / x.rso).groupby(bimestre).transform(lambda s: np.percentile(s, 95))
             for k in ("rs", "ALLSKY_SFC_SW_DWN")]
    mes = [r.ano, r.mes]
    parado = (x.calmas >= 20).astype(float).groupby(mes).transform("mean")
    completo = r.et_e.groupby(mes).transform("size") >= MIN_DIAS_MES
    r = r[(limpo[0] / limpo[1]).between(0.9, 1.1) & (parado < 0.3) & completo]
    r.insert(0, "cod", codigo)
    return r.reset_index()


def pares_diarios(pasta):
    """(estações {código: cabeçalho}, dias bons de todas as estações e anos)."""
    tarefas = []
    for arquivo in sorted((pasta / "inmet").glob("*.zip")):
        with zipfile.ZipFile(arquivo) as pacote:
            tarefas += [(arquivo, n) for n in pacote.namelist() if n.upper().endswith(".CSV")]
    with multiprocessing.Pool(4) as fila:
        lidos = fila.map(dias_da_estacao, tarefas, chunksize=8)
        estacoes, partes = {}, {}
        for est, d in lidos:
            if est["codigo"] and est["lat"] is not None and est["lon"] is not None:
                estacoes[est["codigo"]] = est
                partes.setdefault(est["codigo"], []).append(d)
        prontas = [(c, estacoes[c], pd.concat(p, ignore_index=True), pasta / "power" / f"{c}.npz")
                   for c, p in sorted(partes.items()) if (pasta / "power" / f"{c}.npz").exists()]
        dias = pd.concat([x for x in fila.map(pares_da_estacao, prontas, chunksize=8) if x is not None],
                         ignore_index=True)
    return estacoes, dias


# ------------------------------------------------------------------ valores do mês --
def com_vento(dias, mensal, u2):
    """Média da ET0 do mês com os dados da POWER e o vento u2 (um valor por linha de mensal), na ordem de mensal."""
    chave = ["cod", "mes"]
    x = dias.merge(mensal[chave].assign(novo=np.asarray(u2, float)), on=chave)
    m = et0(x, x.novo).groupby([x.cod, x.mes]).mean()
    return pd.Series(m.loc[pd.MultiIndex.from_frame(mensal[chave])].to_numpy(), index=mensal.index)


def tabela_mensal(dias, estacoes, min_anos=MIN_ANOS, min_dias=MIN_DIAS):
    """Uma linha por estação e mês do ano: médias das duas fontes, vento, URmín e fator, já arredondados como no app."""
    g = dias.groupby(["cod", "mes"])
    r = g.agg(et_e=("et_e", "mean"), et_p=("et_p", "mean"), u_e=("u_e", "mean"), u_p=("u_p", "mean"),
              h_e=("h_e", "mean"), h_p=("h_p", "mean"), n=("et_e", "size"), anos=("ano", "nunique")).reset_index()
    r = r[(r.anos >= min_anos) & (r.n >= min_dias) & r.h_e.notna()].reset_index(drop=True)
    r["u2"], r["rhmin"] = r.u_e.round(2), r.h_e.round(1)
    r["fator"] = (r.et_e / com_vento(dias, r, r.u2)).round(3)
    for k in ("lat", "lon", "uf"):
        r[k] = r.cod.map(lambda c, k=k: estacoes[c][k])
    return r


def distancia_km(lat, lon, lats, lons):
    """Distância de grande círculo (haversine)."""
    f, g = np.radians(lat), np.radians(lats)
    h = np.sin((g - f) / 2) ** 2 + np.cos(f) * np.cos(g) * np.sin(np.radians(lons - lon) / 2) ** 2
    return 2 * METODO["raio_terra_km"] * np.arcsin(np.sqrt(h))


def pelas_vizinhas(base, alvo, colunas):
    """Média das estações mais próximas, com peso 1/(d + d0)², sem a própria estação. A última coluna é a distância da
    mais próxima."""
    saida = np.full((len(alvo), len(colunas) + 1), np.nan)
    for mes in range(1, 13):
        b, onde = base[base.mes == mes], np.flatnonzero(alvo.mes.to_numpy() == mes)
        if onde.size == 0 or len(b) < 2:
            continue
        a = alvo.iloc[onde]
        d = distancia_km(a.lat.to_numpy()[:, None], a.lon.to_numpy()[:, None], b.lat.to_numpy()[None],
                         b.lon.to_numpy()[None])
        d[a.cod.astype(str).to_numpy()[:, None] == b.cod.astype(str).to_numpy()[None]] = np.inf
        ordem = np.argsort(d, axis=1, kind="stable")[:, :METODO["vizinhas"]]
        perto = np.take_along_axis(d, ordem, 1)
        peso = 1 / (perto + METODO["d0_km"]) ** METODO["expoente"]
        for j, c in enumerate(colunas):
            saida[onde, j] = (peso * b[c].to_numpy()[ordem]).sum(1) / peso.sum(1)
        saida[onde, -1] = perto[:, 0]
    return pd.DataFrame(saida, columns=list(colunas) + ["perto_km"], index=alvo.index)


# ------------------------------------------------------------------------ validação --
def erro(estimado, medido):
    """Viés (%), RMSE (mm/dia e % da média), erro absoluto mediano e do percentil 90 (%), e número de casos."""
    dif = np.asarray(estimado, float) - np.asarray(medido, float)
    medido = np.asarray(medido, float)
    rel = np.abs(100 * dif / medido)
    rmse = np.sqrt((dif ** 2).mean())
    return {"n": int(len(dif)), "vies_pct": round(100 * dif.sum() / medido.sum(), 1), "rmse": round(rmse, 2),
            "rmse_pct": round(100 * rmse / medido.mean(), 1), "mediano_pct": round(float(np.median(rel)), 1),
            "p90_pct": round(float(np.percentile(rel, 90)), 1)}


def comparar(nasa, corrigida, medido):
    """Erro antes e depois da correção."""
    return {"sem": erro(nasa, medido), "com": erro(corrigida, medido)}


def kc_milho(u2, rhmin):
    """Kc intermediário do milho ajustado ao clima (FAO-56 de 2025, Eq. 6.16; Kc 1,20 e altura de 3 m)."""
    return 1.2 + 0.04 * (np.clip(u2, 1, 6) - 2) - 0.004 * (np.clip(rhmin, 20, 80) - 45)


def validar_dias(dias, mensal, v):
    """Erro de cada dia e da média de sete dias seguidos com dado, com valores que não usam a própria estação."""
    x = dias.merge(mensal[["cod", "mes"]].assign(k=v.fator, novo=v.u2), on=["cod", "mes"]).sort_values(["cod", "dia"])
    x["corrigida"] = et0(x, x.novo) * x.k
    x["semana"] = x.groupby(["cod", "ano", "mes"]).cumcount() // 7
    s = x.groupby(["cod", "ano", "mes", "semana"]).agg(et_e=("et_e", "mean"), et_p=("et_p", "mean"),
                                                       corrigida=("corrigida", "mean"), n=("et_e", "size"))
    s = s[s.n == 7]
    return {"dia": comparar(x.et_p, x.corrigida, x.et_e), "semana": comparar(s.et_p, s.corrigida, s.et_e)}


def validar(dias, estacoes):
    """Estações deixadas de fora: por mês, dia, semana, região, distância, demanda do milho e no ano seguinte."""
    treino = dias[dias.ano.isin(ANOS)]
    m = tabela_mensal(treino, estacoes)
    m = m[pelas_vizinhas(m, m, []).perto_km <= METODO["distancia_maxima_km"]].reset_index(drop=True)
    v = pelas_vizinhas(m, m, ["fator", "u2", "rhmin"])
    corrigida = com_vento(treino, m, v.u2) * v.fator
    so_vento = com_vento(treino, m, v.u2)
    etc, etc_p = kc_milho(m.u_e, m.h_e) * m.et_e, kc_milho(m.u_p, m.h_p) * m.et_p
    etc_c = kc_milho(v.u2, v.rhmin) * corrigida
    saida = {"mes": dict(comparar(m.et_p, corrigida, m.et_e), estacoes=int(m.cod.nunique())),
             "so_vento": erro(so_vento, m.et_e), **validar_dias(treino, m, v), "etc_milho": comparar(etc_p, etc_c, etc)}
    regiao = m.uf.map(REGIAO)
    saida["regioes"] = {}
    for sigla, ufs in REGIOES.items():
        q = regiao == sigla
        saida["regioes"][sigla] = dict(comparar(m.et_p[q], corrigida[q], m.et_e[q]), nome=NOMES_REGIOES[sigla],
                                       ufs=ufs.split(), etc_milho=comparar(etc_p[q], etc_c[q], etc[q]))
    faixas = ((0, 50), (50, 100), (100, 150), (150, 250))
    saida["distancia"] = [dict(comparar(m.et_p[q], corrigida[q], m.et_e[q]), de_km=a, ate_km=b)
                          for a, b in faixas for q in [(v.perto_km >= a) & (v.perto_km < b)]]
    ultimo = dias[dias.ano == ANO_TESTE]
    novo = tabela_mensal(ultimo, estacoes, 1, MIN_DIAS_MES)
    f = pelas_vizinhas(m, novo, ["fator", "u2"])
    perto = f.perto_km <= METODO["distancia_maxima_km"]
    novo, f = novo[perto].reset_index(drop=True), f[perto].reset_index(drop=True)
    saida["ano_seguinte"] = dict(comparar(novo.et_p, com_vento(ultimo, novo, f.u2) * f.fator, novo.et_e), ano=ANO_TESTE,
                                 estacoes=int(novo.cod.nunique()))
    return tabela_mensal(treino, estacoes), saida


def planilha(caminho):
    """{código: 12 valores} de uma planilha das normais do INMET ("-" = sem dado)."""
    livro = openpyxl.load_workbook(caminho, read_only=True, data_only=True)
    return {li[0]: [v if isinstance(v, (int, float)) else None for v in li[3:15]]
            for li in livro[livro.sheetnames[0]].iter_rows(min_row=4, values_only=True) if isinstance(li[0], int)}


def normais_da_estacao(n, est, power, vizinhas):
    """Linhas {mes, et_e, et_p, et_c, ch_e, ch_p} de uma estação convencional nas normais de 1991 a 2020; et_c é a ET0
    da POWER corrigida pelas estações automáticas, e vizinhas traz o vento e o fator de cada mês."""
    par, alt_p = power["properties"]["parameter"], power["geometry"]["coordinates"][2]

    def media(nome, i):
        v = [par[nome].get(f"{ano}{i + 1:02d}", -999) for ano in range(1991, 2021)]
        v = [x for x in v if x > -900]
        return float(np.mean(v)) if len(v) >= 20 else None

    def valor(t, alt):
        if any(t[k] is None for k in ("tmax", "tmin", "tdew", "u2", "rs")) or t["tmin"] > t["tmax"]:
            return None
        return agro.et0_fao56(dict(t, lat=est[0], altitude=alt, g=0))["et0"]
    linhas = []
    for i in range(12):
        dias = agro.DIAS_MES[i]
        rad = agro.radiacao_extraterrestre(est[0], agro.DIAS_15[i])
        e = {k: n[k].get(est[3], [None] * 12)[i] for k in n}
        rs = None if e["INSO"] is None else (0.25 + 0.5 * min(1, e["INSO"] / dias / rad["n_horas"])) * rad["ra"]
        medido = {"tmax": e["TMAX"], "tmin": e["TMIN"], "tdew": e["TORV"], "rs": rs, "dia_ano": agro.DIAS_15[i],
                  "u2": None if e["VENTIN"] is None else e["VENTIN"] * VENTO_2M,
                  "pressao_kpa": None if e["PEST"] is None else e["PEST"] / 10}
        nasa = {"tmax": media("T2M_MAX_AVG", i), "tmin": media("T2M_MIN_AVG", i), "tdew": media("T2MDEW", i),
                "u2": media("WS2M", i), "rs": media("ALLSKY_SFC_SW_DWN", i), "pressao_kpa": media("PS", i),
                "dia_ano": agro.DIAS_15[i]}
        chuva, v = media("PRECTOTCORR", i), vizinhas.iloc[i]
        corrigida = valor(dict(nasa, u2=float(v.u2)), alt_p)
        linhas.append({"mes": i + 1, "et_e": valor(medido, est[2]), "et_p": valor(nasa, alt_p),
                       "et_c": None if corrigida is None else corrigida * v.fator, "ch_e": e["PREC"],
                       "ch_p": None if chuva is None else chuva * dias})
    return linhas


def validar_normais(pasta, mensal):
    """Contraprova com as estações convencionais (outros aparelhos, 1991 a 2020) e erro da chuva mensal da POWER."""
    livro = openpyxl.load_workbook(pasta / "normais" / "ESTAÇÕES.xlsx", read_only=True, data_only=True)
    linhas = livro[livro.sheetnames[0]].iter_rows(min_row=4, values_only=True)
    pontos = {li[1]: (li[4], li[5], li[6], li[1]) for li in linhas if isinstance(li[1], int)}
    n = {v: planilha(pasta / "normais" / f"{v}.xlsx")
         for v in ("TMAX", "TMIN", "TORV", "VENTIN", "INSO", "PEST", "PREC")}
    linhas = []
    for codigo, est in pontos.items():
        arquivo = pasta / "power_normais" / f"{codigo}.json"
        if arquivo.exists():
            power = json.loads(arquivo.read_text(encoding="utf-8"))
            ponto = pd.DataFrame({"cod": codigo, "mes": range(1, 13), "lat": est[0], "lon": est[1]})
            v = pelas_vizinhas(mensal, ponto, ["fator", "u2"])
            linhas += [dict(li, cod=codigo) for li in normais_da_estacao(n, est, power, v)]
    t = pd.DataFrame(linhas)
    q = t.dropna(subset=["et_e", "et_p", "et_c"]).astype({"et_e": float, "et_p": float, "et_c": float})
    c = t.dropna(subset=["ch_e", "ch_p"])
    c = c[c.groupby("cod").mes.transform("size") == 12]
    dif = c.ch_p - c.ch_e
    return (dict(comparar(q.et_p, q.et_c, q.et_e), periodo=[1991, 2020], estacoes=int(q.cod.nunique())),
            {"periodo": [1991, 2020], "estacoes": int(c.cod.nunique()),
             "vies_pct": round(100 * dif.sum() / c.ch_e.sum(), 1),
             "rmse_pct": round(100 * np.sqrt((dif ** 2).mean()) / c.ch_e.mean(), 1)})


def chuva_diaria(dias):
    """Quanto da chuva de cada dia a POWER acerta (sem os meses em que o pluviômetro parece entupido)."""
    x = dias[dias.ano.isin(ANOS)].dropna(subset=["ch_e"])
    s = x.groupby(["cod", "ano", "mes"])[["ch_e", "ch_p"]].transform("sum")
    x = x[~((s.ch_e < 0.05 * s.ch_p) & (s.ch_p > 30))]
    forte, viu, avisou = x.ch_e >= 20, x.ch_p >= 20, x.ch_p >= 1
    return {"dias": int(len(x)), "fortes_vistas_pct": round(100 * float((forte & viu).sum() / forte.sum())),
            "avisos_falsos_pct": round(100 * float((avisou & (x.ch_e < 1)).sum() / avisou.sum()))}


# ----------------------------------------------------------------------------- saída --
def cobertura(mensal, municipios):
    """Em quantos municípios há estação com dado a até 250 km da sede, e a que distância fica a mais próxima."""
    with open(municipios, encoding="utf-8-sig", newline="") as f:
        sedes = [(float(li["latitude"]), float(li["longitude"])) for li in csv.DictReader(f)]
    por_mes = [mensal[mensal.mes == mes] for mes in range(1, 13)]
    perto = np.array([[distancia_km(lat, lon, b.lat.to_numpy(), b.lon.to_numpy()).min() for b in por_mes]
                      for lat, lon in sedes])
    meses = (perto <= METODO["distancia_maxima_km"]).sum(1)
    return {"municipios": len(sedes), "com_12_meses": int((meses == 12).sum()),
            "parcial": int(((meses > 0) & (meses < 12)).sum()), "sem_estacao": int((meses == 0).sum()),
            "mediana_km": round(float(np.median(perto.min(1))))}


def br(x, casas=1):
    """Número com vírgula decimal e, a partir de mil, ponto de milhar."""
    return f"{abs(x):,.{casas}f}".translate(str.maketrans(",.", ".,"))


def textos(v):
    """Frases prontas, para o app em JavaScript e o módulo em Python dizerem o mesmo."""
    mes, chuva, limite = v["mes"], v["chuva"], METODO["distancia_maxima_km"]
    return {
        "corrigida": "Estimativa com a temperatura, o orvalho e a radiação da NASA POWER (células de cerca de 50 km) e "
                     "com o vento e um fator mensal das estações automáticas do INMET mais próximas: não é medição no "
                     f"imóvel. Em {mes['estacoes']} estações, cada uma deixada fora da própria conta, o erro típico "
                     f"da ET0 do mês foi de {br(mes['com']['mediano_pct'])}%, contra "
                     f"{br(mes['sem']['mediano_pct'])}% sem a correção.",
        "parcial": f"Nos meses sem estação com dado a até {limite} km, a ET0 ficou sem correção.",
        "sem_estacao": "Reanálise da NASA POWER, com células de cerca de 50 km: não é medição no imóvel. Não há "
                       f"estação do INMET com dado a até {limite} km, e a ET0 ficou sem correção. Onde há estação, "
                       f"ela sai em média {br(mes['sem']['vies_pct'])}% acima da medida, com erro típico de "
                       f"{br(mes['sem']['mediano_pct'])}% no mês.",
        "chuva": f"A chuva vem da NASA POWER, sem correção. Nas normais de {chuva['normais']['estacoes']} estações do "
                 f"INMET, ela fica {br(chuva['normais']['vies_pct'])}% abaixo da medida. No dia a dia, mostra só "
                 f"{chuva['dia_a_dia']['fortes_vistas_pct']}% das chuvas de 20 mm ou mais, e "
                 f"{chuva['dia_a_dia']['avisos_falsos_pct']}% dos dias em que ela indica 1 mm ou mais são secos. Um "
                 "pluviômetro na área corrige o balanço."}


def sem_acento(texto):
    """Maiúsculas sem acento, para comparar nomes."""
    return "".join(c for c in unicodedata.normalize("NFD", texto.upper()) if unicodedata.category(c) != "Mn")


def nomes_do_ibge(municipios, estados):
    """{(UF, nome sem acento): nome oficial do município}."""
    with open(estados, encoding="utf-8-sig", newline="") as f:
        ufs = {li["codigo_uf"]: li["uf"] for li in csv.DictReader(f)}
    with open(municipios, encoding="utf-8-sig", newline="") as f:
        return {(ufs[li["codigo_uf"]], sem_acento(li["nome"])): li["nome"] for li in csv.DictReader(f)}


def nome_da_estacao(est, oficiais):
    """Nome da estação com os acentos do município, quando ela tem o nome dele; o resto sai com iniciais maiúsculas."""
    bruto = re.sub(r"\s+", " ", est["nome"].strip())
    partes = re.split(r"( - |-)", bruto, maxsplit=1)
    oficial = oficiais.get((est["uf"], sem_acento(bruto))) or oficiais.get((est["uf"], sem_acento(partes[0])))

    def titulo(t):
        palavras = [p[:1].upper() + p[1:].lower() for p in t.split(" ")]
        return " ".join(p.lower() if i and p in MINUSCULAS else p for i, p in enumerate(palavras))
    if oficial and sem_acento(oficial) == sem_acento(bruto):
        return oficial
    if oficial and len(partes) == 3:
        return oficial + " - " + titulo(partes[2])
    return titulo(bruto)


def linhas_das_estacoes(mensal, estacoes, oficiais):
    """Estações da tabela, na ordem dos códigos: [código, nome, UF, lat, lon, altitude, dias, fator, vento e URmín]."""
    saida = []
    for codigo, t in mensal.groupby("cod"):
        est = estacoes[codigo]
        doze = {k: [None] * 12 for k in ("fator", "u2", "rhmin")}
        for li in t.itertuples():
            for k, v in doze.items():
                v[li.mes - 1] = float(getattr(li, k))
        saida.append([codigo, nome_da_estacao(est, oficiais), est["uf"], round(est["lat"], 4), round(est["lon"], 4),
                      None if est["alt"] is None else round(est["alt"]), int(t.n.sum()), doze["fator"], doze["u2"],
                      doze["rhmin"]])
    return saida


def gravar(caminho, saida, lista):
    """JSON compacto, com uma linha por item da lista final."""
    texto = json.dumps(saida, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    texto = texto.replace(f',"{lista}":[[', f',\n"{lista}":[\n[').replace('],["', '],\n["')
    caminho.write_text(texto + "\n", encoding="utf-8")


def amostra(dias, estacoes, linhas, pasta):
    """Dias do ano de teste tirados ao acaso: as entradas da POWER, a ET0 da estação e o erro antes e depois da correção
    com as linhas da tabela do app, sem a própria estação."""
    x = dias[dias.ano == ANO_TESTE].reset_index(drop=True)
    x = x.iloc[np.sort(np.random.default_rng(ANO_TESTE).choice(len(x), DIAS_DA_AMOSTRA, replace=False))]
    x = x.reset_index(drop=True)
    x["et_e"] = x.et_e.round(4)
    for k in ("lat", "lon"):
        x[k] = x.cod.map(lambda c, k=k: round(estacoes[c][k], 4))
    base = pd.DataFrame([{"cod": li[0], "lat": li[3], "lon": li[4], "mes": i + 1, "fator": li[7][i], "u2": li[8][i]}
                         for li in linhas for i in range(12) if li[7][i] is not None])
    v = pelas_vizinhas(base, x, ["fator", "u2"])
    perto = v.perto_km <= METODO["distancia_maxima_km"]
    x, v = x[perto].reset_index(drop=True), v[perto].reset_index(drop=True)
    saida = []
    for li in x.itertuples():
        z = np.load(pasta / "power" / f"{li.cod}.npz")
        i = pd.to_datetime(z["datas"], format="%Y%m%d").get_loc(li.dia)
        nasa = dict(zip(DIARIOS, z["valores"][:, i].astype(float)))
        saida.append([li.cod, li.lat, li.lon, float(z["alt"]), f"{li.dia:%Y-%m-%d}",
                      *(round(nasa[k], 4) for k in ("T2M_MAX", "T2M_MIN", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN", "PS")),
                      li.et_e])
    return {"_sobre": "Gerado por ferramentas/gerar_ajuste_et0.py. Não edite à mão.",
            "fontes": {"et0_estacao": "calculada com as horas das estações automáticas do INMET",
                       "power": "NASA POWER, série diária, comunidade AG"},
            "ano": ANO_TESTE, "erro": comparar(x.et_p, et0(x, v.u2) * v.fator, x.et_e),
            "colunas": ["codigo", "lat", "lon", "altitude_m", "data", "tmax", "tmin", "tdew", "u2", "rs", "ps",
                        "et0_estacao"], "dias": saida}


def main():
    """Lê a pasta, mede os erros e grava dados/ajuste_et0.json e a amostra dos testes."""
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    pasta = Path(sys.argv[1])
    estacoes, dias = pares_diarios(pasta)
    mensal, validacao = validar(dias, estacoes)
    validacao["convencionais"], chuva = validar_normais(pasta, mensal)
    validacao["chuva"] = {"normais": chuva, "dia_a_dia": chuva_diaria(dias)}
    validacao["cobertura"] = cobertura(mensal, sys.argv[2])
    portal = "https://portal.inmet.gov.br/"
    saida = {
        "_sobre": "Gerado por ferramentas/gerar_ajuste_et0.py. Não edite à mão.",
        "versao": "2026-12-25",
        "fontes": {"inmet": f"INMET, dados históricos anuais das estações automáticas, {portal}dadoshistoricos",
                   "nasa": "NASA POWER, série diária, comunidade AG, https://power.larc.nasa.gov",
                   "normais": f"INMET, normais climatológicas do Brasil de 1991 a 2020, {portal}normais"},
        "anos": [ANOS[0], ANOS[-1]], "metodo": METODO,
        "minimos": {"anos": MIN_ANOS, "dias": MIN_DIAS, "dias_no_mes": MIN_DIAS_MES},
        "dias_usados": int(dias.ano.isin(ANOS).sum()), "textos": textos(validacao), "validacao": validacao,
        "colunas": ["codigo", "nome", "uf", "lat", "lon", "altitude_m", "dias", "fator", "u2", "rhmin"],
        "estacoes": linhas_das_estacoes(mensal, estacoes, nomes_do_ibge(sys.argv[2], sys.argv[3]))}
    gravar(SAIDA, saida, "estacoes")
    teste = amostra(dias, estacoes, saida["estacoes"], pasta)
    gravar(AMOSTRA, teste, "dias")
    print(f"{SAIDA.name}: {len(saida['estacoes'])} estações, {len(mensal)} meses, {SAIDA.stat().st_size} bytes")
    print(json.dumps(dict(validacao, textos=saida["textos"], amostra=teste["erro"]), ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
