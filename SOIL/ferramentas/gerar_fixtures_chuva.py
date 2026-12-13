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
import datetime as dt
import io
import json
import struct
import subprocess
import sys
import zipfile

UA = "GeoMakerSolo/1.5.0 (Android; +https://github.com/MarceloClaro/COR-DO-SOLO)"
URL = "https://portal.inmet.gov.br/uploads/dadoshistoricos/2026.zip"
POWER = (
    "https://power.larc.nasa.gov/api/temporal/hourly/point?parameters=PRECTOTCORR&community=AG"
    "&longitude=-40.6700&latitude=-5.1800&start={ini}&end={fim}&format=JSON&time-standard=UTC"
)
ISO = "%Y-%m-%dT%H:%M:%SZ"


def curl(url, faixa=None):
    """Baixa a URL com o User-Agent do app; com `faixa`, só esses bytes (cabeçalho Range)."""
    a = ["curl", "-sS", "-m", "120", "-A", UA]
    if faixa:
        a += ["-H", "Range: bytes=" + faixa]
    return subprocess.run(a + [url], capture_output=True, check=True).stdout


def nomes_do_zip(url):
    """Nomes das entradas de um ZIP remoto, lendo só o fim do arquivo e o diretório central."""
    fim = curl(url, "-65536")
    i = fim.rfind(b"PK\x05\x06")
    _, tam, ofs = struct.unpack("<HII", fim[i + 10:i + 20])
    cd = curl(url, f"{ofs}-{ofs + tam - 1}")
    p, nomes = 0, []
    while cd[p:p + 4] == b"PK\x01\x02":
        nl, el, cl = struct.unpack("<HHH", cd[p + 28:p + 34])
        nomes.append(cd[p + 46:p + 46 + nl].decode("cp437"))
        p += 46 + nl + el + cl
    return nomes


def recorte_csv(caminho):
    """Cabeçalho (9 linhas) e as linhas de teste do CSV: as 3 primeiras e as de 14 a 18 e de 26 a 30/11/2026."""
    with open(caminho, "rb") as fh:
        linhas = fh.read().split(b"\n")
    cab, dados = linhas[:9], linhas[9:]
    sel = dados[:3] + [
        ln for ln in dados if (b"2026/11/14" <= ln[:10] <= b"2026/11/18") or (b"2026/11/26" <= ln[:10] <= b"2026/11/30")
    ]
    return cab, sel


def zip_de_teste(nomes, alvo, conteudo):
    """ZIP com os nomes reais: entradas vazias (com comentário que avisa) e o recorte do CSV na entrada alvo."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for nome in nomes:
            zi = zipfile.ZipInfo(nome, date_time=(2026, 12, 4, 17, 24, 46))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.comment = b"recorte de teste: conteudo omitido, so o nome real".ljust(60, b".") if nome != alvo else b""
            z.writestr(zi, conteudo if nome == alvo else b"")
    return buf.getvalue()


def serie_inmet(linhas):
    """Chuva horária do CSV do INMET, por hora UTC; a leitura das HH cobre a hora anterior (fim da hora)."""
    s = {}
    for ln in linhas:
        c = ln.decode("latin1").split(";")
        if len(c) < 3:
            continue
        t = dt.datetime.strptime(c[0] + c[1][:4], "%Y/%m/%d%H%M")
        v = c[2].strip()
        s[t] = None if v in ("", "-9999") else float(v.replace(",", "."))
    return s


def janela(serie, fim, horas):
    """Acumulado das `horas` que terminam em `fim`, com quantas leituras chegaram (a falta não vira 0 mm)."""
    hs = [fim - dt.timedelta(hours=k) for k in range(horas - 1, -1, -1)]
    vals = [serie.get(h) for h in hs]
    ok = [v for v in vals if v is not None]
    return {
        "recebidas": len(ok),
        "esperadas": horas,
        "soma_mm": round(sum(ok), 1),
        "inicio": (fim - dt.timedelta(hours=horas)).strftime(ISO),
        "fim": fim.strftime(ISO),
    }


def power(dest, ini, fim, nome):
    """Grava a resposta do NASA POWER em dest/nome; devolve a URL e a série por fim da hora.

    O rótulo HH do POWER é a média de HH:00 a HH+1:00 (início da hora); aqui passa ao fim da hora (+1 h).
    """
    u = POWER.format(ini=ini, fim=fim)
    b = curl(u)
    with open(f"{dest}/{nome}", "wb") as fh:
        fh.write(b)
    ser = {}
    for k, v in json.loads(b)["properties"]["parameter"]["PRECTOTCORR"].items():
        t = dt.datetime.strptime(k, "%Y%m%d%H") + dt.timedelta(hours=1)
        ser[t] = None if v == -999 else float(v)
    return u, ser


def main(dest, caminho_csv):
    """Gera em `dest` o ZIP de teste, as respostas do POWER e os acumulados esperados."""
    nomes = nomes_do_zip(URL)
    alvo = next(x for x in nomes if "_A342_" in x)
    cab, sel = recorte_csv(caminho_csv)
    recorte = zip_de_teste(nomes, alvo, b"\n".join(cab + sel) + b"\n")
    with open(f"{dest}/inmet_historico_2026_recorte.zip", "wb") as fh:
        fh.write(recorte)
    print("zip", len(recorte), "entradas", len(nomes), "alvo", alvo)

    s = serie_inmet(sel)
    v1 = dt.datetime(2026, 11, 30, 15)
    esp = {"visita": "2026-11-30T15:00:00Z", "entrada": alvo, "h24": janela(s, v1, 24), "h72": janela(s, v1, 72)}
    u1, p1 = power(dest, "20261127", "20261130", "power_2026-11-27_30.json")
    esp["power_url"] = u1
    esp["power_h24"] = janela(p1, v1, 24)
    esp["power_h72"] = janela(p1, v1, 72)
    v3 = dt.datetime(2026, 11, 17, 15)
    esp["chuva_visita"] = "2026-11-17T15:00:00Z"
    esp["chuva_h24"] = janela(s, v3, 24)
    esp["chuva_h72"] = janela(s, v3, 72)
    u3, p3 = power(dest, "20261114", "20261117", "power_2026-11-14_17.json")
    esp["power3_url"] = u3
    esp["power3_h24"] = janela(p3, v3, 24)
    esp["power3_h72"] = janela(p3, v3, 72)
    u2, p2 = power(dest, "20261208", "20261211", "power_2026-12-08_11.json")
    v2 = dt.datetime(2026, 12, 11, 17)
    esp["power2_url"] = u2
    esp["power2_h24"] = janela(p2, v2, 24)
    esp["power2_h72"] = janela(p2, v2, 72)
    with open(f"{dest}/chuva_sem_token_esperado.json", "w", encoding="utf-8") as fh:
        json.dump(esp, fh, indent=1, ensure_ascii=False)
    print(json.dumps(esp, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
