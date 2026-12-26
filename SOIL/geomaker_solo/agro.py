"""Triagem para crédito rural (docs/AGROTERRITORIAL_ESPEC.md).

Dossiê por requisito, calculadoras (calendário da verificação de supressão, granulometria, tipo de solo e água
disponível do ZARC, demanda de irrigação, viabilidade e amortização), a avaliação do dossiê e a leitura das fontes
online (lista do MMA/INPE, NASA POWER, SoilGrids, IBGE e BCB). As regras são
determinísticas e cada requisito traz a cláusula de origem (dados/agro.json).

Nada aqui aprova crédito. A triagem automática nunca marca um requisito como atendido: dado que falta não é
ausência de impedimento, e o ponto da amostra não é o perímetro do imóvel. O laudo sai como minuta.

Espelho de web/agro.js, com teste de paridade (tests/test_agro.py). Funções puras: o registro de normas entra por
parâmetro. Entradas inválidas levantam ValueError com a mesma mensagem do app.
"""
import datetime
import decimal
import math
import re
import unicodedata
import urllib.parse

from .territorio import fmt

ESTADOS = ["ATENDIDO_DOCUMENTADO", "PENDENTE", "NAO_ATENDIDO", "INDICIO_REVISAR", "NAO_APLICAVEL_JUSTIFICADO",
           "FONTE_INDISPONIVEL", "CONFLITO"]
ACEITOS = ["ATENDIDO_DOCUMENTADO", "NAO_APLICAVEL_JUSTIFICADO"]
SITUACOES = ["DOSSIE_EM_PREPARACAO", "PENDENCIAS_PARA_ANALISE", "APTO_PARA_ENCAMINHAMENTO_A_REVISAO", "ESTUDO_LIVRE"]
ROTULOS = {
    "ATENDIDO_DOCUMENTADO": "atendido (documentado)",
    "PENDENTE": "pendente",
    "NAO_ATENDIDO": "não atendido",
    "INDICIO_REVISAR": "indício: revisar",
    "NAO_APLICAVEL_JUSTIFICADO": "não se aplica (justificado)",
    "FONTE_INDISPONIVEL": "fonte indisponível",
    "CONFLITO": "conflito",
    "DOSSIE_EM_PREPARACAO": "dossiê em preparação",
    "PENDENCIAS_PARA_ANALISE": "pendências para análise",
    "APTO_PARA_ENCAMINHAMENTO_A_REVISAO": "apto para encaminhamento à revisão",
    "ESTUDO_LIVRE": "estudo livre, sem avaliação de crédito",
    "MINUTA": "minuta",
    "REVISAO_REGISTRADA": "revisão registrada",
}
ROTULOS_MOTIVO = {
    "estado_nao_aceito": "estado ainda não aceito para encaminhamento",
    "sem_evidencia": "sem evidência anexada",
    "nao_conferido": "não conferido",
    "sem_clausula": "sem cláusula de base (rascunho)",
    "sem_justificativa": "\"não se aplica\" sem justificativa",
    "fora_de_vigencia": "data da operação fora da vigência do perfil",
    "sem_data_da_operacao": "sem a data da operação",
    "nada_registrado": "nada registrado ainda",
    "perfil_nao_carregado": "requisitos do programa não carregados: registre os do edital ou do banco",
    "perfil_de_estudo": "perfil de estudo: só as calculadoras",
    "sem_requisitos": "perfil sem requisitos",
}
ROTULO_CAR = {"AT": "ativo", "PE": "pendente", "SU": "suspenso", "CA": "cancelado"}
COLETIVOS = ["AST", "PCT"]
FAIXAS_AD = [[0, "AD0"], [0.34, "AD1"], [0.46, "AD2"], [0.61, "AD3"], [0.8, "AD4"], [1.06, "AD5"], [1.4, "AD6"]]
INICIO_SUPRESSAO = {"coletivo": "2028-01-03", "ate_4": "2028-01-03", "4_a_15": "2027-07-01", "acima_15": "2027-01-04"}
ROTULO_FAIXA = {"coletivo": "CAR coletivo", "ate_4": "até 4 módulos fiscais",
                "4_a_15": "mais de 4 até 15 módulos fiscais", "acima_15": "mais de 15 módulos fiscais"}
ESCOPOS = ["controlados", "direcionados", "outros"]
CAMPOS_PERIODO = ["receita", "custo", "investimento", "liberacao", "servico_divida"]
VARIACOES = ["preco", "producao", "custo"]
FOLGA = 1e-9
VALIDADE_PADRAO = 30
MAX_LISTA = 5
BASE_SUPRESSAO = "MCR 2-9-17 e 2-9-17-A (Resolução CMN 5.303/2026)"
BASE_TIPO = "IN SPA/MAPA 2/2021"
BASE_AD = "IN SPA/MAPA 1/2022"
NOTA_SUPRESSAO = "O marco não autoriza supressão, não é anistia e não dispensa os demais controles."
NOTA_IRRIGACAO = ("A demanda calculada não comprova água disponível nem outorga de uso, e o total do ano não garante o "
                  "mês crítico.")
NOTA_AVALIACAO = ("Triagem documental: não constitui aprovação de crédito, parecer jurídico nem garantia de "
                  "enquadramento. A decisão é da instituição financeira.")
_RE_DATA = re.compile(r"\d{4}-\d{2}-\d{2}", re.ASCII)
_RE_DATA_HORA = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})", re.ASCII)
_RE_SHA256 = re.compile(r"[0-9a-f]{64}", re.ASCII)
_LISTA = (list, tuple)
# Os espaços que String.prototype.trim remove (WhiteSpace e LineTerminator do ECMAScript).
_ESPACOS_JS = ("\t\n\v\f\r \u00a0\u1680" + "".join(chr(c) for c in range(0x2000, 0x200B)) +
               "\u2028\u2029\u202f\u205f\u3000\ufeff")


# ------------------------------------------------------------------- utilidades --
def _finito(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _texto(v):
    return v.strip(_ESPACOS_JS) if isinstance(v, str) else ""


def _opcoes(opcoes):
    return opcoes if isinstance(opcoes, dict) else {}


def _js_str(v):
    """String(v) do JavaScript para os valores que entram nos textos (nulos, lógicos, números e textos)."""
    if v is None or isinstance(v, bool):
        return {None: "null", True: "true", False: "false"}[v]
    if isinstance(v, float) and not math.isfinite(v):
        return "NaN" if math.isnan(v) else ("Infinity" if v > 0 else "-Infinity")
    if isinstance(v, float) and v.is_integer() and abs(v) < 1e21:
        return str(int(v))
    return repr(v) if isinstance(v, float) else str(v)


def _juntar(lista, separador):
    """Array.prototype.join: nulos viram texto vazio."""
    return separador.join("" if v is None else _js_str(v) for v in lista)


def _numero(x, nome):
    if not _finito(x):
        raise ValueError(nome + ": informe um número")
    return x


def _positivo(x, nome):
    if not _finito(x) or x <= 0:
        raise ValueError(nome + ": informe um número maior que zero")
    return x


def _nao_negativo(x, nome):
    if not _finito(x) or x < 0:
        raise ValueError(nome + ": informe um número maior ou igual a zero")
    return x


def _percentual(x, nome):
    if not _finito(x) or x < 0 or x > 100:
        raise ValueError(nome + ": informe um valor de 0 a 100%")
    return x


def _inteiro(x, nome, minimo):
    if not _finito(x) or math.floor(x) != x or x < minimo:
        raise ValueError(f"{nome}: informe um número inteiro a partir de {minimo}")
    return int(x)


def _potencia(base, expoente):
    """Math.pow com base positiva: o estouro vira infinito, como no JavaScript."""
    try:
        return math.pow(base, expoente)
    except OverflowError:
        return math.inf


def _dividir(x, y):
    """Divisão do JavaScript: por zero dá infinito com sinal, ou NaN, em vez de exceção."""
    if y != 0:
        return x / y
    if x == 0 or math.isnan(x):
        return math.nan
    return math.copysign(math.inf, x) * math.copysign(1.0, y)


def data_valida(s):
    """Data real no formato AAAA-MM-DD, do ano 1900 ao 2999."""
    if not isinstance(s, str) or not _RE_DATA.fullmatch(s):
        return False
    ano, mes, dia = (int(p) for p in s.split("-"))
    if ano < 1900 or ano > 2999:
        return False
    try:
        datetime.date(ano, mes, dia)
    except ValueError:
        return False
    return True


def _data_iso(s, nome):
    if not data_valida(s):
        raise ValueError(nome + ": use uma data válida no formato AAAA-MM-DD")
    return s


def _dia(s):
    return datetime.date(*(int(p) for p in s.split("-")))


def data_br(iso):
    """AAAA-MM-DD (ou data e hora ISO) em DD/MM/AAAA."""
    p = str(iso or "")[:10].split("-")
    return f"{p[2]}/{p[1]}/{p[0]}" if len(p) == 3 else str(iso or "")


# ------------------------------------------- 4.2 calendário da verificação de supressão --
def supressao(data_operacao, modulos_fiscais, opcoes=None):
    """Marco do MCR 2-9-17 para a faixa do imóvel (opções: coletivo, escopo dos recursos)."""
    opcoes = _opcoes(opcoes)
    _data_iso(data_operacao, "data da operação")
    _positivo(modulos_fiscais, "módulos fiscais")
    coletivo = False if opcoes.get("coletivo") is None else opcoes["coletivo"]
    if not isinstance(coletivo, bool):
        raise ValueError("CAR coletivo: use verdadeiro ou falso")
    escopo = opcoes.get("escopo")
    if escopo is not None and escopo not in ESCOPOS:
        raise ValueError("escopo dos recursos: controlados, direcionados ou outros")
    if coletivo:
        faixa = "coletivo"
    else:
        faixa = "ate_4" if modulos_fiscais <= 4 else "4_a_15" if modulos_fiscais <= 15 else "acima_15"
    inicio = INICIO_SUPRESSAO[faixa]
    if escopo not in ("controlados", "direcionados"):
        situacao = "ESCOPO_REVISAR"
    else:
        situacao = "MARCO_ATINGIDO_REVISAR" if data_operacao >= inicio else "MARCO_FUTURO_REVISAR"
    return {"data_operacao": data_operacao, "modulos_fiscais": modulos_fiscais, "coletivo": coletivo, "escopo": escopo,
            "faixa": faixa, "inicio": inicio, "situacao": situacao, "base": BASE_SUPRESSAO, "nota": NOTA_SUPRESSAO}


# ------------------------------------------------------------------ 4.3 granulometria --
def granulometria(areia, silte, argila, opcoes=None):
    """Fechamento de areia + silte + argila em 100% (com tolerância) e o método informado."""
    opcoes = _opcoes(opcoes)
    _percentual(areia, "areia")
    _percentual(silte, "silte")
    _percentual(argila, "argila")
    tolerancia = 1 if opcoes.get("tolerancia") is None else opcoes["tolerancia"]
    if not _finito(tolerancia) or tolerancia < 0 or tolerancia > 100:
        raise ValueError("tolerância: de 0 a 100 pontos percentuais")
    soma = areia + silte + argila
    fechamento = "FECHAMENTO_OK" if abs(soma - 100) <= tolerancia + FOLGA else "REVISAR_FECHAMENTO"
    metodo = "INFORMADO" if _texto(opcoes.get("metodo")) else "PENDENTE"
    if fechamento == "REVISAR_FECHAMENTO":
        situacao = "REVISAR_FECHAMENTO"
    else:
        situacao = "PENDENTE_METODO" if metodo == "PENDENTE" else "OK"
    return {"areia": areia, "silte": silte, "argila": argila, "soma": soma, "tolerancia": tolerancia,
            "fechamento": fechamento, "metodo": metodo, "situacao": situacao}


# ------------------------------------------------- 4.4 tipo de solo do ZARC (IN 2/2021) --
def zarc_tipo_solo(areia, argila):
    """Tipo 1, 2 ou 3 do ZARC pela argila e pela diferença areia − argila."""
    _percentual(areia, "areia")
    _percentual(argila, "argila")
    if areia + argila > 100 + FOLGA:
        raise ValueError("areia mais argila acima de 100%")
    delta = areia - argila
    tipo = motivo = None
    if argila < 10:
        motivo = "A IN 2/2021 não classifica solo com argila abaixo de 10%."
    elif argila < 15:
        tipo = 1
    elif argila < 35:
        tipo = 1 if delta >= 50 else 2
    else:
        tipo = 3
    return {"tipo": tipo, "delta": delta, "base": BASE_TIPO, "motivo": motivo}


# ---------------------------------------------- 4.5 água disponível do ZARC (IN 1/2022) --
def classe_ad(ad):
    """Classe AD0 a AD6 da água disponível (mm/cm)."""
    _numero(ad, "água disponível")
    classe = None
    for limite, nome in FAIXAS_AD:
        if ad >= limite:
            classe = nome
    return classe


def zarc_ad(areia, silte, argila):
    """Água disponível da IN 1/2022 (mm/cm), só com areia + silte + argila = 100%."""
    _percentual(areia, "areia")
    _percentual(silte, "silte")
    _percentual(argila, "argila")
    soma = areia + silte + argila
    if abs(soma - 100) > FOLGA:
        return {"ad": None, "classe": None, "base": BASE_AD,
                "motivo": "A soma de areia, silte e argila precisa ser 100%, como na calculadora oficial do MAPA "
                          f"(está em {fmt(soma, 2)}%). O app não renormaliza."}
    at, si, ar = areia, silte, argila
    # A ordem dos termos e o arredondamento reproduzem as 5.151 linhas calculadas pela planilha oficial.
    b = 1 + 0.3591 * ((-0.02128887 * at) + (-0.01005814 * si) + (-0.01901894 * ar) + (0.0001171219 * at * si) +
                      (0.0002073924 * at * ar) + (0.00006118707 * si * ar) + (-0.000006373789 * at * si * ar))
    if not b > 0:
        return {"ad": None, "classe": None, "base": BASE_AD, "motivo": "Fora do domínio da equação da IN 1/2022."}
    ad = math.floor(math.pow(b, 2.78474) * 10 * 100 + 0.5) / 100
    return {"ad": ad, "classe": classe_ad(ad), "base": BASE_AD, "motivo": None}


def _profundidade(p):
    erro = "profundidade: informe [topo, base] em cm, com o topo menor que a base"
    if not isinstance(p, _LISTA) or len(p) != 2:
        raise ValueError(erro)
    topo, base = p
    if not (_finito(topo) and _finito(base)) or topo < 0 or base <= topo:
        raise ValueError(erro)
    return p


def zarc_solo(areia, silte, argila, opcoes=None):
    """Granulometria, tipo de solo e água disponível juntos, com os alertas de método e profundidade."""
    opcoes = _opcoes(opcoes)
    g = granulometria(areia, silte, argila, {"tolerancia": opcoes.get("tolerancia"), "metodo": opcoes.get("metodo")})
    alertas = []
    if g["metodo"] == "PENDENTE":
        alertas.append("Sem o método da análise granulométrica: informe-o para a revisão.")
    p = None if opcoes.get("profundidade_cm") is None else _profundidade(opcoes["profundidade_cm"])
    if not p:
        alertas.append("Sem a profundidade da amostra: o tipo de solo do ZARC usa a camada de 0 a 50 cm, e a água "
                       "disponível, a de 0 a 40 cm.")
    else:
        faixa = f"A amostra é de {fmt(p[0], 1)} a {fmt(p[1], 1)} cm; "
        if p[0] != 0 or p[1] != 50:
            alertas.append(faixa + "o tipo de solo do ZARC (IN 2/2021) usa a camada de 0 a 50 cm.")
        if p[0] != 0 or p[1] != 40:
            alertas.append(faixa + "a água disponível da IN 1/2022 usa a camada de 0 a 40 cm.")
    tipo = ad = None
    if g["fechamento"] == "FECHAMENTO_OK":
        if areia + argila > 100 + FOLGA:
            tipo = {"tipo": None, "delta": areia - argila, "base": BASE_TIPO,
                    "motivo": "Areia mais argila acima de 100%: revise a análise."}
        else:
            tipo = zarc_tipo_solo(areia, argila)
        ad = zarc_ad(areia, silte, argila)
    return {"granulometria": g, "tipo": tipo, "ad": ad, "alertas": alertas, "situacao": g["situacao"]}


# ------------------------------------------------------------- 4.6 demanda de irrigação --
def irrigacao(p):
    """Lâmina líquida e bruta e o volume (m³) de um período: ETc = Kc × ET0, menos chuva efetiva e solo."""
    if not isinstance(p, dict):
        raise ValueError("irrigação: informe os dados")
    area = _positivo(p.get("area_ha"), "área (ha)")
    et0 = _nao_negativo(p.get("et0_mm"), "ET0 (mm)")
    kc = _nao_negativo(p.get("kc"), "Kc")
    chuva = _nao_negativo(p.get("chuva_efetiva_mm"), "chuva efetiva (mm)")
    eficiencia = p.get("eficiencia")
    if not _finito(eficiencia) or eficiencia <= 0 or eficiencia > 1:
        raise ValueError("eficiência: maior que 0 e até 1")
    solo = 0 if p.get("contribuicao_solo_mm") is None else _nao_negativo(p["contribuicao_solo_mm"],
                                                                          "contribuição do solo (mm)")
    etc = kc * et0
    liquida = max(0, etc - chuva - solo)
    bruta = liquida / eficiencia
    return {"etc_mm": etc, "liquida_mm": liquida, "bruta_mm": bruta, "volume_m3": bruta * area * 10}


def irrigacao_mensal(area_ha, eficiencia, meses):
    """Demanda mês a mês, o total do ano e o mês de pico."""
    if not isinstance(meses, _LISTA) or not meses:
        raise ValueError("irrigação mensal: informe ao menos um mês")
    vistos, linhas = set(), []
    for m in meses:
        if not isinstance(m, dict):
            raise ValueError("irrigação mensal: mês inválido")
        mes = _inteiro(m.get("mes"), "mês", 1)
        if mes > 12:
            raise ValueError("mês: de 1 a 12")
        if mes in vistos:
            raise ValueError(f"mês repetido: {mes}")
        vistos.add(mes)
        r = irrigacao({"area_ha": area_ha, "et0_mm": m.get("et0_mm"), "kc": m.get("kc"),
                       "chuva_efetiva_mm": m.get("chuva_efetiva_mm"), "eficiencia": eficiencia,
                       "contribuicao_solo_mm": m.get("contribuicao_solo_mm")})
        linhas.append({"mes": mes, "etc_mm": r["etc_mm"], "liquida_mm": r["liquida_mm"], "bruta_mm": r["bruta_mm"],
                       "volume_m3": r["volume_m3"]})
    total, pico_mes, pico_volume = 0, None, 0
    for l in linhas:
        total += l["volume_m3"]
        if l["volume_m3"] > pico_volume:      # o primeiro mês com o maior volume positivo
            pico_mes, pico_volume = l["mes"], l["volume_m3"]
    pico = None if pico_mes is None else {"mes": pico_mes, "volume_m3": pico_volume}
    return {"meses": linhas, "total_m3": total, "pico": pico, "nota": NOTA_IRRIGACAO}


# ------------------------------------------------------------------- 4.7 viabilidade --
def _fluxos_validos(fluxos):
    if not isinstance(fluxos, _LISTA) or not fluxos:
        raise ValueError("fluxos: informe ao menos um período")
    for t, x in enumerate(fluxos):
        _numero(x, f"fluxo do período {t}")
    return fluxos


def _taxa_valida(taxa):
    if not _finito(taxa) or taxa <= -1:
        raise ValueError("taxa: informe um número maior que −1")
    return taxa


def _descontado(x, taxa, t):
    """Fluxo zero não pesa no valor presente (e não vira 0/0 quando o fator de desconto se anula)."""
    return 0 if x == 0 else _dividir(x, _potencia(1 + taxa, t))


def _soma_descontada(fluxos, taxa):
    v = 0
    for t, x in enumerate(fluxos):
        v += _descontado(x, taxa, t)
    return v


def vpl(fluxos, taxa):
    """Valor presente líquido, com o fluxo do período 0 sem desconto."""
    _fluxos_validos(fluxos)
    _taxa_valida(taxa)
    return _soma_descontada(fluxos, taxa)


def _sinal(x):
    return 1 if x > 0 else -1 if x < 0 else 0


def _trocas_de_sinal(fluxos):
    trocas = anterior = 0
    for x in fluxos:
        s = _sinal(x)
        if not s:
            continue
        if anterior and s != anterior:
            trocas += 1
        anterior = s
    return trocas


def _bissecao(fluxos):
    """Raiz do VPL por bisseção, ou None se não houver intervalo com troca de sinal (caso numérico extremo)."""
    lo, hi = -0.99, 1
    flo, fhi = _soma_descontada(fluxos, lo), _soma_descontada(fluxos, hi)
    k = 0
    while k < 200 and _sinal(flo) * _sinal(fhi) > 0:
        hi = hi * 2 + 1
        fhi = _soma_descontada(fluxos, hi)
        lo = -1 + (lo + 1) / 2
        flo = _soma_descontada(fluxos, lo)
        k += 1
    if flo == 0:
        return lo
    if fhi == 0:
        return hi
    if not _sinal(flo) * _sinal(fhi) < 0:
        return None
    for _ in range(400):
        meio = (lo + hi) / 2
        if meio <= lo or meio >= hi:
            break
        fm = _soma_descontada(fluxos, meio)
        if fm == 0:
            return meio
        if _sinal(fm) == _sinal(flo):
            lo, flo = meio, fm
        else:
            hi = meio
    return (lo + hi) / 2


def tir(fluxos):
    """TIR só com exatamente uma troca de sinal: aí há uma única raiz acima de −100% (regra de Descartes)."""
    _fluxos_validos(fluxos)
    trocas = _trocas_de_sinal(fluxos)
    if trocas != 1:
        return {"tir": None, "motivo": "sem_troca_de_sinal" if trocas == 0 else "fluxo_nao_convencional"}
    raiz = _bissecao(fluxos)
    return {"tir": raiz, "motivo": "sem_convergencia" if raiz is None else None}


def _payback_de(fluxos):
    """O período a partir do qual o acumulado deixa de ser negativo e não volta a ser, com interpolação linear."""
    acumulado, foi_negativo, recuperado = 0, False, None
    for t, x in enumerate(fluxos):
        antes = acumulado
        acumulado += x
        if acumulado < 0:
            foi_negativo, recuperado = True, None
        elif foi_negativo and recuperado is None:
            recuperado = t - 1 + (-antes) / x
    return recuperado if foi_negativo else 0


def payback(fluxos):
    """Payback simples (em períodos), ou None se o acumulado termina negativo."""
    return _payback_de(_fluxos_validos(fluxos))


def payback_descontado(fluxos, taxa):
    """Payback dos fluxos descontados pela taxa."""
    _fluxos_validos(fluxos)
    _taxa_valida(taxa)
    return _payback_de([_descontado(x, taxa, t) for t, x in enumerate(fluxos)])


def dscr(caixa, servico):
    """Cobertura do serviço da dívida (caixa ÷ serviço), ou None sem serviço no período."""
    _numero(caixa, "caixa disponível")
    _numero(servico, "serviço da dívida")
    if servico < 0:
        raise ValueError("serviço da dívida: não pode ser negativo")
    return None if servico == 0 else caixa / servico


def _registrar(periodos, saldo, juros, amort, parcela, capitaliza):
    saldo_final = saldo + (juros if capitaliza else 0) - amort
    periodos.append({"t": len(periodos) + 1, "saldo_inicial": saldo, "juros": juros, "amortizacao": amort,
                     "parcela": parcela, "saldo_final": saldo_final})
    return saldo_final


def amortizacao(principal, taxa, n, opcoes=None):
    """Tabela SAC ou Price, com carência de juros pagos ou capitalizados; a última parcela zera o saldo."""
    opcoes = _opcoes(opcoes)
    _positivo(principal, "principal")
    _nao_negativo(taxa, "taxa")
    n = _inteiro(n, "número de parcelas", 1)
    sistema = opcoes.get("sistema")
    if sistema not in ("SAC", "PRICE"):
        raise ValueError("sistema: SAC ou PRICE")
    carencia = 0 if opcoes.get("carencia") is None else _inteiro(opcoes["carencia"], "carência (períodos)", 0)
    juros_carencia = "pagos" if opcoes.get("juros_carencia") is None else opcoes["juros_carencia"]
    if juros_carencia not in ("pagos", "capitalizados"):
        raise ValueError("juros na carência: pagos ou capitalizados")
    periodos, saldo, pagos = [], principal, juros_carencia == "pagos"
    for _ in range(carencia):
        j = saldo * taxa
        saldo = _registrar(periodos, saldo, j, 0, j if pagos else 0, not pagos)
    cota = saldo / n
    prestacao = saldo / n if taxa == 0 else _dividir(saldo * taxa, 1 - _potencia(1 + taxa, -n))
    for i in range(1, n + 1):
        juros = saldo * taxa
        # A última parcela amortiza o saldo que restar, para a tabela fechar em zero.
        amort = saldo if i == n else cota if sistema == "SAC" else prestacao - juros
        saldo = _registrar(periodos, saldo, juros, amort, amort + juros, False)
    total_juros = total_pago = 0
    for p in periodos:
        total_juros += p["juros"]
        total_pago += p["parcela"]
    return {"sistema": sistema, "carencia": carencia, "juros_carencia": juros_carencia, "periodos": periodos,
            "total_juros": total_juros, "total_pago": total_pago}


def _periodo(p, t):
    if not isinstance(p, dict):
        raise ValueError(f"período {t}: dados ausentes")
    for k in CAMPOS_PERIODO:
        _nao_negativo(p.get(k), f"período {t}, {k}")
    fluxo = p["receita"] - p["custo"] - p["investimento"]
    caixa = p["receita"] - p["custo"]
    return {"t": t, "receita": p["receita"], "custo": p["custo"], "investimento": p["investimento"],
            "liberacao": p["liberacao"], "servico_divida": p["servico_divida"], "fluxo_projeto": fluxo,
            "caixa_disponivel": caixa, "fluxo_mutuario": fluxo + p["liberacao"] - p["servico_divida"],
            "dscr": dscr(caixa, p["servico_divida"])}


def viabilidade(projeto):
    """Fluxo do projeto (VPL, TIR, paybacks) e do mutuário (DSCR). O empréstimo não é receita do projeto."""
    if not isinstance(projeto, dict):
        raise ValueError("projeto: informe a taxa e os períodos")
    taxa = _taxa_valida(projeto.get("taxa"))
    brutos = projeto.get("periodos")
    if not isinstance(brutos, _LISTA) or not brutos:
        raise ValueError("projeto: informe ao menos um período")
    periodos = [_periodo(p, t) for t, p in enumerate(brutos)]
    fluxos = [p["fluxo_projeto"] for p in periodos]
    r = tir(fluxos)
    com_servico = [p for p in periodos if p["dscr"] is not None]
    minimo = None
    for p in com_servico:
        if minimo is None or p["dscr"] < minimo:
            minimo = p["dscr"]
    return {"taxa": taxa, "periodos": periodos, "vpl": _soma_descontada(fluxos, taxa), "tir": r["tir"],
            "tir_motivo": r["motivo"], "payback": _payback_de(fluxos),
            "payback_descontado": payback_descontado(fluxos, taxa), "dscr_min": minimo,
            "dscr_abaixo_de_1": [p["t"] for p in com_servico if p["dscr"] < 1]}


def _cenario(projeto, c, vistos):
    if not isinstance(c, dict):
        raise ValueError("cenário inválido")
    ident = _texto(c.get("id"))
    if not ident:
        raise ValueError("cenário sem identificador")
    if ident in vistos:
        raise ValueError("cenário repetido: " + ident)
    vistos.add(ident)
    for k in VARIACOES:
        if not _finito(c.get(k)) or c[k] <= -1:
            raise ValueError(f"cenário {ident}, {k}: variação maior que −100%")
    atraso = _inteiro(c.get("atraso"), f"cenário {ident}, atraso (períodos)", 0)
    base, periodos = projeto["periodos"], []
    for t, p in enumerate(base):
        origem = base[t - atraso] if t - atraso >= 0 else None
        receita = origem["receita"] * (1 + c["preco"]) * (1 + c["producao"]) if origem is not None else 0
        periodos.append({"receita": receita,
                         "custo": p["custo"] * (1 + c["custo"]), "investimento": p["investimento"],
                         "liberacao": p["liberacao"], "servico_divida": p["servico_divida"]})
    v = viabilidade({"taxa": projeto["taxa"], "periodos": periodos})
    return {"id": ident, "nome": _texto(c.get("nome")) or ident, "preco": c["preco"], "producao": c["producao"],
            "custo": c["custo"], "atraso": atraso, "vpl": v["vpl"], "tir": v["tir"], "tir_motivo": v["tir_motivo"],
            "payback": v["payback"], "payback_descontado": v["payback_descontado"], "dscr_min": v["dscr_min"],
            "dscr_abaixo_de_1": v["dscr_abaixo_de_1"], "periodos": v["periodos"]}


def cenarios(projeto, lista):
    """O projeto com variações de preço, produção e custo e atraso da receita, cenário a cenário."""
    viabilidade(projeto)
    if not isinstance(lista, _LISTA) or not lista:
        raise ValueError("cenários: informe ao menos um")
    vistos = set()
    return [_cenario(projeto, c, vistos) for c in lista]


# ------------------------------------------------------- 4.8 avaliação dos requisitos --
def _motivos_linha(l):
    m = []
    if l.get("estado") not in ACEITOS:
        m.append("estado_nao_aceito")
    if not isinstance(l.get("evidencias"), _LISTA) or not l["evidencias"]:
        m.append("sem_evidencia")
    if l.get("conferido") is not True:
        m.append("nao_conferido")
    if not _texto(l.get("base")):
        m.append("sem_clausula")
    if l.get("estado") == "NAO_APLICAVEL_JUSTIFICADO" and not _texto(l.get("justificativa")):
        m.append("sem_justificativa")
    return m


def _resumo(itens, opcoes):
    """Itens já validados: {id, estado, motivos, bloqueio}."""
    contagem = {e: 0 for e in ESTADOS}
    pendentes, motivos, bloqueios = [], {}, []
    for it in itens:
        contagem[it["estado"]] += 1
        if it["motivos"]:
            pendentes.append(it["id"])
            motivos[it["id"]] = list(it["motivos"])
        if it["bloqueio"]:
            bloqueios.append(it["id"])
    if not itens:
        situacao = "DOSSIE_EM_PREPARACAO"
    elif pendentes or opcoes.get("perfil_revisado") is not True:
        situacao = "PENDENCIAS_PARA_ANALISE"
    else:
        situacao = "APTO_PARA_ENCAMINHAMENTO_A_REVISAO"
    apto = situacao == "APTO_PARA_ENCAMINHAMENTO_A_REVISAO"
    relatorio = "REVISAO_REGISTRADA" if apto and opcoes.get("parecer_assinado") is True else "MINUTA"
    return {"situacao": situacao, "relatorio": relatorio, "pendentes": pendentes, "motivos": motivos,
            "bloqueios": bloqueios, "contagem": contagem, "nota": NOTA_AVALIACAO}


def avaliar(linhas, opcoes=None):
    """Situação de uma lista de requisitos (opções: perfil_revisado, parecer_assinado). Nunca aprova crédito."""
    if not isinstance(linhas, _LISTA):
        raise ValueError("requisitos: informe uma lista")
    vistos, itens = set(), []
    for l in linhas:
        ident = _texto(l.get("id")) if isinstance(l, dict) else ""
        if not ident:
            raise ValueError("requisito sem identificador")
        if ident in vistos:
            raise ValueError("requisito repetido: " + ident)
        vistos.add(ident)
        if l.get("estado") not in ESTADOS:
            raise ValueError(f"estado desconhecido ({ident}): {_js_str(l.get('estado'))}")
        itens.append({"id": ident, "estado": l["estado"], "motivos": _motivos_linha(l),
                      "bloqueio": l["estado"] == "NAO_ATENDIDO"})
    return _resumo(itens, _opcoes(opcoes))


# ------------------------------------------------- 4.9 triagem territorial do ponto --
def _resultado_camada(lev, camada):
    resultados = lev.get("resultados") if isinstance(lev, dict) else None
    if not isinstance(resultados, list):
        return None
    for r in resultados:
        if isinstance(r, dict) and r.get("id") == camada:
            return r
    return None


def _onde(raio):
    return f"num raio de {fmt(raio / 1000, 1)} km do ponto" if raio else "no ponto"


def _saida(estado, nota, extra=None):
    s = {"estado": estado, "nota": nota, "itens": [], "consultado_em": None, "raio_m": None, "idade_dias": None,
         "calculo": None}
    s.update(extra or {})
    return s


def _consulta(lev, camada, hoje, validade):
    """O resultado da camada no levantamento, com a data e a idade da consulta, ou a saída pronta quando a fonte não
    serve."""
    if not isinstance(lev, dict):
        return {"falha": _saida("FONTE_INDISPONIVEL",
                                "Sem levantamento do território do ponto: faça a consulta antes de encaminhar.")}
    r = _resultado_camada(lev, camada)
    if r is None:
        return {"falha": _saida("FONTE_INDISPONIVEL", "Esta camada não foi consultada no levantamento do ponto: refaça "
                                                      "a consulta do território.")}
    # sem resposta na última consulta, a camada é a da anterior, com a data dela (docs/AGUA_SOLO_ESPEC.md, M9)
    quando = r.get("consulta_em") or lev.get("quando")
    dia = quando[:10] if isinstance(quando, str) else ""
    extra = {"consultado_em": dia if data_valida(dia) else None,
             "raio_m": r["raio_m"] if _finito(r.get("raio_m")) else None, "idade_dias": None}
    if extra["consultado_em"]:
        extra["idade_dias"] = (_dia(hoje) - _dia(dia)).days
    if r.get("situacao") != "ok":
        return {"falha": _saida("FONTE_INDISPONIVEL", _texto(r.get("texto")) or "Sem resposta do serviço.", extra)}
    if not extra["consultado_em"]:
        return {"falha": _saida("FONTE_INDISPONIVEL", "Levantamento sem data: refaça a consulta do território.", extra)}
    return {"r": r, "extra": extra, "vencida": extra["idade_dias"] > validade,
            "nota_vencida": f"Consulta vencida: feita em {data_br(dia)}, há {extra['idade_dias']} dias (validade de "
                            f"{validade} dias). Refaça antes de encaminhar."}


def _normal_fase(s):
    """4.12: fase do processo para comparar, sem acentos, maiúsculas e espaços repetidos."""
    t = "".join(ch for ch in unicodedata.normalize("NFD", s) if not "\u0300" <= ch <= "\u036f").upper()
    return " ".join(p for p in re.split(f"[{_ESPACOS_JS}]+", t) if p)


def _ocorrencias(k):
    return _js_str(k) + (" ocorrência " if k == 1 else " ocorrências ")


def _lista_curta(rotulos, total):
    """Até cinco rótulos, e quantos faltam."""
    return _juntar(rotulos[:MAX_LISTA], "; ") + (" e mais " + _js_str(total - MAX_LISTA) if total > MAX_LISTA else "")


def _separar_fases(r, fases):
    """Feições em fase que impede (ou sem fase) e em outra fase; None se o levantamento não traz as feições com fase
    (feito antes da 1.7.0)."""
    dados = r.get("dados")
    feicoes = dados.get("feicoes") if isinstance(dados, dict) and isinstance(dados.get("feicoes"), list) else []
    if not feicoes:
        return None
    impedem, outras = [], []
    for f in feicoes:
        rot = f["rotulo"] if isinstance(f, dict) and isinstance(f.get("rotulo"), str) else "—"
        fase = _normal_fase(f["fase"]) if isinstance(f, dict) and isinstance(f.get("fase"), str) else ""
        (impedem if fase == "" or fase in fases else outras).append(rot)
    return {"impedem": impedem, "outras": outras}


def _triagem_com_fase(c, partes, quando, conferir):
    """Camada cujo levantamento traz a fase de cada feição (seção 4.12)."""
    extra = c["extra"]
    onde = _onde(extra["raio_m"])
    imp = partes["impedem"]
    if imp:
        extra["itens"] = imp[:MAX_LISTA]
        return _saida("INDICIO_REVISAR", _ocorrencias(len(imp)) + onde + " em fase que impede pelo MCR ou sem fase "
                      "informada: " + _lista_curta(imp, len(imp)) + conferir, extra)
    if c["vencida"]:
        return _saida("FONTE_INDISPONIVEL", c["nota_vencida"], extra)
    out = partes["outras"]
    extra["itens"] = out[:MAX_LISTA]
    return _saida("PENDENTE", _ocorrencias(len(out)) + onde + ", só em fase que não impede pelo MCR: " +
                  _lista_curta(out, len(out)) + f" (consulta de {quando}). A fase pode mudar, e o requisito trata do "
                  "imóvel inteiro, não só do ponto: confira o perímetro e anexe a consulta oficial.", extra)


def _triagem_da_camada(camada, fases, lev, hoje, validade):
    c = _consulta(lev, camada, hoje, validade)
    if "falha" in c:
        return c["falha"]
    n = c["r"]["n"] if _finito(c["r"].get("n")) else 0
    extra = c["extra"]
    quando = data_br(extra["consultado_em"])
    conferir = f" (consulta de {quando}). Confira se atinge o imóvel e anexe a consulta oficial."
    if n > 0:
        partes = _separar_fases(c["r"], fases) if fases is not None else None
        if partes:
            return _triagem_com_fase(c, partes, quando, conferir)
        itens = list(c["r"]["itens"]) if isinstance(c["r"].get("itens"), list) else []
        extra["itens"] = itens
        lista = _juntar(itens, "; ") + (" e mais " + _js_str(n - len(itens)) if n > len(itens) else "")
        sem_fase = (". Este levantamento não traz a fase de cada feição: refaça a consulta do território para saber se "
                    "a fase impede") if fases is not None else ""
        return _saida("INDICIO_REVISAR", _ocorrencias(n) + f"{_onde(extra['raio_m'])}: {lista}{sem_fase}{conferir}",
                      extra)
    if c["vencida"]:
        return _saida("FONTE_INDISPONIVEL", c["nota_vencida"], extra)
    return _saida("PENDENTE", f"Nada encontrado {_onde(extra['raio_m'])} na consulta de {quando}. O requisito trata do "
                              "imóvel inteiro, não só do ponto: confira o perímetro e anexe a consulta oficial.", extra)


def _triagem_camada(req, lev, hoje, validade):
    """4.9 e 4.12: requisito ligado a uma camada, com as fases que impedem e o aviso do registro."""
    v = req["verificacao"]
    fases, aviso = None, ""
    if v.get("fases_impeditivas") is not None:
        lista = v["fases_impeditivas"]
        if not isinstance(lista, list) or any(not isinstance(f, str) for f in lista):
            raise ValueError("fases que impedem: use uma lista de textos")
        fases = [_normal_fase(f) for f in lista]
    if v.get("aviso") is not None:
        if not isinstance(v["aviso"], str):
            raise ValueError("aviso do requisito: use um texto")
        aviso = _texto(v["aviso"])
    s = _triagem_da_camada(v.get("camada"), fases, lev, hoje, validade)
    if aviso:
        s["nota"] += " " + aviso
    return s


def _leitura_car(imoveis, quando):
    """Regras do MCR 2-9-3 sobre os cadastros do ponto: (estado, nota, itens)."""
    if len(imoveis) > 1:
        codigos = [i.get("codigo") for i in imoveis]
        return ("CONFLITO", f"{len(imoveis)} cadastros do CAR no ponto ({_juntar(codigos, '; ')}), consulta de "
                            f"{quando}: cadastros sobrepostos. O app não decide qual vale; confira no SICAR e anexe o "
                            "demonstrativo do imóvel.", codigos)
    if not imoveis:
        return ("PENDENTE", f"Nenhum CAR encontrado no ponto (consulta de {quando}). Anexe o recibo ou o demonstrativo "
                            "do CAR do imóvel.", [])
    im = imoveis[0]
    codigo, sit = _js_str(im.get("codigo")), im.get("situacao")
    situacao = ROTULO_CAR[sit] if isinstance(sit, str) and sit in ROTULO_CAR else None
    if sit in ("SU", "CA"):
        return ("INDICIO_REVISAR", f"CAR {codigo} com cadastro {situacao} no SICAR (consulta de {quando}). O MCR 2-9-3 "
                                   "impede o crédito com CAR cancelado ou suspenso: confira no SICAR e anexe o "
                                   "demonstrativo.", [im.get("codigo")])
    partes = ["cadastro " + situacao if situacao else "situação do cadastro não informada"]
    if _finito(im.get("area_ha")):
        partes.append(fmt(im["area_ha"], 4) + " ha")
    if _finito(im.get("modulos_fiscais")):
        partes.append(fmt(im["modulos_fiscais"], 4) + " módulos fiscais")
    return ("PENDENTE", f"CAR {codigo} ({', '.join(partes)}) no ponto, consulta de {quando}. Confirme que é o "
                        "imóvel do proponente e anexe o demonstrativo do CAR.", [im.get("codigo")])


def _triagem_car(req, lev, hoje, validade):
    camada = req["verificacao"].get("camada")
    c = _consulta(lev, camada if camada else "car", hoje, validade)
    if "falha" in c:
        return c["falha"]
    dados = c["r"].get("dados") if isinstance(c["r"].get("dados"), dict) else {}
    imoveis = [i for i in dados.get("imoveis") if isinstance(i, dict)] if isinstance(dados.get("imoveis"), list) else []
    estado, nota, itens = _leitura_car(imoveis, data_br(c["extra"]["consultado_em"]))
    c["extra"]["itens"] = itens
    # Conflito e indício continuam valendo mesmo com a consulta velha; o resto vence com ela.
    if estado == "PENDENTE" and c["vencida"]:
        return _saida("FONTE_INDISPONIVEL", c["nota_vencida"], c["extra"])
    return _saida(estado, nota, c["extra"])


def car_do_ponto(lev):
    """O único CAR do ponto (código, situação, tipo, área, módulos fiscais), ou None se houver zero ou mais de um."""
    r = _resultado_camada(lev, "car")
    dados = r.get("dados") if r is not None and r.get("situacao") == "ok" else None
    lista = dados.get("imoveis") if isinstance(dados, dict) else None
    imoveis = [i for i in lista if isinstance(i, dict)] if isinstance(lista, list) else []
    if len(imoveis) != 1:
        return None
    i = imoveis[0]
    campos = ("codigo", "situacao", "tipo", "area_ha", "modulos_fiscais", "criado_em")
    return {**{k: i.get(k) for k in campos}, "coletivo": i.get("tipo") in COLETIVOS}


def _marco_supressao(lev, operacao):
    operacao = _opcoes(operacao)
    car = car_do_ponto(lev)
    if operacao.get("modulos_fiscais") is not None:
        mf = operacao["modulos_fiscais"]
    else:
        mf = car["modulos_fiscais"] if car else None
    if operacao.get("coletivo") is not None:
        coletivo = operacao["coletivo"]
    else:
        coletivo = car["coletivo"] if car else False
    data = None if operacao.get("data") in (None, "") else operacao["data"]
    if data is None:
        return _saida("PENDENTE", "Informe a data da operação para calcular o marco da verificação de supressão "
                                  "(MCR 2-9-17).")
    if mf is None:
        return _saida("PENDENTE", "Informe os módulos fiscais do imóvel, ou consulte o CAR do ponto, para calcular o "
                                  "marco da verificação de supressão (MCR 2-9-17).")
    calc = supressao(data, mf, {"coletivo": coletivo, "escopo": operacao.get("recursos")})
    faixa = ROTULO_FAIXA[calc["faixa"]]
    if calc["situacao"] == "ESCOPO_REVISAR":
        nota = ("Confirme se a operação usa recursos controlados ou direcionados: é para eles que vale a verificação "
                "do MCR 2-9-17. ")
    elif calc["situacao"] == "MARCO_FUTURO_REVISAR":
        nota = (f"Para este imóvel ({faixa}), a verificação pela lista do MMA começa em {data_br(calc['inicio'])}. "
                "Até lá, confira se o projeto não prevê supressão de vegetação nativa (MCR 2-9-16). ")
    else:
        nota = (f"Marco atingido em {data_br(calc['inicio'])} ({faixa}): consulte a lista do MMA de supressão de "
                "vegetação nativa após 31/07/2019 e anexe o resultado, ou um documento de regularidade aceito "
                "(MCR 2-9-18). ")
    return _saida("PENDENTE", nota + calc["nota"], {"calculo": calc})


def _triagem_supressao(lev, operacao, fontes):
    """4.9 e 10.1: o marco do 2-9-17 e, por cima, a consulta à lista do MMA/INPE guardada no dossiê."""
    s = _marco_supressao(lev, operacao)
    f = fontes.get("lista_mma") if isinstance(fontes, dict) else None
    return _com_lista_mma(s, car_do_ponto(lev), f) if isinstance(f, dict) else s


def _tipos_evidencia(registro):
    lista = registro.get("tipos_evidencia") if isinstance(registro, dict) else None
    return [t for t in lista if isinstance(t, dict) and isinstance(t.get("id"), str)] if isinstance(lista, list) else []


def _triagem_documento(req, registro):
    rotulos = {t["id"]: _texto(t.get("rotulo")) or t["id"] for t in _tipos_evidencia(registro)}
    pedidas = req.get("evidencias") if isinstance(req.get("evidencias"), list) else []
    aceitas = [rotulos[i] if isinstance(i, str) and i in rotulos else _js_str(i) for i in pedidas]
    pedido = " ou ".join(aceitas) if aceitas else "a evidência pedida"
    return _saida("PENDENTE", f"Requisito documental: anexe {pedido}.")


def triagem(req, lev, hoje, operacao=None, registro=None, fontes=None):
    """Estado inicial de um requisito pelo levantamento do ponto, pela operação, pelas fontes online do dossiê (seção
    10) ou pelo tipo de documento.

    Nunca devolve ATENDIDO_DOCUMENTADO: quem atende é a evidência anexada e conferida.
    """
    _data_iso(hoje, "data de hoje")
    if not isinstance(req, dict) or not isinstance(req.get("verificacao"), dict):
        raise ValueError("requisito inválido")
    v = req["verificacao"]
    validade = VALIDADE_PADRAO if v.get("validade_dias") is None else _inteiro(v["validade_dias"],
                                                                                "validade da consulta (dias)", 1)
    tipo = v.get("tipo")
    if tipo == "documento":
        return _triagem_documento(req, registro)
    if tipo == "supressao":
        return _triagem_supressao(lev, operacao, fontes)
    if tipo == "car":
        return _triagem_car(req, lev, hoje, validade)
    if tipo == "camada":
        return _triagem_camada(req, lev, hoje, validade)
    raise ValueError("tipo de verificação desconhecido: " + _js_str(tipo))


# ---------------------------------------------------------- 4.10 avaliação do dossiê --
def _perfil_de(registro, ident):
    achado = None
    for p in registro["perfis"]:
        if isinstance(p, dict) and p.get("id") == ident:
            achado = p
    if achado is None:
        raise ValueError("perfil desconhecido: " + _js_str(ident))
    return achado


def _cadeia(registro, perfil):
    """O perfil e os que ele inclui, com os incluídos antes."""
    ordem, vistos = [], set()

    def visitar(p):
        if p["id"] in vistos:
            return
        vistos.add(p["id"])
        for i in p.get("inclui") if isinstance(p.get("inclui"), list) else []:
            visitar(_perfil_de(registro, i))
        ordem.append(p)

    visitar(perfil)
    return ordem


def _vigente(perfil, data):
    if data is None:
        return None
    v = perfil.get("vigencia") if isinstance(perfil.get("vigencia"), dict) else {}
    inicio, fim = _texto(v.get("inicio")), _texto(v.get("fim"))
    if inicio and data < inicio:
        return False
    if fim and data > fim:
        return False
    return True


def _registro_de(d, ident):
    regs = d.get("requisitos") if isinstance(d.get("requisitos"), dict) else {}
    r = regs.get(ident)
    if r is None:
        return None
    if not isinstance(r, dict):
        raise ValueError("registro inválido: " + ident)
    if r.get("estado") not in (None, "") and r.get("estado") not in ESTADOS:
        raise ValueError(f"estado desconhecido ({ident}): {_js_str(r.get('estado'))}")
    return r


def _linha(req, origem, perfil_id, tri, reg, evidencias, vig):
    marcadas = reg.get("evidencias") if reg is not None and isinstance(reg.get("evidencias"), list) else []
    validas = [e for e in marcadas if isinstance(e, str) and e in evidencias]
    marcado = reg.get("estado") if reg is not None and reg.get("estado") else None
    estado = marcado or (tri["estado"] if tri else "PENDENTE")
    conferido = reg is not None and _texto(reg.get("conferido_em")) != ""
    item = {"estado": estado, "evidencias": validas, "conferido": conferido, "base": req.get("base"),
            "justificativa": _texto(reg.get("justificativa")) if reg is not None else ""}
    motivos = _motivos_linha(item)
    if vig is None:
        motivos.insert(0, "sem_data_da_operacao")
    elif vig is False:
        motivos.insert(0, "fora_de_vigencia")
    verificacao = req.get("verificacao")
    return {"id": req["id"], "titulo": _texto(req.get("titulo")), "base": _texto(req.get("base")),
            "resumo": _texto(req.get("resumo")), "excecoes": _texto(req.get("excecoes")),
            "fonte": _texto(req.get("fonte")) or None, "perfil": perfil_id, "origem": origem,
            "verificacao": verificacao.get("tipo") if isinstance(verificacao, dict) else None,
            "aceitas": list(req["evidencias"]) if isinstance(req.get("evidencias"), list) else [], "triagem": tri,
            "registro": reg, "estado": estado if vig is True else "PENDENTE", "evidencias": validas,
            "evidencias_inexistentes": [e for e in marcadas if e not in validas], "conferido": item["conferido"],
            "justificativa": item["justificativa"], "motivos": motivos, "bloqueio": estado == "NAO_ATENDIDO"}


def _situacao_forcada(perfil, extras, linhas, registrado):
    """Situações que não dependem dos requisitos: (situação, motivo) ou (None, None)."""
    if perfil.get("tipo") == "estudo":
        return "ESTUDO_LIVRE", "perfil_de_estudo"
    if perfil.get("situacao") == "nao_carregado" and not extras:
        return "DOSSIE_EM_PREPARACAO", "perfil_nao_carregado"
    if not linhas:
        return "DOSSIE_EM_PREPARACAO", "sem_requisitos"
    if not registrado:
        return "DOSSIE_EM_PREPARACAO", "nada_registrado"
    return None, None


def _evidencias_do_dossie(d):
    evidencias, parecer = {}, False
    for e in d.get("evidencias") if isinstance(d.get("evidencias"), list) else []:
        if not isinstance(e, dict) or not isinstance(e.get("id"), str) or not e["id"]:
            raise ValueError("evidência sem identificador")
        evidencias[e["id"]] = e
        if e.get("tipo") == "parecer_assinado":
            parecer = True
    return evidencias, parecer


def avaliar_dossie(d, registro, hoje):
    """Linhas do dossiê (registro e edital), a triagem de cada uma e a situação. O laudo é sempre minuta sem parecer
    assinado."""
    _data_iso(hoje, "data de hoje")
    if not isinstance(d, dict):
        raise ValueError("dossiê inválido")
    if not isinstance(registro, dict) or not isinstance(registro.get("perfis"), list):
        raise ValueError("registro de normas ausente")
    perfil = _perfil_de(registro, d.get("perfil"))
    operacao = d.get("operacao") if isinstance(d.get("operacao"), dict) else {}
    data = None if operacao.get("data") in (None, "") else _data_iso(operacao["data"], "data da operação")
    lev = d.get("levantamento") if isinstance(d.get("levantamento"), dict) else None
    fontes = d.get("fontes") if isinstance(d.get("fontes"), dict) else None
    evidencias, parecer = _evidencias_do_dossie(d)
    vig_perfil, linhas, ids = _vigente(perfil, data), [], set()
    extras = d.get("extras") if isinstance(d.get("extras"), list) else []
    if perfil.get("tipo") != "estudo":
        for p in _cadeia(registro, perfil):
            vig = _vigente(p, data)
            for req in p.get("requisitos") if isinstance(p.get("requisitos"), list) else []:
                if req["id"] in ids:
                    raise ValueError("requisito repetido no registro: " + req["id"])
                ids.add(req["id"])
                linhas.append(_linha(req, "registro", p["id"], triagem(req, lev, hoje, operacao, registro, fontes),
                                     _registro_de(d, req["id"]), evidencias, vig))
        for x in extras:
            ident = _texto(x.get("id")) if isinstance(x, dict) else ""
            if not ident:
                raise ValueError("requisito do edital sem identificador")
            if ident in ids:
                raise ValueError("requisito do edital com identificador repetido: " + ident)
            ids.add(ident)
            req = {"id": ident, "titulo": _texto(x.get("titulo")), "base": _texto(x.get("base")),
                   "resumo": _texto(x.get("resumo")), "excecoes": "", "fonte": None, "verificacao": None,
                   "evidencias": []}
            linhas.append(_linha(req, "edital", perfil["id"], None, _registro_de(d, ident), evidencias, vig_perfil))
    resultado = _resumo([{"id": l["id"], "estado": l["estado"], "motivos": l["motivos"], "bloqueio": l["bloqueio"]}
                         for l in linhas],
                        {"perfil_revisado": _texto(d.get("perfil_revisado_em")) != "", "parecer_assinado": parecer})
    registrado = bool(evidencias) or any(l["registro"] is not None and bool(l["registro"].get("estado"))
                                         for l in linhas)
    situacao, forcado = _situacao_forcada(perfil, extras, linhas, registrado)
    if forcado:
        resultado["situacao"], resultado["relatorio"] = situacao, "MINUTA"
    resultado["motivo_situacao"] = forcado
    calculo = None
    for l in linhas:
        if l["verificacao"] == "supressao" and l["triagem"] and l["triagem"]["calculo"]:
            calculo = l["triagem"]["calculo"]
    vig = perfil.get("vigencia") if isinstance(perfil.get("vigencia"), dict) else {}
    return {
        "perfil": {"id": perfil["id"], "nome": _texto(perfil.get("nome")), "tipo": perfil.get("tipo"),
                   "situacao": perfil.get("situacao"),
                   "vigencia": {"inicio": _texto(vig.get("inicio")) or None, "fim": _texto(vig.get("fim")) or None},
                   "vigente": vig_perfil,
                   "inclui": list(perfil["inclui"]) if isinstance(perfil.get("inclui"), list) else [],
                   "fontes": list(perfil["fontes"]) if isinstance(perfil.get("fontes"), list) else []},
        "data_operacao": data, "hoje": hoje, "car": car_do_ponto(lev), "supressao": calculo, "linhas": linhas,
        "resultado": resultado,
    }


# ------------------------------------------------------------------- evidências --
def evidencia(tipo, sha256, tamanho, anexado_em, registro):
    """Registro de uma evidência: tipo, SHA-256, tamanho e data de anexação. Sem nome de arquivo nem pessoa."""
    tipos = [t["id"] for t in _tipos_evidencia(registro)]
    if not isinstance(tipo, str) or tipo not in tipos:
        raise ValueError("tipo de evidência desconhecido: " + _js_str(tipo))
    if not isinstance(sha256, str) or not _RE_SHA256.fullmatch(sha256):
        raise ValueError("SHA-256: 64 dígitos hexadecimais minúsculos")
    tamanho = _inteiro(tamanho, "tamanho do arquivo (bytes)", 1)
    if not isinstance(anexado_em, str) or not _RE_DATA_HORA.fullmatch(anexado_em) or not data_valida(anexado_em[:10]):
        raise ValueError("data e hora da anexação: use ISO 8601 com fuso")
    return {"id": "ev-" + sha256[:12], "tipo": tipo, "sha256": sha256, "bytes": tamanho, "anexado_em": anexado_em}


# ------------------------------------------------ 4.13 módulo fiscal e classe do imóvel --
_RE_IBGE = re.compile(r"[0-9]{7}")
ROTULO_CLASSE = {
    "abaixo_fmp": "abaixo da fração mínima de parcelamento", "pequena": "pequena propriedade (até 4 módulos fiscais)",
    "media": "média propriedade (mais de 4 até 15 módulos fiscais)", "acima_15": "acima de 15 módulos fiscais",
}
BASE_CLASSE = "Lei 8.629/1993, art. 4º (redação da Lei 13.465/2017); IE INCRA nº 5/2022, art. 12"


def _inteiro_exato(v):
    """Número inteiro (o JS não distingue 2304103 de 2304103.0), sem valor lógico."""
    return _finito(v) and math.floor(v) == v


def _codigo_ibge(v):
    if isinstance(v, str) and _RE_IBGE.fullmatch(_texto(v)):
        return _texto(v)
    if _inteiro_exato(v) and 1000000 <= v <= 9999999:
        return str(int(v))
    raise ValueError("código do município (IBGE): use os 7 dígitos")


def _bases_agro(bases):
    mf = bases.get("modulo_fiscal") if isinstance(bases, dict) else None
    if not isinstance(mf, dict) or not isinstance(mf.get("municipios"), dict):
        raise ValueError("bases oficiais ausentes: atualize o app")
    return bases


def modulo_fiscal(cod_ibge, bases):
    """Módulo fiscal e fração mínima de parcelamento do município, ou None (4.13)."""
    c = _codigo_ibge(cod_ibge)
    v = _bases_agro(bases)["modulo_fiscal"]["municipios"].get(c)
    if not isinstance(v, list) or not v or not _finito(v[0]):
        return None
    return {"cod_ibge": c, "mf_ha": v[0], "fmp_ha": v[1] if len(v) > 1 and _finito(v[1]) else None}


def _fixo2(x):
    """Duas casas decimais sempre, com vírgula (x > 0)."""
    k = math.floor(x * 100 + 0.5)
    i = math.floor(k / 100)
    f = k - i * 100
    return f"{i},{f:02d}"


def _classe_por_modulos(m):
    return "pequena" if m <= 4 else "media" if m <= 15 else "acima_15"


def _faixa_por_modulos(m):
    return "ate_4" if m <= 4 else "4_a_15" if m <= 15 else "acima_15"


def classe_imovel(area_ha, mf_ha, fmp_ha=None):
    """Módulos fiscais e classe do imóvel pela Lei 8.629/1993, art. 4º (4.13)."""
    _positivo(area_ha, "área do imóvel (ha)")
    _positivo(mf_ha, "módulo fiscal (ha)")
    if fmp_ha is not None and (not _finito(fmp_ha) or fmp_ha <= 0 or fmp_ha > mf_ha):
        raise ValueError("fração mínima de parcelamento: informe um valor maior que zero e até o módulo fiscal")
    modulos = area_ha / mf_ha
    alertas = []
    classe = "abaixo_fmp" if fmp_ha is not None and area_ha < fmp_ha else _classe_por_modulos(modulos)
    if fmp_ha is None:
        alertas.append("Sem a fração mínima de parcelamento: a faixa abaixo da FMP não foi testada.")
    if classe != "abaixo_fmp" and _classe_por_modulos(math.floor(modulos * 100 + 0.5) / 100) != classe:
        alertas.append(f"Com duas casas, o valor ({_fixo2(modulos)}) cairia em outra classe: a classe usa a razão "
                       "exata.")
    return {"modulos": modulos, "modulos_texto": _fixo2(modulos), "classe": classe, "rotulo": ROTULO_CLASSE[classe],
            "faixa": _faixa_por_modulos(modulos), "alertas": alertas, "base": BASE_CLASSE}


def conferir_modulos_car(area_ha, mf_ha, modulos_car):
    """Módulos calculados contra o m_fiscal do CAR: diferença relativa acima de 1% diverge (4.13)."""
    _positivo(area_ha, "área do imóvel (ha)")
    _positivo(mf_ha, "módulo fiscal (ha)")
    _positivo(modulos_car, "módulos fiscais do CAR")
    calculados = area_ha / mf_ha
    dif = abs(calculados - modulos_car) / modulos_car
    return {"calculados": calculados, "car": modulos_car, "diferenca_rel": dif, "divergente": dif > 0.01 + FOLGA}


# ----------------------------------------------------------- 4.14 contexto do município --
def contexto_municipio(cod_ibge, bases):
    """Módulo fiscal, FMP, Semiárido e área da SUDENE do município, com as fontes (4.14)."""
    c = _codigo_ibge(cod_ibge)
    b = _bases_agro(bases)
    mf = modulo_fiscal(c, b)

    def lista(k, campo):
        return b[k][campo] if isinstance(b.get(k), dict) and isinstance(b[k].get(campo), list) else []
    return {"cod_ibge": c, "mf_ha": mf["mf_ha"] if mf else None, "fmp_ha": mf["fmp_ha"] if mf else None,
            "semiarido": c in lista("semiarido", "municipios"), "sudene": c in lista("sudene", "municipios"),
            "fontes": {"modulo_fiscal": list(lista("modulo_fiscal", "fontes")),
                       "semiarido": list(lista("semiarido", "fontes")), "sudene": list(lista("sudene", "fontes"))},
            "base_gerada_em": b["gerado_em"] if isinstance(b.get("gerado_em"), str) else None}


# ------------------------------------------------------------ 4.15 ET0 FAO-56 --
DIAS_15 = [15, 46, 74, 105, 135, 166, 196, 227, 258, 288, 319, 349]
_GSC = 0.082
_SIGMA = 4.903e-9


def dia_do_mes_15(mes):
    """Dia do ano do dia 15 do mês (tabela 2.5 do FAO-56)."""
    if not _inteiro_exato(mes) or mes < 1 or mes > 12:
        raise ValueError("mês: informe um número inteiro de 1 a 12")
    return DIAS_15[int(mes) - 1]


def _latitude(lat):
    if not _finito(lat) or lat < -90 or lat > 90:
        raise ValueError("latitude: informe um valor de -90 a 90")
    return lat


def _dia_do_ano(d):
    if not _inteiro_exato(d) or d < 1 or d > 366:
        raise ValueError("dia do ano: informe um número inteiro de 1 a 366")
    return d


def radiacao_extraterrestre(lat, dia_ano):
    """Eq. 21 a 25 e 34 do FAO-56: radiação no topo da atmosfera (MJ m-2 dia-1) e duração máxima do dia (h)."""
    _latitude(lat)
    _dia_do_ano(dia_ano)
    phi = lat * math.pi / 180
    dr = 1 + 0.033 * math.cos(2 * math.pi * dia_ano / 365)
    decl = 0.409 * math.sin(2 * math.pi * dia_ano / 365 - 1.39)
    ws = math.acos(max(-1.0, min(1.0, -math.tan(phi) * math.tan(decl))))
    ra = 24 * 60 / math.pi * _GSC * dr * (ws * math.sin(phi) * math.sin(decl) +
                                          math.cos(phi) * math.cos(decl) * math.sin(ws))
    return {"ra": ra, "n_horas": 24 / math.pi * ws, "dr": dr, "declinacao": decl, "ws": ws}


def g_mensal(t_anterior, t_atual, t_seguinte=None):
    """Fluxo de calor no solo do mês: eq. 43, ou eq. 44 sem o mês seguinte."""
    _numero(t_anterior, "temperatura média do mês anterior (°C)")
    _numero(t_atual, "temperatura média do mês (°C)")
    if t_seguinte is None:
        return 0.14 * (t_atual - t_anterior)
    return 0.07 * (_numero(t_seguinte, "temperatura média do mês seguinte (°C)") - t_anterior)


def _pressao_vapor(t):
    return 0.6108 * math.exp(17.27 * t / (t + 237.3))


def pressao_vapor(t):
    """Pressão de vapor de saturação (kPa) à temperatura t (°C), eq. 11 do FAO-56."""
    return _pressao_vapor(t)


def _umidade(e, es):
    """Pressão de vapor real: do ponto de orvalho, da umidade relativa média ou informada, nessa ordem."""
    if e.get("tdew") is not None:
        return _pressao_vapor(_numero(e["tdew"], "ponto de orvalho (°C)")), "orvalho"
    if e.get("ur_media") is not None:
        return _percentual(e["ur_media"], "umidade relativa média") / 100 * es, "umidade"
    if e.get("ea") is not None:
        return _nao_negativo(e["ea"], "pressão de vapor real (kPa)"), "informado"
    raise ValueError("informe o ponto de orvalho, a umidade relativa média ou a pressão de vapor real")


def _pressao(e):
    """(pressão em kPa, altitude ou None): medida, ou pela altitude (eq. 7)."""
    z = None
    if e.get("altitude") is not None:
        z = _numero(e["altitude"], "altitude (m)")
        if z < -500 or z > 9000:
            raise ValueError("altitude: informe um valor de -500 a 9.000 m")
    if e.get("pressao_kpa") is not None:
        return _positivo(e["pressao_kpa"], "pressão atmosférica (kPa)"), z
    if z is not None:
        return 101.3 * ((293 - 0.0065 * z) / 293) ** 5.26, z
    raise ValueError("informe a altitude ou a pressão atmosférica")


def et0_fao56(e):
    """ET0 de Penman-Monteith (FAO-56, eq. 6) com médias diárias de um dia ou de um mês, e os termos intermediários."""
    if not isinstance(e, dict):
        raise ValueError("informe os dados do clima")
    tmax = _numero(e.get("tmax"), "temperatura máxima (°C)")
    tmin = _numero(e.get("tmin"), "temperatura mínima (°C)")
    if tmin > tmax:
        raise ValueError("temperatura mínima maior que a máxima")
    u2 = _nao_negativo(e.get("u2"), "vento a 2 m (m/s)")
    rs = _nao_negativo(e.get("rs"), "radiação solar (MJ/m²/dia)")
    _latitude(e.get("lat"))
    _dia_do_ano(e.get("dia_ano"))
    es = (_pressao_vapor(tmax) + _pressao_vapor(tmin)) / 2
    ea, origem = _umidade(e, es)
    p, z = _pressao(e)
    g = 0 if e.get("g") is None else _numero(e["g"], "fluxo de calor no solo (MJ/m²/dia)")
    tmedia = (tmax + tmin) / 2
    delta = 4098 * _pressao_vapor(tmedia) / (tmedia + 237.3) ** 2
    gama = 0.000665 * p
    rad = radiacao_extraterrestre(e["lat"], e["dia_ano"])
    rso = (0.75 + 2e-5 * (0 if z is None else z)) * rad["ra"]
    alertas = []
    if rs > rso:
        alertas.append("Radiação solar maior que a de céu claro (Rso): Rs/Rso limitado a 1. Confira a radiação.")
    if rso > 0 and rs / rso < 0.3:
        alertas.append("Rs/Rso abaixo de 0,3: confira a radiação e a unidade (MJ/m²/dia).")
    razao = min(rs / rso, 1) if rso > 0 else 1
    rns = 0.77 * rs
    rnl = (_SIGMA * ((tmax + 273.16) ** 4 + (tmin + 273.16) ** 4) / 2 * (0.34 - 0.14 * math.sqrt(ea)) *
           (1.35 * razao - 0.35))
    rn = rns - rnl
    et0 = ((0.408 * delta * (rn - g) + gama * 900 / (tmedia + 273) * u2 * (es - ea)) /
           (delta + gama * (1 + 0.34 * u2)))
    if et0 < 0:
        alertas.append("ET0 negativa: confira as entradas. O app não corta o valor para zero.")
    return {"et0": et0, "tmedia": tmedia, "delta": delta, "gama": gama, "pressao_kpa": p, "es": es, "ea": ea,
            "origem_ea": origem, "ra": rad["ra"], "n_horas": rad["n_horas"], "rso": rso, "rns": rns, "rnl": rnl,
            "rn": rn, "g": g, "alertas": alertas}


# ----------------------------------------------------------- 4.16 janela do ZARC --
RISCO_ZARC = {".": None, "2": 20, "3": 30, "4": 40}
_FIM_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
NOTA_ZARC = ("Confira a portaria vigente e as cultivares indicadas: portarias são retificadas durante a safra, e a "
             "tábua tem grupos sem cultivar indicada.")
_RE_AD = re.compile(r"AD([1-6])")
_RE_SAFRA = re.compile(r"[0-9]{4}/[0-9]{4}")


def _dia_decendio(d, fim):
    m, p = (d - 1) // 3, (d - 1) % 3
    return f"{([10, 20, _FIM_MES[m]] if fim else [1, 11, 21])[p]:02d}/{m + 1:02d}"


def _janelas_zarc(decendios):
    """Decêndios seguidos com o mesmo risco formam uma janela."""
    lista = []
    for i, r in enumerate(decendios):
        if r is None:
            continue
        if lista and lista[-1]["risco"] == r and lista[-1]["ate"] == i:
            lista[-1]["ate"] = i + 1
        else:
            lista.append({"risco": r, "de": i + 1, "ate": i + 1})
    for j in lista:
        j["texto"] = f"{_dia_decendio(j['de'], False)} a {_dia_decendio(j['ate'], True)}"
    return lista


def _solo_zarc(v):
    if _finito(v) and v in (1, 2, 3):
        return str(int(v))
    m = _RE_AD.fullmatch(_texto(v).upper()) if isinstance(v, str) else None
    if m:
        return str(10 + int(m.group(1)))
    raise ValueError("solo: use o tipo (1, 2 ou 3) ou a classe de AD (AD1 a AD6)")


def _codigo_tabela(v, tabela, nome):
    k = _texto(v) if isinstance(v, str) else str(int(v)) if _inteiro_exato(v) else None
    if k is None or not isinstance(tabela, dict) or k not in tabela:
        raise ValueError(nome + ": código desconhecido na tábua")
    return k


def _nome_tabela(tabela, k):
    c = _js_str(k)
    return {"codigo": c, "nome": tabela.get(c) if isinstance(tabela, dict) else None}


def _zarc_valido(zarc):
    return isinstance(zarc, dict) and all(isinstance(zarc.get(k), list)
                                          for k in ("municipios", "culturas", "combos", "matriz", "riscos"))


def _consulta_zarc(zarc, consulta):
    """Valida a consulta: (geocódigo, cultura, solo, ciclo, manejo)."""
    if not _zarc_valido(zarc):
        raise ValueError("tábua do ZARC ausente: atualize o app")
    if not isinstance(consulta, dict):
        raise ValueError("informe a consulta do ZARC")
    geo = _codigo_ibge(consulta.get("geocodigo"))
    cultura = _texto(consulta.get("cultura"))
    if not cultura:
        raise ValueError("cultura: informe o código da cultura na tábua")
    solo = _solo_zarc(consulta.get("solo"))
    ciclo = None if consulta.get("ciclo") is None else _codigo_tabela(consulta["ciclo"], zarc.get("ciclos"), "ciclo")
    manejo = None if consulta.get("manejo") is None else _codigo_tabela(consulta["manejo"], zarc.get("manejos"),
                                                                        "manejo")
    return geo, cultura, solo, ciclo, manejo


def _linhas_no_municipio(zarc, ci, geo):
    """Combinações da cultura e, delas, as que têm risco no município (com o texto dos 36 decêndios)."""
    mi = zarc["municipios"].index(geo) if geo in zarc["municipios"] else -1
    da_cultura, no_municipio = [], []
    for k, c in enumerate(zarc["combos"]):
        if c[0] != ci:
            continue
        da_cultura.append(c)
        linha = zarc["matriz"][k] if k < len(zarc["matriz"]) else None
        risco = linha[mi] if isinstance(linha, list) and 0 <= mi < len(linha) else -1
        if _finito(risco) and 0 <= risco < len(zarc["riscos"]):
            no_municipio.append((c, zarc["riscos"][int(risco)]))
    return da_cultura, no_municipio


def _linha_zarc(zarc, c, riscos):
    dec = [RISCO_ZARC.get(ch) for ch in str(riscos)]
    portarias = zarc.get("portarias") if isinstance(zarc.get("portarias"), list) else []
    return {"portaria": portarias[c[5]] if 0 <= c[5] < len(portarias) else None,
            "ciclo": _nome_tabela(zarc.get("ciclos"), c[1]), "solo": _nome_tabela(zarc.get("solos"), c[2]),
            "manejo": _nome_tabela(zarc.get("manejos"), c[3]), "clima": _nome_tabela(zarc.get("climas"), c[4]),
            "decendios": dec, "janelas": _janelas_zarc(dec)}


def zarc_janela(zarc, consulta):
    """Janelas de semeadura da tábua de risco do ZARC para cultura, município e solo (4.16)."""
    geo, cultura, solo, ciclo, manejo = _consulta_zarc(zarc, consulta)
    r = {"situacao": None, "geocodigo": geo, "uf": zarc.get("uf"), "cultura": None, "fonte": None,
         "solo_da_cultura": None, "linhas": [], "nota": NOTA_ZARC}

    def fim(situacao, frase):
        r["situacao"] = situacao
        r["nota"] = frase + " " + NOTA_ZARC if frase else NOTA_ZARC
        return r
    prefixo = str(zarc["municipios"][0])[:2] if zarc["municipios"] else ""
    if geo[:2] != prefixo:
        return fim("FORA_DO_SNAPSHOT", f"O município não é da UF desta cópia da tábua ({_js_str(zarc.get('uf'))}): "
                                       "consulte o Painel de Indicação de Riscos do MAPA.")
    ci = next((i for i, c in enumerate(zarc["culturas"]) if isinstance(c, list) and c and c[0] == cultura), -1)
    if ci < 0:
        return fim("SEM_ZARC_NA_UF", "A cultura não tem indicação na tábua desta UF, ou o código não existe.")
    cul = zarc["culturas"][ci]
    r["cultura"] = {"codigo": cul[0], "nome": cul[1], "safra": cul[2]}
    r["fonte"] = "zarc_safra" if _RE_SAFRA.fullmatch(_js_str(cul[2])) else "zarc_perene"
    da_cultura, no_municipio = _linhas_no_municipio(zarc, ci, geo)
    ad, tipo = all(c[2] >= 11 for c in da_cultura), all(c[2] <= 3 for c in da_cultura)
    r["solo_da_cultura"] = "ad" if ad else "tipo" if tipo else None
    if not no_municipio:
        return fim("SEM_ZARC_NO_MUNICIPIO", "A cultura tem indicação em outros municípios da UF, mas não neste.")
    achadas = [(c, rs) for c, rs in no_municipio if str(c[2]) == solo and (ciclo is None or str(c[1]) == ciclo)
               and (manejo is None or str(c[3]) == manejo)]
    if not achadas:
        sistema = ""
        if r["solo_da_cultura"] == "ad" and int(solo) <= 3:
            sistema = f" Esta cultura usa a classe de AD (AD1 a AD6, {BASE_AD})."
        if r["solo_da_cultura"] == "tipo" and int(solo) >= 11:
            sistema = f" Esta cultura usa o tipo de solo (1, 2 ou 3, {BASE_TIPO})."
        return fim("SEM_INDICACAO", "A cultura tem indicação no município, mas não para este solo, ciclo ou manejo." +
                   sistema)
    portarias = zarc.get("portarias") if isinstance(zarc.get("portarias"), list) else []
    achadas.sort(key=lambda x: (x[0][3], x[0][1], x[0][2], x[0][4],
                                _js_str(portarias[x[0][5]] if 0 <= x[0][5] < len(portarias) else None)))
    r["linhas"] = [_linha_zarc(zarc, c, rs) for c, rs in achadas]
    return fim("INDICADO", "")


# ------------------------------------------------------- 10 fontes online do dossiê --
_RE_CAR = re.compile(r"[A-Za-z]{2}-[0-9]{7}-[0-9A-Fa-f]{32}", re.ASCII)
_RE_NUMERO = re.compile(r"-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?", re.ASCII)
_RE_DECIMAL = re.compile(r"-?[0-9]+(\.[0-9]+)?", re.ASCII)
_RE_INTEIRO = re.compile(r"[0-9]+", re.ASCII)
_RE_ANO_PRODES = re.compile(r"prodes_([0-9]{4})_ha", re.ASCII)
_RE_TOTAL_PRODES = re.compile(r"total_prodes_[0-9]{4}_[0-9]{4}(_ha)?", re.ASCII)
_RE_ANO = re.compile(r"[0-9]{4}", re.ASCII)
_RE_ANO_MES = re.compile(r"([0-9]{4})(0[1-9]|1[0-2])", re.ASCII)
_RE_DATA_BR = re.compile(r"([0-9]{2})/([0-9]{2})/([0-9]{4})", re.ASCII)
_RE_PRODUTO = re.compile(r"[0-9]{1,6}", re.ASCII)
_URI_SEGURO = "-_.!~*'()"            # o que o encodeURIComponent não codifica
URL_LISTA_MMA = "https://terrabrasilis.dpi.inpe.br/app/prodes/mcr/download_txt.php?k=10&car_imovel="
URL_POWER_MENSAL = "https://power.larc.nasa.gov/api/temporal/monthly/point"
URL_SOILGRIDS = "https://rest.isric.org/soilgrids/v2.0/properties/query"
URL_PAM = "https://servicodados.ibge.gov.br/api/v3/agregados/5457/periodos/-"
URL_SGS = "https://api.bcb.gov.br/dados/serie/bcdata.sgs."
_ERRO_CAR = "código do CAR: use o formato do SICAR (UF-0000000-32 caracteres hexadecimais)"


def _to_fixed(x, casas):
    """Number.prototype.toFixed do JavaScript: arredonda o valor binário exato, com empate para longe do zero."""
    d = decimal.Decimal(x if x != 0 else 0)
    return format(d.quantize(decimal.Decimal(1).scaleb(-casas), rounding=decimal.ROUND_HALF_UP), "f")


def _longitude(lon):
    if not _finito(lon) or lon < -180 or lon > 180:
        raise ValueError("longitude: informe um valor de -180 a 180")
    return lon


def _coordenadas(lat, lon):
    """Latitude e longitude validadas, com seis casas."""
    return _to_fixed(_latitude(lat), 6), _to_fixed(_longitude(lon), 6)


def _somar(valores):
    """Soma da esquerda para a direita, como no JavaScript (o sum do Python 3.12 compensa o arredondamento)."""
    s = 0.0
    for v in valores:
        s += v
    return s


# ------------------------------------------------------------ 10.1 lista do MMA/INPE --
def _car_valido(v):
    """Código do CAR em maiúsculas, ou None. A conferência é em ASCII, antes da troca de caixa."""
    t = _texto(v)
    return t.upper() if _RE_CAR.fullmatch(t) else None


def _codigo_car(v):
    c = _car_valido(v)
    if c is None:
        raise ValueError(_ERRO_CAR)
    return c


def url_lista_mma(codigo_car):
    """Consulta da lista do MMA/INPE (MCR 2-9-17) pelo código do CAR (10.1)."""
    return URL_LISTA_MMA + _codigo_car(codigo_car)


def _numero_texto(v):
    """Número escrito com ponto decimal (e expoente, se houver), ou None."""
    t = _texto(v)
    if not _RE_NUMERO.fullmatch(t):
        return None
    x = float(t)
    return x if math.isfinite(x) else None


def _campos_lista(texto):
    """Pares chave;valor da resposta, valendo o primeiro de cada chave."""
    campos = {}
    for linha in texto.split("\n"):
        i = linha.find(";")
        if i >= 0 and _texto(linha[:i]) not in campos:
            campos[_texto(linha[:i])] = _texto(linha[i + 1:])
    return campos


def ler_lista_mma(texto, codigo_car):
    """Resposta da lista do MMA/INPE para um CAR: consta ou não, com a supressão por ano (10.1)."""
    codigo = _codigo_car(codigo_car)
    if not isinstance(texto, str):
        return {"situacao": "falha", "motivo": "resposta não é texto"}
    corpo = _texto(texto)
    if not corpo:
        return {"situacao": "ok", "consta": False, "codigo_car": codigo}
    campos = _campos_lista(corpo)
    if "cod_imovel" not in campos:
        return {"situacao": "falha", "motivo": "resposta sem o código do imóvel"}
    if _car_valido(campos["cod_imovel"]) != codigo:
        return {"situacao": "falha", "motivo": "a resposta é de outro imóvel"}
    anos = {}
    for chave, valor in campos.items():
        m = _RE_ANO_PRODES.fullmatch(chave)
        if m:
            anos[m.group(1)] = _numero_texto(valor)
    totais = [v for k, v in campos.items() if _RE_TOTAL_PRODES.fullmatch(k)]
    pols = campos.get("qtd_pols_prodes", "")

    def texto_campo(k):
        return campos.get(k) or None
    return {"situacao": "ok", "consta": True, "codigo_car": codigo, "status_car": texto_campo("status_imovel"),
            "condicao": texto_campo("condicao"), "cod_ibge": texto_campo("cod_municipio"),
            "municipio": texto_campo("municipio"), "bioma": texto_campo("bioma"),
            "area_ha": _numero_texto(campos.get("area_imovel_ha")), "modulos": _numero_texto(campos.get("m_fiscal")),
            "supressao_ha": {a: anos[a] for a in sorted(anos)},
            "total_ha": _numero_texto(totais[0]) if totais else None,
            "poligonos": int(pols) if _RE_INTEIRO.fullmatch(pols) else None,
            "processado_em": texto_campo("data_processamento")}


def _data_texto(t):
    """DD/MM/AAAA de um texto que começa com uma data ISO, ou None."""
    return data_br(t) if isinstance(t, str) and data_valida(t[:10]) else None


def _nota_consta(res, quando):
    proc = _data_texto(res.get("processado_em"))
    total = res.get("total_ha")
    supressao_txt = (f"{fmt(total, 2)} ha de supressão de vegetação nativa após 31/07/2019" if _finito(total) else
                     "supressão de vegetação nativa após 31/07/2019, sem o total na resposta")
    sup = res.get("supressao_ha") if isinstance(res.get("supressao_ha"), dict) else {}
    anos = [f"{a}: {fmt(sup[a], 2)} ha" for a in sorted(k for k in sup if _RE_ANO.fullmatch(k))
            if _finito(sup[a]) and sup[a] > 0]
    return (f"O CAR {res['codigo_car']} consta da lista do MMA/INPE (consulta de {quando}"
            f"{'; processamento de ' + proc if proc else ''}): {supressao_txt}"
            f"{' (' + '; '.join(anos) + ')' if anos else ''}. Confira no painel do INPE e anexe a consulta, ou um "
            "documento de regularidade aceito (MCR 2-9-18). ")


def _com_lista_mma(s, car, f):
    """10.1: a consulta à lista do MMA/INPE muda a triagem só quando o imóvel consta e o código é o do ponto (ou o
    ponto não tem um CAR só)."""
    quando = _data_texto(f.get("consultado_em")) or "data não registrada"
    consultado = f["consultado_em"] if isinstance(f.get("consultado_em"), str) else None
    res = f.get("resultado")
    if not (isinstance(res, dict) and res.get("situacao") == "ok" and isinstance(res.get("codigo_car"), str) and
            isinstance(res.get("consta"), bool)):
        falha = isinstance(res, dict) and res.get("situacao") == "falha"
        motivo = (_texto(res.get("motivo")) if falha else "") or "consulta ilegível"
        s["lista_mma"] = {"situacao": "falha", "motivo": motivo, "consultado_em": consultado}
        s["nota"] += f" A consulta à lista do MMA/INPE de {quando} falhou ({motivo}): refaça a consulta."
        return s
    codigo = res["codigo_car"]
    if car is not None and car.get("codigo") != codigo:
        s["lista_mma"] = {"situacao": "outro_car", "codigo_car": codigo, "consultado_em": consultado}
        s["nota"] += f" A consulta à lista do MMA/INPE de {quando} é de outro CAR ({codigo}) e não foi usada."
        return s
    s["lista_mma"] = {"situacao": "ok", "codigo_car": codigo, "consta": res["consta"],
                      "total_ha": res["total_ha"] if _finito(res.get("total_ha")) else None,
                      "processado_em": res["processado_em"] if isinstance(res.get("processado_em"), str) else None,
                      "consultado_em": consultado}
    if res["consta"]:
        s["estado"] = "INDICIO_REVISAR"
        s["nota"] = _nota_consta(res, quando) + s["nota"]
    else:
        s["nota"] += (f" Lista do MMA/INPE consultada em {quando}: o CAR {codigo} não consta. Até 18/12/2026, a lista "
                      "só trazia imóveis acima de 15 módulos fiscais, e não constar não prova que não houve supressão.")
    return s


# -------------------------------------------------------------- 10.2 NASA POWER --
PARAMETROS_POWER = ["T2M_MAX_AVG", "T2M_MIN_AVG", "T2MDEW", "WS2M", "ALLSKY_SFC_SW_DWN", "PS", "PRECTOTCORR"]
_CAMPOS_POWER = ["tmax", "tmin", "tdew", "u2", "rs", "ps", "chuva_mm_dia"]
DIAS_MES = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
PRIMEIRO_ANO_POWER = 1984
AVISO_POWER = ("Reanálise da NASA POWER, com células de cerca de 50 km e sem a correção pelas estações do INMET: não é "
               "medição no imóvel.")
_ERRO_AJUSTE = "tabela das estações do INMET: use dados/ajuste_et0.json"
_ERRO_ANOS_POWER = "anos da série: use de 1 a 30 anos completos, de 1984 até o ano passado"
_ERRO_CLIMA = "clima mensal: use a saída de climaPower (situação ok, 12 meses)"


def url_power_mensal(lat, lon, ano_ini, ano_fim, hoje):
    """Clima mensal da NASA POWER (comunidade AG) para a ET0 e a chuva (10.2)."""
    la, lo = _coordenadas(lat, lon)
    _data_iso(hoje, "data de hoje")
    if not _inteiro_exato(ano_ini) or not _inteiro_exato(ano_fim):
        raise ValueError(_ERRO_ANOS_POWER)
    if not PRIMEIRO_ANO_POWER <= ano_ini <= ano_fim <= int(hoje[:4]) - 1 or ano_fim - ano_ini >= 30:
        raise ValueError(_ERRO_ANOS_POWER)
    parametros = urllib.parse.quote(",".join(PARAMETROS_POWER), safe=_URI_SEGURO)
    return (f"{URL_POWER_MENSAL}?parameters={parametros}&community=AG&longitude={lo}&latitude={la}"
            f"&start={int(ano_ini)}&end={int(ano_fim)}&format=JSON")


def _ano_de(t):
    return int(t[:4]) if isinstance(t, str) and _RE_ANO.fullmatch(t[:4]) else None


def _mes_power(series, anos, mes, vazio):
    """Médias de um mês nos anos em que os sete parâmetros têm valor, ou None."""
    somas, n = [0.0] * len(series), 0
    for ano in anos:
        valores = [s.get(f"{ano}{mes:02d}") for s in series]
        if all(_finito(v) and v != vazio for v in valores):
            for i, v in enumerate(valores):
                somas[i] += v
            n += 1
    if n == 0:
        return None
    m = {"mes": mes, "anos": n}
    for i, campo in enumerate(_CAMPOS_POWER):
        m[campo] = somas[i] / n
    m["chuva_mm"] = m["chuva_mm_dia"] * DIAS_MES[mes - 1]
    return m


def clima_power(resposta):
    """Médias mensais da NASA POWER nos anos em que os sete parâmetros têm valor (10.2)."""
    props = resposta.get("properties") if isinstance(resposta, dict) else None
    param = props.get("parameter") if isinstance(props, dict) else None
    if not isinstance(param, dict):
        return {"situacao": "falha", "motivo": "resposta da POWER inválida"}
    series = [param.get(p) for p in PARAMETROS_POWER]
    if any(not isinstance(s, dict) for s in series):
        return {"situacao": "falha", "motivo": "resposta da POWER sem os parâmetros pedidos"}
    cab = resposta["header"] if isinstance(resposta.get("header"), dict) else {}
    vazio = cab["fill_value"] if _finito(cab.get("fill_value")) else -999
    anos = sorted({int(m.group(1)) for m in (_RE_ANO_MES.fullmatch(k) for k in series[0]) if m})
    geo = resposta["geometry"] if isinstance(resposta.get("geometry"), dict) else {}
    coord = geo["coordinates"] if isinstance(geo.get("coordinates"), list) else []

    def coordenada(i):
        return coord[i] if len(coord) > i and _finito(coord[i]) else None
    return {"situacao": "ok", "lat": coordenada(1), "lon": coordenada(0), "altitude_m": coordenada(2),
            "inicio": _ano_de(cab.get("start")), "fim": _ano_de(cab.get("end")),
            "meses": [_mes_power(series, anos, mes, vazio) for mes in range(1, 13)]}


def _grande_circulo(lat1, lon1, lat2, lon2, raio):
    """Distância de grande círculo (haversine), em km."""
    r = math.pi / 180
    a, b = math.sin((lat2 - lat1) * r / 2), math.sin((lon2 - lon1) * r / 2)
    return 2 * raio * math.asin(math.sqrt(a * a + math.cos(lat1 * r) * math.cos(lat2 * r) * b * b))


def _mes_das_estacoes(perto, i, q):
    """Vento, umidade mínima e fator do mês i: média das estações mais próximas com dado naquele mês, com peso
    1/(d + d0)^expoente, ou None quando nem a mais próxima está dentro da distância máxima. perto vem em ordem de
    distância."""
    v = [e for e in perto if e["fator"][i] is not None][:q["vizinhas"]]
    if not v or v[0]["distancia_km"] > q["distancia_maxima_km"]:
        return None
    pesos = []
    for e in v:
        w = 1.0
        for _ in range(q["expoente"]):
            w /= e["distancia_km"] + q["d0_km"]
        pesos.append(w)
    total = _somar(pesos)
    for e, w in zip(v, pesos):
        e["peso"] += w / total
        e["meses"] += 1
    r = {k: _somar([w * e[k][i] for e, w in zip(v, pesos)]) / total for k in ("fator", "u2", "rhmin")}
    return {"mes": i + 1, **r, "estacoes": len(v), "distancia_km": v[0]["distancia_km"]}


def ajuste_inmet(lat, lon, tab):
    """C6a (docs/AGUA_SOLO_ESPEC.md): o que as estações do INMET mais próximas do ponto corrigem na ET0 da POWER, mês a
    mês. tab = dados/ajuste_et0.json."""
    _latitude(lat)
    _longitude(lon)
    if not isinstance(tab, dict) or not isinstance(tab.get("metodo"), dict) or not (
            isinstance(tab.get("estacoes"), list) and tab["estacoes"]):
        raise ValueError(_ERRO_AJUSTE)
    q, txt = tab["metodo"], tab["textos"]
    perto = [{"codigo": e[0], "nome": e[1], "uf": e[2], "fator": e[7], "u2": e[8], "rhmin": e[9], "peso": 0.0,
              "distancia_km": _grande_circulo(lat, lon, e[3], e[4], q["raio_terra_km"]), "meses": 0}
             for e in tab["estacoes"]]
    perto.sort(key=lambda e: (e["distancia_km"], e["codigo"]))
    meses = [_mes_das_estacoes(perto, i, q) for i in range(12)]
    n = sum(m is not None for m in meses)
    usadas = [{"codigo": e["codigo"], "nome": e["nome"], "uf": e["uf"], "distancia_km": e["distancia_km"],
               "peso": e["peso"] / n, "meses": e["meses"]} for e in perto if e["meses"] > 0]
    regiao = next(r for r, v in tab["validacao"]["regioes"].items() if usadas[0]["uf"] in v["ufs"]) if n else None
    if n == 12:
        situacao, aviso = "ok", txt["corrigida"]
    elif n:
        situacao, aviso = "parcial", txt["corrigida"] + " " + txt["parcial"]
    else:
        situacao, aviso = "sem_estacao", txt["sem_estacao"]
    return {"situacao": situacao, "aviso": aviso, "versao": tab["versao"], "anos": list(tab["anos"]),
            "regiao": regiao, "meses": meses, "estacoes": usadas}


def _tmedia_mes(m):
    if isinstance(m, dict) and _finito(m.get("tmax")) and _finito(m.get("tmin")):
        return (m["tmax"] + m["tmin"]) / 2
    return None


def _et0_do_mes(meses, i, lat, altitude, aj):
    """ET0 do mês i (0 a 11) no dia 15, com o G dos meses vizinhos: Eq. 6 com o vento das estações, vezes o fator do mês
    (aj), ou só com a POWER, que sai sempre em et0_nasa. Um mês que o FAO-56 recusa sai com ET0 nula."""
    m, alertas, et0, nasa = meses[i], [], None, None
    t_ant, t = _tmedia_mes(meses[i - 1]), _tmedia_mes(m)
    if t_ant is None:
        g = 0
        alertas.append("G = 0: falta o mês anterior.")
    elif t is None:
        g = None
    else:
        g = g_mensal(t_ant, t, _tmedia_mes(meses[(i + 1) % 12]))
    clima = {"tmax": m.get("tmax"), "tmin": m.get("tmin"), "tdew": m.get("tdew"), "u2": m.get("u2"), "rs": m.get("rs"),
             "lat": lat, "dia_ano": DIAS_15[i], "altitude": altitude, "pressao_kpa": m.get("ps"), "g": g}
    try:
        r = et0_fao56(clima)
        nasa = et0 = r["et0"]
        if aj:
            r = et0_fao56({**clima, "u2": aj["u2"]})
            et0 = r["et0"] * aj["fator"]
        alertas += r["alertas"]
    except ValueError as erro:
        alertas.append(str(erro))
    vento = m["u2"] if _finito(m.get("u2")) else None
    return {"mes": i + 1, "et0_mm_dia": et0, "et0_mm": None if et0 is None else et0 * DIAS_MES[i],
            "et0_nasa_mm_dia": nasa, "et0_nasa_mm": None if nasa is None else nasa * DIAS_MES[i],
            "fator": aj["fator"] if aj else None, "u2": aj["u2"] if aj else vento, "u2_nasa": vento,
            "tmed": t, "tmin": m["tmin"] if _finito(m.get("tmin")) else None,
            "chuva_mm": m["chuva_mm"] if _finito(m.get("chuva_mm")) else None, "alertas": alertas}


def _total_12(valores):
    """Soma dos 12 meses, ou None se faltar algum."""
    return _somar(valores) if all(_finito(v) for v in valores) else None


def et0_mensal(clima, ajuste=None):
    """ET0 de cada mês pela FAO-56 (dia 15), com o clima da NASA POWER, e os totais do ano (10.2). ajuste = saída de
    ajuste_inmet no ponto; sem ele, a ET0 é a da POWER."""
    meses = clima.get("meses") if isinstance(clima, dict) and clima.get("situacao") == "ok" else None
    if not isinstance(meses, list) or len(meses) != 12 or any(m is not None and not isinstance(m, dict)
                                                              for m in meses):
        raise ValueError(_ERRO_CLIMA)
    lat = _latitude(clima.get("lat"))

    def numero(k):
        return clima[k] if _finito(clima.get(k)) else None
    saida = [None if meses[i] is None else
             _et0_do_mes(meses, i, lat, numero("altitude_m"), ajuste["meses"][i] if ajuste else None)
             for i in range(12)]

    def total(k):
        return _total_12([m[k] if m else None for m in saida])
    return {"situacao": "ok", "lat": lat, "lon": numero("lon"), "altitude_m": numero("altitude_m"),
            "inicio": numero("inicio"), "fim": numero("fim"), "meses": saida, "total_et0_mm": total("et0_mm"),
            "total_et0_nasa_mm": total("et0_nasa_mm"), "total_chuva_mm": total("chuva_mm"),
            "aviso": ajuste["aviso"] if ajuste else AVISO_POWER}


# --------------------------------------------------------------- 10.3 SoilGrids --
PROFUNDIDADES_SOILGRIDS = ["0-5cm", "5-15cm", "15-30cm", "30-60cm", "60-100cm", "100-200cm"]
NOTA_SOILGRIDS = ("Estimativa do mapa global SoilGrids (ISRIC, 250 m), não análise de laboratório. A classe de AD do "
                  "ZARC continua vindo da granulometria (seção 4.5).")


def url_soilgrids_agua(lat, lon):
    """Conteúdo de água a 33 e a 1.500 kPa nas seis profundidades do SoilGrids, valor médio (10.3)."""
    la, lo = _coordenadas(lat, lon)
    prof = "".join("&depth=" + p for p in PROFUNDIDADES_SOILGRIDS)
    return f"{URL_SOILGRIDS}?lon={lo}&lat={la}&property=wv0033&property=wv1500{prof}&value=mean"


def _propriedade_soilgrids(camadas, nome):
    """{(topo, base): valor em % do volume} da propriedade, ou None sem d_factor válido. Vale a primeira de cada
    faixa."""
    camada = next((c for c in camadas if isinstance(c, dict) and c.get("name") == nome), None)
    um = camada.get("unit_measure") if camada is not None else None
    fator = um.get("d_factor") if isinstance(um, dict) else None
    if not _finito(fator) or fator <= 0:
        return None
    valores = {}
    for d in camada["depths"] if isinstance(camada.get("depths"), list) else []:
        faixa = d.get("range") if isinstance(d, dict) else None
        topo = faixa.get("top_depth") if isinstance(faixa, dict) else None
        base = faixa.get("bottom_depth") if isinstance(faixa, dict) else None
        if _finito(topo) and _finito(base) and 0 <= topo < base and (topo, base) not in valores:
            v = d.get("values")
            media = v.get("mean") if isinstance(v, dict) else None
            valores[(topo, base)] = media / fator if _finito(media) else None
    return valores


def _somar_camadas(v33, v1500, prof):
    """Camadas até prof (a última cortada), o total em mm e o motivo de não haver total."""
    camadas, motivo, fim = [], None, 0
    for topo, base in sorted(v33):
        if topo >= prof:
            break
        if motivo is None and topo != fim:
            motivo = "as camadas da resposta não são contínuas"
        ate, t33, t1500 = min(base, prof), v33[(topo, base)], v1500.get((topo, base))
        ad = (t33 - t1500) / 10 if t33 is not None and t1500 is not None else None
        if ad is None and motivo is None:
            motivo = f"camada {fmt(topo, 1)}-{fmt(base, 1)} cm sem valor"
        camadas.append({"de": topo, "ate": ate, "espessura_cm": ate - topo, "theta33": t33, "theta1500": t1500,
                        "ad_mm_cm": ad, "ad_mm": None if ad is None else ad * (ate - topo)})
        fim = base
    if motivo is None and fim < prof:
        motivo = f"a resposta não chega a {fmt(prof, 1)} cm"
    return camadas, (_somar(c["ad_mm"] for c in camadas) if motivo is None else None), motivo


def agua_soilgrids(resposta, prof_cm=100):
    """Água disponível (θ33 − θ1500) por camada do SoilGrids até a profundidade pedida (10.3)."""
    prof = 100 if prof_cm is None else prof_cm
    if not _finito(prof) or prof <= 0 or prof > 200:
        raise ValueError("profundidade (cm): use um valor acima de 0 e até 200")
    props = resposta.get("properties") if isinstance(resposta, dict) else None
    lista = props.get("layers") if isinstance(props, dict) else None
    if not isinstance(lista, list):
        return {"situacao": "falha", "motivo": "resposta do SoilGrids inválida"}
    nomes = {c.get("name") for c in lista if isinstance(c, dict)}
    if "wv0033" not in nomes or "wv1500" not in nomes:
        return {"situacao": "falha", "motivo": "resposta do SoilGrids sem wv0033 e wv1500"}
    v33, v1500 = _propriedade_soilgrids(lista, "wv0033"), _propriedade_soilgrids(lista, "wv1500")
    if v33 is None or v1500 is None:
        return {"situacao": "falha", "motivo": "resposta do SoilGrids sem d_factor"}
    camadas, total, motivo = _somar_camadas(v33, v1500, prof)
    return {"situacao": "ok", "prof_cm": prof, "camadas": camadas, "total_mm": total, "motivo": motivo,
            "nota": NOTA_SOILGRIDS}


# --------------------------------------------------------------- 10.4 IBGE, PAM --
VARIAVEIS_PAM = [["8331", "area_plantada_ha"], ["216", "area_colhida_ha"], ["214", "producao_t"],
                 ["112", "rendimento_kg_ha"], ["215", "valor_mil_reais"]]
_CAMPO_PAM = dict((k, v) for k, v in VARIAVEIS_PAM)
SINAIS_IBGE = {"..": "não se aplica", "...": "indisponível", "X": "sigilo"}
NOTA_PAM = ("Médias do município na Produção Agrícola Municipal (IBGE): não são a produtividade do imóvel nem "
            "substituem o histórico do produtor.")
_ERRO_PRODUTOS = "produtos da PAM: use uma lista de 1 a 10 códigos da classificação 782"


def _produto_pam(v):
    if _inteiro_exato(v) and 0 <= v <= 999999:
        return str(int(v))
    if _RE_PRODUTO.fullmatch(_texto(v)):
        return str(int(_texto(v)))
    raise ValueError(_ERRO_PRODUTOS)


def url_pam(cod_ibge, produtos, anos):
    """Área, produção, rendimento e valor dos produtos no município, nos últimos anos da PAM (10.4)."""
    c = _codigo_ibge(cod_ibge)
    if not isinstance(produtos, _LISTA) or not 1 <= len(produtos) <= 10:
        raise ValueError(_ERRO_PRODUTOS)
    codigos = []
    for p in produtos:
        k = _produto_pam(p)
        if k not in codigos:
            codigos.append(k)
    if not _inteiro_exato(anos) or not 1 <= anos <= 10:
        raise ValueError("anos da PAM: informe um número inteiro de 1 a 10")
    variaveis = "|".join(k for k, _ in VARIAVEIS_PAM)
    return f"{URL_PAM}{int(anos)}/variaveis/{variaveis}?localidades=N6[{c}]&classificacao=782[{','.join(codigos)}]"


def _categoria_pam(res):
    """(código, nome) do produto de um resultado, ou None se o resultado não tiver a forma da API."""
    if not isinstance(res, dict) or not isinstance(res.get("classificacoes"), list) or \
            not isinstance(res.get("series"), list):
        return None
    for c in res["classificacoes"]:
        cat = c.get("categoria") if isinstance(c, dict) else None
        if isinstance(cat, dict) and len(cat) == 1:
            codigo, nome = next(iter(cat.items()))
            return codigo, nome if isinstance(nome, str) else codigo
    return None


def _id_variavel(v):
    if isinstance(v, str):
        return _texto(v)
    return str(int(v)) if _inteiro_exato(v) else None


def _series_pam(resposta):
    """(campo, produto, nome, localidade, série) de cada série das variáveis conhecidas, ou None se a estrutura não
    for a da API."""
    if not isinstance(resposta, list):
        return None
    saida = []
    for var in resposta:
        if not isinstance(var, dict) or not isinstance(var.get("resultados"), list):
            return None
        campo = _CAMPO_PAM.get(_id_variavel(var.get("id")))
        for res in var["resultados"]:
            cat = _categoria_pam(res)
            if cat is None or any(not isinstance(s, dict) or not isinstance(s.get("serie"), dict)
                                  for s in res["series"]):
                return None
            saida.extend((campo, cat[0], cat[1], s.get("localidade"), s["serie"]) for s in res["series"] if campo)
    return saida


def _valor_pam(v):
    """(valor, motivo da ausência) de um valor da PAM, com os sinais do IBGE."""
    if _finito(v):
        return v, None
    t = _texto(v)
    if isinstance(v, str) and t == "-":
        return 0, None
    if isinstance(v, str) and t in SINAIS_IBGE:
        return None, SINAIS_IBGE[t]
    if _RE_DECIMAL.fullmatch(t):
        return (float(t) if "." in t else int(t)), None
    return None, "valor não reconhecido"


def _rendimento_pam(valores):
    """Mínimo, média, máximo e CV (desvio padrão amostral) dos anos com rendimento acima de zero."""
    serie = [v["rendimento_kg_ha"] for v in valores.values() if _finito(v["rendimento_kg_ha"]) and
             v["rendimento_kg_ha"] > 0]
    if not serie:
        return None
    n = len(serie)
    media = _somar(serie) / n
    cv = math.sqrt(_somar((x - media) * (x - media) for x in serie) / (n - 1)) / media * 100 if n > 1 else None
    return {"anos": n, "min": min(serie), "media": media, "max": max(serie), "cv_pct": cv}


def ler_pam(resposta):
    """Produção dos produtos no município, ano a ano, com os sinais do IBGE e o resumo do rendimento (10.4)."""
    series = _series_pam(resposta)
    if series is None:
        return {"situacao": "falha", "motivo": "resposta da PAM inválida"}
    loc = series[0][3] if series and isinstance(series[0][3], dict) else {}
    produtos, anos = {}, set()
    for campo, codigo, nome, _, serie in series:
        p = produtos.setdefault(codigo, {"codigo": codigo, "nome": nome, "valores": {}, "ausentes": []})
        for ano in sorted(k for k in serie if _RE_ANO.fullmatch(k)):
            anos.add(ano)
            v, motivo = _valor_pam(serie[ano])
            p["valores"].setdefault(ano, {})[campo] = v
            if motivo:
                p["ausentes"].append({"ano": ano, "variavel": campo,
                                      "simbolo": _texto(serie[ano]) if isinstance(serie[ano], str) else None,
                                      "motivo": motivo})
    lista_anos = sorted(anos)
    saida = []
    for p in produtos.values():
        valores = {a: {c: p["valores"].get(a, {}).get(c) for _, c in VARIAVEIS_PAM} for a in lista_anos}
        sem_colheita = [a for a in lista_anos if _finito(valores[a]["area_plantada_ha"]) and
                        valores[a]["area_plantada_ha"] > 0 and valores[a]["area_colhida_ha"] == 0]
        saida.append({"codigo": p["codigo"], "nome": p["nome"], "valores": valores, "ausentes": p["ausentes"],
                      "rendimento": _rendimento_pam(valores), "anos_sem_colheita": sem_colheita})
    return {"situacao": "ok", "cod_ibge": loc["id"] if isinstance(loc.get("id"), str) else None,
            "municipio": loc["nome"] if isinstance(loc.get("nome"), str) else None, "anos": lista_anos,
            "produtos": saida, "nota": NOTA_PAM}


# ----------------------------------------------------------------- 10.5 BCB, SGS --
SERIES_SGS = {
    "432": {"nome": "Meta Selic definida pelo Copom", "unidade": "% a.a."},
    "433": {"nome": "IPCA, variação mensal", "unidade": "%"},
    "13522": {"nome": "IPCA acumulado em 12 meses", "unidade": "%"},
    "20770": {"nome": "Juros médios do crédito rural a pessoas físicas com taxas reguladas", "unidade": "% a.a."},
}


def _serie_sgs(serie):
    if isinstance(serie, str):
        k = _texto(serie)
    else:
        k = str(int(serie)) if _inteiro_exato(serie) else None
    if k not in SERIES_SGS:
        raise ValueError("série do SGS: use 432, 433, 13522 ou 20770")
    return k


def url_sgs(serie, inicio, fim):
    """Valores de uma série do SGS entre duas datas, no máximo 10 anos (10.5)."""
    k = _serie_sgs(serie)
    _data_iso(inicio, "data inicial")
    _data_iso(fim, "data final")
    if inicio > fim or f"{int(inicio[:4]) + 10}{inicio[4:]}" < fim:
        raise ValueError("período do SGS: a data inicial não pode passar da final, e o intervalo tem no máximo 10 "
                         "anos")
    return f"{URL_SGS}{k}/dados?formato=json&dataInicial={data_br(inicio)}&dataFinal={data_br(fim)}"


def _item_sgs(item):
    """(data ISO, valor) de um item da série, ou None se não se lê."""
    if not isinstance(item, dict):
        return None
    m = _RE_DATA_BR.fullmatch(_texto(item.get("data")))
    iso = f"{m.group(3)}-{m.group(2)}-{m.group(1)}" if m else ""
    v = item.get("valor")
    if isinstance(v, str):
        v = float(_texto(v)) if _RE_DECIMAL.fullmatch(_texto(v)) else None
    elif not _finito(v):
        v = None
    return (iso, v) if data_valida(iso) and v is not None else None


def ler_sgs(resposta, hoje):
    """Série do SGS com as datas em ISO, sem as datas depois de hoje (contadas em futuros), e o último valor (10.5)."""
    _data_iso(hoje, "data de hoje")
    if not isinstance(resposta, list):
        return {"situacao": "falha", "motivo": "resposta do SGS inválida"}
    valores, futuros = [], 0
    for i, item in enumerate(resposta, start=1):
        par = _item_sgs(item)
        if par is None:
            return {"situacao": "falha", "motivo": f"item {i} da série sem data ou valor legível"}
        if par[0] > hoje:
            futuros += 1
        else:
            valores.append({"data": par[0], "valor": par[1]})
    valores.sort(key=lambda x: x["data"])
    return {"situacao": "ok", "valores": valores, "ultimo": valores[-1] if valores else None, "futuros": futuros}
