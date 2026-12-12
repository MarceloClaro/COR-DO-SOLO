"""Gera os arquivos de teste da chuva sem token (versão 1.5.0) a partir das fontes reais, para auditoria.

- INMET, dados históricos: lê só o índice do ZIP anual (por faixas) e monta um ZIP de teste com os 630 nomes reais
  (índice maior que 64 KB, como o original) e, na entrada da A342 – Crateús, o cabeçalho real e um recorte das linhas.
- NASA POWER: grava as respostas horárias de PRECTOTCORR para o ponto de teste (−5,18°; −40,67°).
- Os acumulados esperados (24 h e 72 h) são calculados aqui, em Python, sem usar o código do app (JS): é a conferência
  independente que tests/js/meteorologia.test.js compara com o app.

Uso (na pasta SOIL), com o CSV da A342 extraído do 2026.zip:
    python3 ferramentas/gerar_fixtures_chuva.py tests/meteorologia INMET_NE_CE_A342_CRATEUS_01-01-2026_A_30-11-2026.CSV
Autor: Prof. Marcelo Claro.
"""
import json, struct, subprocess, sys, zipfile, io, datetime as dt
UA = "GeoMakerSolo/1.5.0 (Android; +https://github.com/MarceloClaro/COR-DO-SOLO)"
DEST = sys.argv[1]
URL = "https://portal.inmet.gov.br/uploads/dadoshistoricos/2026.zip"
def curl(url, faixa=None):
    a = ["curl", "-sS", "-m", "120", "-A", UA]
    if faixa: a += ["-H", "Range: bytes=" + faixa]
    return subprocess.run(a + [url], capture_output=True, check=True).stdout
fim = curl(URL, "-65536"); i = fim.rfind(b"PK\x05\x06")
n, tam, ofs = struct.unpack("<HII", fim[i+10:i+20])
cd = curl(URL, "%d-%d" % (ofs, ofs + tam - 1))
p = 0; nomes = []
while cd[p:p+4] == b"PK\x01\x02":
    nl, el, cl = struct.unpack("<HHH", cd[p+28:p+34]); nomes.append(cd[p+46:p+46+nl].decode("cp437")); p += 46+nl+el+cl
alvo = [x for x in nomes if "_A342_" in x][0]
csv = open(sys.argv[2], "rb").read().split(b"\n")
cab, dados = csv[:9], csv[9:]
sel = dados[:3] + [l for l in dados if (b"2026/11/14" <= l[:10] <= b"2026/11/18") or (b"2026/11/26" <= l[:10] <= b"2026/11/30")]
conteudo = b"\n".join(cab + sel) + b"\n"
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
    for nome in nomes:
        zi = zipfile.ZipInfo(nome, date_time=(2026, 12, 4, 17, 24, 46)); zi.compress_type = zipfile.ZIP_DEFLATED
        zi.comment = b"recorte de teste: conteudo omitido, so o nome real".ljust(60, b".") if nome != alvo else b""
        z.writestr(zi, conteudo if nome == alvo else b"")
open(DEST + "/inmet_historico_2026_recorte.zip", "wb").write(buf.getvalue())
zz = zipfile.ZipFile(io.BytesIO(buf.getvalue()))
print("zip", len(buf.getvalue()), "entradas", len(nomes), "alvo", alvo)
# esperado INMET: leitura das HH cobre a hora anterior (fim da hora)
def serie_inmet(linhas):
    s = {}
    for l in linhas:
        c = l.decode("latin1").split(";")
        if len(c) < 3: continue
        t = dt.datetime.strptime(c[0] + c[1][:4], "%Y/%m/%d%H%M")
        v = c[2].strip()
        s[t] = None if v in ("", "-9999") else float(v.replace(",", "."))
    return s
def janela(serie, fim, horas):
    hs = [fim - dt.timedelta(hours=k) for k in range(horas - 1, -1, -1)]
    vals = [serie.get(h) for h in hs]
    ok = [v for v in vals if v is not None]
    return {"recebidas": len(ok), "esperadas": horas, "soma_mm": round(sum(ok), 1), "inicio": (fim - dt.timedelta(hours=horas)).strftime("%Y-%m-%dT%H:%M:%SZ"), "fim": fim.strftime("%Y-%m-%dT%H:%M:%SZ")}
s = serie_inmet(sel)
V = dt.datetime(2026, 11, 30, 15)
esp = {"visita": "2026-11-30T15:00:00Z", "entrada": alvo, "h24": janela(s, V, 24), "h72": janela(s, V, 72)}
# NASA POWER: rótulo HH = média de HH:00 a HH+1:00 (início da hora); passa ao fim da hora (+1 h)
def power(ini, fim, nome):
    u = ("https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=PRECTOTCORR&community=AG&longitude=-40.6700&latitude=-5.1800"
         "&start=%s&end=%s&format=JSON&time-standard=UTC" % (ini, fim))
    b = curl(u); d = json.loads(b); open(DEST + "/" + nome, "wb").write(b)
    ser = {}
    for k, v in d["properties"]["parameter"]["PRECTOTCORR"].items():
        t = dt.datetime.strptime(k, "%Y%m%d%H") + dt.timedelta(hours=1)
        ser[t] = None if v == -999 else float(v)
    return u, ser
u1, p1 = power("20261127", "20261130", "power_2026-11-27_30.json")
esp["power_url"] = u1
esp["power_h24"] = janela(p1, V, 24); esp["power_h72"] = janela(p1, V, 72)
V3 = dt.datetime(2026, 11, 17, 15)
esp["chuva_visita"] = "2026-11-17T15:00:00Z"; esp["chuva_h24"] = janela(s, V3, 24); esp["chuva_h72"] = janela(s, V3, 72)
u3, p3 = power("20261114", "20261117", "power_2026-11-14_17.json")
esp["power3_url"] = u3; esp["power3_h24"] = janela(p3, V3, 24); esp["power3_h72"] = janela(p3, V3, 72)
u2, p2 = power("20261208", "20261211", "power_2026-12-08_11.json")
V2 = dt.datetime(2026, 12, 11, 17)
esp["power2_url"] = u2; esp["power2_h24"] = janela(p2, V2, 24); esp["power2_h72"] = janela(p2, V2, 72)
json.dump(esp, open(DEST + "/chuva_sem_token_esperado.json", "w"), indent=1, ensure_ascii=False)
print(json.dumps(esp, ensure_ascii=False, indent=1))
