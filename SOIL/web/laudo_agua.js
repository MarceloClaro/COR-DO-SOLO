/*
 * GeoMaker Solo – seção "Água no solo, evaporação e irrigação" do laudo (docs/AGUA_SOLO_ESPEC.md, 6.2, L1 a L6).
 *
 * Só apresenta o que GeoAgua.avaliar calculou (ctx.agua.resultado) e explica cada número: o que é, como saiu, como se lê e de
 * onde vem (citação autor-data da NBR 10520). Sem cálculo, a seção não some: diz por quê e o que fazer. As únicas contas feitas
 * aqui são de apresentação: razões, somas e a conversão de mm em m³/ha e em L/s por hectare.
 * O relatorio.js passa os formatos e as cores em criar(u) e continua sendo o único dono da diagramação.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.GeoLaudoAgua = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var CARTAO = "cartão “Água no solo e irrigação”", CONSULTA = "consulta “Na coleta”";
  var ENTRADAS = { T2M_MAX: "temperatura máxima", T2M_MIN: "temperatura mínima", T2MDEW: "ponto de orvalho", WS2M: "vento a 2 m",
    ALLSKY_SFC_SW_DWN: "radiação solar" };
  var ROT_FASE = { inicial: "inicial", intermediaria: "intermediária", final: "final" };
  var ROT_FONTE = { imagem: "pela imagem", mapa: "pelo mapa de solos do IBGE", campo: "visto no campo" };
  var ROT_ORIGEM = { laboratorio: "laboratório", argila_medida: "argila do laboratório e silte estimado pela imagem", estimativa: "estimativa pela imagem" };
  var ROT_CAMPO = { ate_50: "rocha a até 50 cm", "50_a_100": "rocha entre 50 e 100 cm", mais_de_100: "mais de 100 cm até a rocha", boa: "drenagem boa",
    moderada: "drenagem moderada", imperfeita: "drenagem imperfeita", ma: "drenagem má" };
  var ROT_ACAO = { irrigar: "irrigar", aguardar: "aguardar", medir: "medir a umidade do solo antes de irrigar", indeterminada: "indeterminada" };
  var ROT_TOLERANCIA = { S: "sensível", MS: "moderadamente sensível", MT: "moderadamente tolerante", T: "tolerante" };
  var GWET = [["GWETTOP", "Superfície (0–5 cm)"], ["GWETROOT", "Zona das raízes (0–100 cm)"], ["GWETPROF", "Perfil até a rocha"]];
  var L_S_HA = 10 / 86.4;   // 1 mm/dia em 1 ha = 10 m³/dia = 0,1157 L/s
  // cores das figuras (paleta validada para daltonismo) e tons neutros
  var AZUL = [0.145, 0.49, 0.878], LARANJA = [0.957, 0.447, 0.188], LARANJA_CLARO = [0.988, 0.85, 0.765], CINZA_LACUNA = [0.88, 0.88, 0.88];
  var GRADE = [0.85, 0.85, 0.85], EIXO = [0.45, 0.43, 0.41], REFERENCIA = [0.25, 0.23, 0.21];

  function calculada(r) { return !!r && (r.situacao === "ok" || r.situacao === "sem_parametro"); }
  /* C6a: alguma estação do INMET corrige a ET0 deste ponto. */
  function corrigida(r) { return r.ajuste.situacao !== "sem_estacao"; }

  function criar(u) {
    var fmt = u.fmt, pct = u.pct, dia = u.dataDia, NA = u.NA, ND = u.ND;

    /* 1053,3 -> "1.053": milhares com ponto, como nas tabelas do IBGE. */
    function milhar(x, casas) {
      var p = fmt(x, casas || 0).split(",");
      p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
      return p.join(",");
    }
    function entre(a, b, casas) {
      var x = milhar(a, casas), y = milhar(b, casas);
      return x === y ? x : x + " a " + y;
    }
    function listar(v) { return v.length < 2 ? v.join("") : v.slice(0, -1).join(", ") + " e " + v[v.length - 1]; }
    function decimais(x) { return Math.abs(10 * x - Math.round(10 * x)) < 1e-9 ? 1 : 2; }
    /* Profundidade com as casas que a fonte dá: 0,6 e 0,45. */
    function metros(x) { return fmt(x, decimais(x)); }
    /* As duas zonas só se separam quando o sequeiro alcança mais fundo que a irrigação. */
    function zonasIguais(r) { return !!r.irrigacao_zona && r.irrigacao_zona.zr === r.sequeiro.zr; }
    function minuscula(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
    function mes(n) { return u.MESES[n - 1]; }
    function nomeCultura(r) { return minuscula(r.entrada.cultura); }   // nome comum no meio da frase
    function plural(n, um, varios) { return n + " " + (n === 1 ? um : varios); }

    // ------------------------------------------------------------------ sem cálculo --
    /* L2: por que não houve cálculo e o que fazer; null quando houve. */
    function semCalculo(ctx, temPonto) {
      var r = ctx.agua ? ctx.agua.resultado : null;
      if (!temPonto) {
        return { motivo: "a análise está sem coordenadas, e a chuva, o vento e a radiação do balanço são consultados pelo ponto.",
          fazer: "Registre a posição pelo GNSS do aparelho ou digite as coordenadas, faça a " + CONSULTA + " e aprove a revisão." };
      }
      if (calculada(r)) return null;
      if (!r) {
        return { motivo: "a água no solo não foi calculada antes desta emissão.",
          fazer: "Abra o " + CARTAO + ", confira os dados e emita o laudo de novo." };
      }
      if (r.situacao === "sem_produto") {
        return { motivo: "não há revisão aprovada com a série diária da NASA POWER, de onde saem a chuva, a temperatura, a umidade do ar, " +
          "o vento e a radiação do balanço.", fazer: r.motivo };
      }
      if (r.situacao === "entrada_invalida") {
        return { motivo: "um dado informado não passou na conferência: " + r.motivo + ".",
          fazer: "Corrija o dado no " + CARTAO + " e emita o laudo de novo." };
      }
      if (r.situacao === "bloqueado") {
        return { motivo: "a auditoria automática bloqueou a série: " + r.motivo,
          fazer: "Refaça a " + CONSULTA + ". Se o bloqueio se repetir, exporte a auditoria e compare o ponto, o período e as unidades " +
            "com a página da NASA POWER." };
      }
      return { motivo: r.motivo, fazer: "Com internet, refaça a " + CONSULTA + " e aprove a nova revisão. O laudo não preenche a falta com " +
        "médias nem com dados de outro ponto." };
    }

    // --------------------------------------------------- estações do INMET (C6a) --
    function daNasa(r) { return "da NASA POWER" + (corrigida(r) ? " e as estações do INMET" : ""); }
    function citarClima(r, cit) { return corrigida(r) ? cit.c("claro", "inmet", "nasa_power") : cit.c("claro", "nasa_power"); }
    /* De onde veio o vento da série: todos os dias, uma parte deles ou nenhum com as estações. */
    function origemVento(r) {
      var n = r.et0.dias_corrigidos;
      return !n ? "na NASA POWER" : n === r.et0.com_et0 ? "nas estações do INMET" : "com as estações do INMET em " + n + " de " + r.et0.com_et0 + " dias";
    }
    /* Erro medido da ET0 do mês na região do ponto, sem e com a correção: { nome, sem, com }. */
    function erroDaRegiao(r) { return u.dados().ajuste_et0.validacao.regioes[r.ajuste.regiao]; }
    function distancia(km) { return km < 1 ? "a menos de 1 km" : "a " + fmt(km, 0) + " km"; }

    // -------------------------------------------------------------- fatores do local --
    function textoClasses(r) {
      return (r.entrada.classes || []).map(function (k) { return k.codigo + " (" + (ROT_FONTE[k.fonte] || k.fonte) + ")"; });
    }
    function alertaDe(r, tema) { return r.alertas.filter(function (a) { return a.tema === tema; })[0] || null; }
    function sistemaDe(r) { return r.entrada.sistema && r.plano ? r.plano.brutos[0] : null; }

    function linhasFatores(r) {
      var e = r.entrada, t = r.ad.textura, c = r.clima, k = r.kc, z = r.irrigacao_zona, L = [], ag = r.salinidade.agua, classes = textoClasses(r);
      var bio = alertaDe(r, "bioma"), rel = alertaDe(r, "relevo"), f = r.et0.frac_rad_media, sis = sistemaDe(r);
      var visto = e.campo ? [e.campo.profundidade, e.campo.drenagem].filter(Boolean).map(function (x) { return ROT_CAMPO[x]; }) : [];
      L.push(["Solo", "Textura " + minuscula(r.textura.sbcs) + ": " + fmt(10 * t.areia, 0) + " g/kg de areia, " + fmt(10 * t.silte, 0) + " de silte e " +
        fmt(10 * t.argila, 0) + " de argila (" + ROT_ORIGEM[r.ad.origem] + ")" +
        (classes.length ? "; classes consideradas: " + listar(classes) : ""),
      "Fixa a água disponível (AD de " + fmt(r.ad.ad, 2) + " mm/cm)" + (!z ? "" : z.p_fixo === null ? ", a fração de esgotamento (fator " + fmt(z.fator, 2) + " da textura)" :
        ", a fração de esgotamento (p de " + fmt(z.p_fixo, 2) + ")") + " e a evaporação do solo exposto (TEW de " + entre(r.evaporacao.tew[0], r.evaporacao.tew[1], 0) + " mm)"]);
      if (visto.length) L.push(["Visto no campo", listar(visto), "Vale no lugar do que é típico da classe para a profundidade das raízes e para os alertas"]);
      L.push(["Bioma", e.bioma || "não identificado", !e.bioma ? "Sem bioma, a aptidão climática da cultura não entra nos cruzamentos" :
        bio ? bio.texto : "A aptidão climática de " + nomeCultura(r) + " no bioma não é baixa nem inapta: sem alerta"]);
      L.push(["Clima", "Chuva de " + milhar(c.chuva_anual) + " mm/ano e ET0 de " + milhar(c.et0_anual) + " mm/ano nas normais; razão de " + fmt(c.razao, 2) +
        (c.oficial ? "; município " + (c.oficial.semiarido ? "no" : "fora do") + " Semiárido oficial" : ""),
      "Dá a ET0 de cada dia, o déficit de cada mês e a parte da lixiviação que a chuva faz"]);
      L.push(["Radiação solar", "Rs/Rso média de " + fmt(r.et0.rs_rso_media, 2) + "; o termo de radiação responde por " + pct(f) + " da ET0",
        "É a energia que evapora a água: o resto da ET0 (" + pct(f === null ? null : 1 - f) + ") vem do vento e do ar seco"]);
      L.push(["Vento", fmt(r.et0.u2_media, 1) + " m/s " + origemVento(r) + (r.et0.dias_corrigidos ? "; a NASA POWER dá " + fmt(r.et0.nasa.u2_media, 1) + " m/s" : ""),
        r.et0.dias_corrigidos ? "Com o vento e o fator das estações, a ET0 média foi de " + fmt(r.et0.nasa.et0_media, 1) + " para " + fmt(r.et0.et0_media, 1) + " mm/dia; o vento também entra no Kc" :
          "Entra na ET0 e no Kc; nenhuma estação corrigiu os dias desta série"]);
      L.push(["Cultura", e.cultura + (k ? ", fase " + ROT_FASE[k.fase] + ": Kc de " + fmt(k.kc, 2) + " (" + fmt(k.kc_tab, 2) + " na Tabela " + r.referencia.tabela_kc +
        (k.ajustado ? ", ajustado ao vento e à umidade do ar" : "") + ")" + (r.referencia.condicao ? "; condição da tabela: " + r.referencia.condicao : "") : ", sem linha nas tabelas da FAO"),
      k ? "O Kc converte a ET0 na água que a cultura usa; a Zr e o p dizem quanto do solo ela explora antes de sofrer" :
        "Sem Kc, Zr e p, não há balanço, manejo nem plano desta cultura"]);
      L.push(["Água de irrigação", ag.ecw === null && ag.ras === null ? "não informada" :
        (ag.ecw === null ? "CE não informada" : "CE de " + fmt(ag.ecw, 1) + " dS/m") + (ag.ras === null ? "; RAS não informada" : "; RAS de " + fmt(ag.ras, 1)),
      ag.ecw === null ? "Sem a CE, a lixiviação ficou em zero: meça a CE e a RAS antes de decidir" :
        "Define a fração de lixiviação" + (r.plano && r.plano.lr ? " (" + pct(r.plano.lr, 1) + ")" : "") + " e as classes de risco de sais e de sódio"]);
      L.push(["Relevo", e.relevo || "não informado", rel ? rel.texto : "O escoamento superficial foi considerado zero"]);
      if (r.plano) {
        L.push(["Sistema de irrigação", sis ? sis.nome + ", eficiência de " + pct(sis.eficiencia) : "não escolhido: comparação dos " + r.plano.brutos.length + " da ANA",
          "Converte a lâmina líquida na lâmina bruta que sai da bomba"]);
      }
      return L.map(function (x) { return [{ t: x[0], negrito: true }, x[1], x[2]]; });
    }

    // ------------------------------------------------------------- 1: ET0 da série --
    function textoLacunas(e) {
      var dias = e.serie.filter(function (x) { return x.et0 === null; });
      if (!dias.length) return "nenhum dia sem ET0";
      var porMotivo = {}, ordem = [];
      dias.forEach(function (x) {
        var m = String(x.motivo || "sem dado").replace(/[A-Z][A-Z0-9_]{3,}/g, function (k) { return ENTRADAS[k] || k; });
        if (!porMotivo[m]) { porMotivo[m] = []; ordem.push(m); }
        porMotivo[m].push(dia(x.data));
      });
      return ordem.map(function (m) {
        var v = porMotivo[m];
        return "sem ET0 em " + (v.length > 8 ? v.slice(0, 8).join(", ") + " e mais " + (v.length - 8) + " dias" : listar(v)) + " (" + m + ")";
      }).join("; ");
    }

    function blocoEt0(d, r, cit) {
      var e = r.et0, s = e.serie, f = e.frac_rad_media, c = r.clima, semi = c.hipotese_fao29, tipica = "", n = e.nasa, ok = e.dias_corrigidos > 0;
      d.subsecao("Condições meteorológicas e ET0 da série");
      d.paragrafo("A evapotranspiração de referência (ET0) é a água que um gramado baixo e bem suprido perderia para o ar em cada dia. Ela mede a " +
        "demanda do clima e não depende do solo nem da cultura. Foi calculada pela equação de Penman-Monteith da FAO (Eq. 6 da edição de 1998 do Boletim 56) " + cit.c("fao56") +
        ", com a temperatura, o ponto de orvalho" + (ok ? "" : ", o vento a 2 m") + " e a radiação solar de cada dia na célula da NASA POWER que contém o ponto " + cit.c("nasa_power") +
        (ok ? " e com o vento das estações automáticas do INMET " + cit.c("inmet") + ", pela correção descrita adiante" : "") +
        ". O dia em que a NASA não tem algum dado fica sem ET0: nenhuma lacuna foi preenchida.");
      if (semi !== null) {
        tipica = " Como referência, " + cit.n("pereira2025") + " dão, para os trópicos " + (semi ? "áridos e semiáridos, de 4 a 6 mm/dia com média de 20 °C e de 6 a 8 mm/dia" :
          "úmidos e subúmidos, de 3 a 5 mm/dia com média de 20 °C e de 5 a 7 mm/dia") + " acima de 30 °C" +
          (e.et0_media > (semi ? 8 : 7) ? "; a média da série passa dessa faixa." : ".");
      }
      d.paragrafo("A ET0 média da série foi de " + fmt(e.et0_media, 1) + " mm/dia, com máxima de " + fmt(e.et0_max, 1) + " mm/dia." + tipica +
        (e.et0_total > 0 && e.chuva_total !== null ? " A chuva do período somou " + fmt(e.chuva_total, 1) + " mm, ou " + pct(e.chuva_total / e.et0_total, 1) +
          " da ET0 acumulada." : "") +
        (f !== null ? " O termo de radiação respondeu por " + pct(f) + " da ET0, e o do vento e do ar seco, por " + pct(1 - f) + "." : "") +
        (e.rs_rso_media !== null ? " A radiação que chegou foi " + pct(e.rs_rso_media) + " da de um céu limpo; essa razão vai de cerca de 0,33, com nuvens densas, a 1, sem nuvens." : ""));
      d.pares([
        ["Período da série", dia(s[0].data) + " a " + dia(s[s.length - 1].data) + " (" + e.dias + " dias, até a véspera da coleta)"],
        ["Dias com ET0", e.com_et0 + " de " + e.dias + " dias; " + textoLacunas(e)],
        ["ET0 acumulada", milhar(e.et0_total) + " mm nos dias com dado"],
        ["ET0 média e máxima", fmt(e.et0_media, 2) + " mm/dia; " + fmt(e.et0_max, 2) + " mm/dia"],
        ok ? ["ET0 só com a NASA POWER", fmt(n.et0_media, 2) + " mm/dia em média; máxima de " + fmt(n.et0_max, 2) + " mm/dia"] : null,
        ["Chuva acumulada", fmt(e.chuva_total, 1) + " mm em " + plural(e.chuva_dias, "dia", "dias") + " com dado"],
        ["Vento médio a 2 m", fmt(e.u2_media, 1) + " m/s " + origemVento(r) + (ok ? "; " + fmt(n.u2_media, 1) + " m/s na NASA POWER" : "")],
        ["Umidade relativa mínima média", fmt(e.rhmin_media, 0) + "% " + (ok ? origemVento(r) + "; " + fmt(n.rhmin_media, 0) + "% na NASA POWER" : "") + (ok ? " (Eq. 6.17)" :
          "(Eq. 6.17, pelo ponto de orvalho e pela temperatura máxima)")],
        ["Radiação relativa (Rs/Rso)", fmt(e.rs_rso_media, 2)],
        r.etc ? ["ETc de " + nomeCultura(r) + " (Kc × ET0)", milhar(r.etc.total) + " mm; média de " + fmt(r.etc.media, 1) + " mm/dia"] : null
      ], { titulo: "Demanda do clima na série diária usada no balanço", fonte: "calculado pelo aplicativo com a série " + daNasa(r) + " " + citarClima(r, cit) + ".",
        notas: ["a ET0 é uma estimativa, e não uma medição no imóvel."] });
      blocoCorrecao(d, r, cit);
    }

    /* C6a: por que a ET0 da NASA é corrigida, com que estações, quanto muda em cada mês e com que erro; e o que se sabe da chuva dela. */
    function blocoCorrecao(d, r, cit) {
      var tab = u.dados().ajuste_et0, V = tab.validacao, q = tab.metodo, a = r.ajuste, e = r.et0, n = e.nasa;
      if (corrigida(r)) {
        d.subsubsecao("Correção da ET0 pelas estações do INMET");
        d.paragrafo("A NASA POWER junta satélites e um modelo da atmosfera em células de cerca de 50 km, e o vento é o que ela mais erra. Em 21 estações, " + cit.n("rosa2023") +
          " acharam no vento a maior diferença, com a NASA acima da medida nos climas secos e quentes (BSh e BWh) e nos subtropicais (Cfa e Cfb). Em ar seco, vento a mais na equação dá ET0 a mais. " +
          "O Boletim 56 relata o mesmo em outros dados de grade: nos Estados Unidos, a ET0 de verão passou em 10 a 30% a de 100 estações agrícolas. Ele também dá o remédio: comparar com " +
          "estações de dados completos e usar a razão entre as duas contas como fator de correção, mês a mês " + cit.c("pereira2025") + ".");
        d.paragrafo("O aplicativo faz essa correção no ponto da coleta. Em cada mês, usa as " + q.vizinhas + " estações automáticas mais próximas com dado naquele mês e dá mais peso às mais perto: 1/(d + " +
          q.d0_km + ")², com a distância d em km. Da média delas saem o vento a 2 m, a umidade relativa mínima e um fator. O vento das estações entra na Eq. 6 no lugar do da NASA. O fator multiplica o " +
          "resultado e corrige o que sobra das outras entradas. A temperatura, o orvalho e a radiação de cada dia continuam os da NASA.");
        d.paragrafo(textoEfeito(r));
        tabelaEstacoes(d, r, cit);
        tabelaMeses(d, r, cit);
        blocoErro(d, r, V, cit);
      } else d.paragrafo(a.aviso);
      d.paragrafo(tab.textos.chuva + " Esses números vêm da comparação com as estações automáticas e com as normais de 1991 a 2020 " + cit.c("inmet") + ".");
    }
    /* O que a correção mudou nesta série e os meses que ficaram sem ela. */
    function textoEfeito(r) {
      var a = r.ajuste, e = r.et0, n = e.nasa, perto = a.estacoes[0], dif = e.et0_media / n.et0_media - 1;
      var faltam = a.meses.map(function (m, i) { return m === null ? mes(i + 1) : null; }).filter(function (x) { return x !== null; });
      var t = "A estação mais próxima é a de " + perto.nome + " (" + perto.uf + "), " + distancia(perto.distancia_km) + ". ";
      if (!e.dias_corrigidos) t += "Nenhum dia da série caiu em mês com estação: a série ficou com a ET0 da NASA, e a correção vale para os outros meses do plano.";
      else {
        t += "Na série, o vento médio passou de " + fmt(n.u2_media, 1) + " para " + fmt(e.u2_media, 1) + " m/s, e a ET0 média, de " + fmt(n.et0_media, 1) + " para " + fmt(e.et0_media, 1) + " mm/dia" +
          (Math.abs(dif) < 0.01 ? ": quase o mesmo valor." : ", " + pct(Math.abs(dif)) + (dif < 0 ? " a menos: sem a correção, o laudo mandaria irrigar mais do que o clima pede." :
            " a mais: sem a correção, o laudo mandaria irrigar menos do que o clima pede."));
      }
      if (!faltam.length) return t;
      return t + " Em " + listar(faltam) + " não há estação com dado a até " + u.dados().ajuste_et0.metodo.distancia_maxima_km + " km: " +
        (faltam.length === 1 ? "esse mês ficou" : "esses meses ficaram") + " com a ET0 da NASA.";
    }
    function tabelaEstacoes(d, r, cit) {
      d.tabela([{ t: "Estação (UF)", w: 0.4 }, { t: "Código", w: 0.14, a: "c" }, { t: "Distância (km)", w: 0.17, a: "d" }, { t: "Peso médio", w: 0.15, a: "d" }, { t: "Meses", w: 0.14, a: "d" }],
        r.ajuste.estacoes.map(function (x) { return [{ t: x.nome + " (" + x.uf + ")", negrito: true }, x.codigo, fmt(x.distancia_km, 0), pct(x.peso, 1), String(x.meses)]; }),
        { titulo: "Estações automáticas do INMET que corrigem a ET0 deste ponto", tam: 9, fonte: "dados históricos do INMET de " + r.ajuste.anos[0] + " a " + r.ajuste.anos[1] + " " + cit.c("inmet") + ".",
          notas: ["os pesos somam 100%; meses: em quantos dos doze a estação entrou na média."] });
    }
    function tabelaMeses(d, r, cit) {
      var a = r.ajuste, parcial = a.situacao === "parcial";
      d.tabela([{ t: "Mês", w: 0.1 }, { t: "ET0 da NASA (mm/dia)", w: 0.16, a: "d" }, { t: "Vento da NASA (m/s)", w: 0.15, a: "d" }, { t: "Vento das estações (m/s)", w: 0.17, a: "d" },
        { t: "Fator", w: 0.1, a: "d" }, { t: "ET0 corrigida (mm/dia)", w: 0.17, a: "d" }, { t: "URmín (%)", w: 0.15, a: "d" }],
      r.clima.meses.map(function (m, i) {
        var k = a.meses[i];
        return [u.MESES_ABNT[i], fmt(m.et0_nasa_mm_dia, 1), fmt(m.u2_nasa, 1), k ? fmt(k.u2, 1) : NA, k ? fmt(k.fator, 2) : NA, { t: fmt(m.et0_mm_dia, 1), negrito: true }, k ? fmt(k.rhmin, 0) : NA];
      }), { titulo: "Correção da ET0 em cada mês, com o clima médio de " + r.clima.anos[0] + " a " + r.clima.anos[1], tam: 9,
        fonte: "calculado pelo aplicativo com os dados " + daNasa(r) + " " + citarClima(r, cit) + ".",
        notas: ["vento a 2 m de altura; URmín: umidade relativa mínima média medida nas estações, usada no Kc." + (parcial ? " Sinal convencional: .. não se aplica, por falta de estação no mês." : "")] });
    }
    /* O erro medido com cada estação fora da própria conta: país, região do ponto, ano e estações que não entraram nos fatores. */
    function blocoErro(d, r, V, cit) {
      var reg = erroDaRegiao(r), anos = r.ajuste.anos, conv = V.convencionais.periodo;
      function linha(nome, x) {
        return [{ t: nome, negrito: true }, milhar(x.com.n), fmt(x.sem.vies_pct, 1), fmt(x.com.vies_pct, 1), fmt(x.sem.mediano_pct, 1), fmt(x.com.mediano_pct, 1)];
      }
      d.paragrafo("Para saber quanto essa conta erra, cada estação ficou fora da própria média, e a ET0 estimada para o lugar dela foi comparada com a calculada com o que ela mediu, de " + anos[0] + " a " + anos[1] +
        ". Duas conferências usaram dados que não entraram nos fatores: o ano de " + V.ano_seguinte.ano + " e as normais das estações convencionais. Na Tabela " + (d.contagem.Tabela + 1) +
        ", o viés é a diferença média: positivo, a conta dá ET0 a mais. O erro típico é a mediana dos erros, sem o sinal: metade dos meses erra menos do que isso.");
      d.tabela([{ t: "Comparação", w: 0.34 }, { t: "Meses", w: 0.1, a: "d" }, { t: "Viés sem a correção (%)", w: 0.14, a: "d" }, { t: "Viés com a correção (%)", w: 0.14, a: "d" },
        { t: "Erro típico sem (%)", w: 0.14, a: "d" }, { t: "Erro típico com (%)", w: 0.14, a: "d" }],
      [linha("País, " + V.mes.estacoes + " estações", V.mes), linha(reg.nome + ", a região deste ponto", reg), linha(V.ano_seguinte.ano + ", ano fora dos fatores", V.ano_seguinte),
        linha("Convencionais, " + conv[0] + " a " + conv[1], V.convencionais)],
      { titulo: "Erro da ET0 média do mês, sem e com a correção pelas estações", tam: 9, fonte: "calculado pelo projeto do aplicativo com os dados da NASA POWER e as estações do INMET " + citarClima(r, cit) + "." });
      d.paragrafo("Na região deste ponto, nove em cada dez meses erraram até " + fmt(reg.com.p90_pct, 1) + "%. Um dia isolado erra mais (erro típico de " + fmt(V.dia.com.mediano_pct, 1) +
        "%) do que a média de sete dias (" + fmt(V.semana.com.mediano_pct, 1) + "%), e a decisão de irrigar usa a média dos últimos sete dias com dado. As estações ficam em terreno sem irrigação: sobre uma " +
        "área irrigada o ar é mais frio e úmido, e a ET0 real pode ser menor do que a deste laudo na época seca " + cit.c("pereira2025") + ".");
    }

    // ------------------------------------------------------------ 2: água disponível --
    var ROT_RESTRICAO = { horizontes_coesos: "horizontes coesos", pedregosidade: "pedregosidade", encharcamento: "encharcamento", plintita: "plintita",
      sodicidade: "sodicidade", argila_expansiva: "argila expansiva", raso: "solo raso", "pouco profundo": "rocha entre 50 e 100 cm",
      "drenagem ma": "drenagem má" };
    /* C3: a profundidade de cada fonte, a regra que escolhe a de cada zona e o que o solo deste ponto limita. */
    function textoZr(r, cit) {
      var z = r.zr, f = z.fontes, res = z.restricoes || [], fontes = [], oficial = typeof f.zarc === "number", pesquisa = typeof f.pesquisa === "number";
      if (z.origem === "informada") return "A profundidade efetiva das raízes (Zr) foi a informada no aplicativo, de " + metros(z.zr_irrigacao) + " m, nas duas zonas.";
      if (oficial) fontes.push(metros(f.zarc) + " m no Zoneamento Agrícola de Risco Climático do Ministério da Agricultura (Portaria nº " + f.portaria + ") " + cit.c("zarc"));
      if (pesquisa) fontes.push(metros(f.pesquisa) + " m em pesquisa de campo " + cit.c(f.fonte));
      if (f.fao) {
        fontes.push((f.fao[0] === f.fao[1] ? metros(f.fao[0]) : "de " + metros(f.fao[0]) + " a " + metros(f.fao[1])) + " m na Tabela " + (f.fao_edicao ? "22 da edição de " + f.fao_edicao + " do Boletim 56 " +
          cit.c("fao56") : r.referencia.tabela_kc + " do Boletim 56 " + cit.c("pereira2025")));
      }
      var t = "A profundidade efetiva das raízes (Zr) é a camada de onde a planta tira quase toda a água. Para " + nomeCultura(r) + ", " + (fontes.length > 1 ? "as fontes dão " : "a fonte dá ") + listar(fontes) + ". ";
      if (!r.irrigacao_zona) return t;
      var regra = oficial ? "a do zoneamento" : pesquisa ? "a da pesquisa" : "a maior", iguais = z.tabela[0] === z.tabela[1];
      t += (fontes.length > 1 ? "Para irrigar vale a menor delas, " : "Para irrigar vale a menor, ") + metros(z.tabela[0]) + " m, porque a água que passa das raízes mais ativas se perde; ";
      t += iguais ? (oficial ? "a do zoneamento é a mesma e vale para a lavoura sem irrigação." : "sem portaria do zoneamento, também na lavoura sem irrigação.") :
        "na lavoura sem irrigação, " + regra + ", " + metros(z.tabela[1]) + " m.";
      if (!res.length) return t;
      // o mesmo impedimento em duas fontes sai uma vez, com as duas entre parênteses
      var ordem = [], fontesDe = {};
      res.forEach(function (x) {
        if (!fontesDe[x.motivo]) { fontesDe[x.motivo] = []; ordem.push(x.motivo); }
        fontesDe[x.motivo].push((x.codigo ? x.codigo + ", " : "") + (ROT_FONTE[x.fonte] || x.fonte));
      });
      var motivos = listar(ordem.map(function (m) { return (ROT_RESTRICAO[m] || m) + " (" + fontesDe[m].join(", e ") + ")"; }));
      if (z.zr_irrigacao === z.tabela[0] && z.zr_sequeiro === z.tabela[1]) return t + " Neste ponto há " + motivos + ", o que não muda essa profundidade.";
      return t + " Neste ponto, a zona " + (z.zr_irrigacao === z.tabela[0] ? "de sequeiro" : "das raízes") + " ficou em " + metros(z.zr_sequeiro) + " m por causa de " + motivos + ".";
    }
    /* C4: de onde vem o p e o que o consumo recente fez com ele. */
    function textoP(r, cit) {
      var z = r.irrigacao_zona, dec = z.decisao, tabela = "Tabela " + r.referencia.tabela_p;
      if (z.p_fixo !== null) {
        return "No arroz em solo aerado, o Boletim 56 põe o limite em 90% da água da capacidade de campo (" + tabela + "); com a água que esta textura retém (Tabela 7.5), o p fica em " + fmt(z.p_fixo, 2) + " " +
          cit.c("pereira2025") + ".";
      }
      return "O p de " + nomeCultura(r) + " é de " + fmt(z.p_tab, 2) + " na " + tabela + " e diminui quando o ar pede mais água: " + (dec.p_ref !== null ? "com a ETc recente de " + fmt(dec.etc_ref, 1) +
        " mm/dia, ficou em " + fmt(dec.p_ref, 2) + " " : "o ajuste segue a ETc de cada dia ") + cit.c("pereira2025") + ".";
    }

    function blocoAguaDisponivel(d, r, cit) {
      var a = r.ad, zi = r.irrigacao_zona, zs = r.sequeiro, dec = zi ? zi.decisao : null;
      d.subsecao("Água disponível no solo");
      d.paragrafo("Entre a capacidade de campo e o ponto de murcha está a água que a planta consegue tirar do solo. A textura deste solo é " + minuscula(r.textura.sbcs) +
        " na nomenclatura brasileira " + cit.c("santos2015") + ", “" + r.textura.usda + "” no triângulo do USDA " + cit.c("usda2017") +
        ". Pela equação da Instrução Normativa SPA/MAPA nº 1/2022, a mesma do Zoneamento Agrícola de Risco Climático, a água disponível (AD) é de " +
        fmt(a.ad, 2) + " mm/cm de solo " + cit.c("mapa2022") + (a.origem === "laboratorio" ? ", calculada com a granulometria do laboratório." :
        "; " + (a.origem === "argila_medida" ? "só a argila foi medida" : "a granulometria foi estimada pela imagem") + ", e a faixa provável vai de " + entre(a.faixa[0], a.faixa[1], 2) +
        " mm/cm. A análise granulométrica " + (a.origem === "argila_medida" ? "completa " : "") + "do laboratório estreita essa faixa."));
      if (a.aviso) d.paragrafo(a.aviso);
      if (r.zr) d.paragrafo(textoZr(r, cit));
      if (!zi) {
        d.paragrafo(r.zr ? "No arroz irrigado por inundação, o esgotamento é contado a partir do solo saturado, e não da capacidade de campo: as zonas de água disponível " +
          "não se aplicam." : "Sem a linha da cultura nas tabelas da FAO, não há profundidade de raízes: a água disponível fica por centímetro de solo.");
        return;
      }
      var iguais = zonasIguais(r);
      d.paragrafo("Multiplicando a AD pela Zr, a zona " + (iguais ? "das raízes guarda " + fmt(zi.taw, 0) + " mm de água disponível total (TAW), com ou sem irrigação." :
        "para a irrigação guarda " + fmt(zi.taw, 0) + " mm de água disponível total (TAW) e a de sequeiro, " + fmt(zs.taw, 0) + " mm.") +
        " Só uma parte dela, a água facilmente disponível (RAW = p × TAW), sai sem que a planta reduza a transpiração. " + textoP(r, cit));
      var colunas = [{ t: "Zona de raízes", w: 0.26 }, { t: "Zr (m)", w: 0.11, a: "d" }, { t: "TAW (mm)", w: 0.13, a: "d" }, { t: "Faixa da TAW (mm)", w: 0.2, a: "d" },
        { t: "p", w: 0.1, a: "d" }, { t: "RAW (mm)", w: 0.2, a: "d" }];
      function linha(nome, z) {
        return [{ t: nome, negrito: true }, metros(z.zr), fmt(z.taw, 0), entre(z.taw_faixa[0], z.taw_faixa[1], 0), dec && dec.p_ref !== null ? fmt(dec.p_ref, 2) : ND,
          dec && dec.p_ref !== null ? fmt(dec.p_ref * z.taw, 1) : ND];
      }
      d.tabela(colunas, iguais ? [linha("Irrigada e de sequeiro", zi)] : [linha("Para a irrigação", zi), linha("De sequeiro", zs)], { titulo: "Água disponível nas zonas de raízes de " + nomeCultura(r),
        fonte: "calculado pelo aplicativo " + cit.c("claro") + " com a AD da IN SPA/MAPA nº 1/2022, a Zr das fontes citadas e a Tabela " + r.referencia.tabela_p + " do Boletim 56.",
        notas: ["p e RAW na ETc média dos últimos 7 dias da série com dado; TAW = 100 × AD × Zr, com a AD em mm/cm e a Zr em m." + (zi.p_fixo !== null ? "" :
          " O p da tabela supõe irrigações espaçadas, como as de superfície: em sistema de rega frequente, ele pode ser menor.")] });
    }

    // ------------------------------------------------------------------- 3: balanço --
    /* Linha quebrada com tracejado contínuo: o padrão segue o comprimento, e não recomeça em cada dia. */
    function tracejada(doc, pts, liga, desliga, op) {
      var resta = liga, ligado = true;
      for (var i = 1; i < pts.length; i++) {
        var a = pts[i - 1], b = pts[i], c = Math.sqrt(Math.pow(b[0] - a[0], 2) + Math.pow(b[1] - a[1], 2)), feito = 0;
        while (feito < c) {
          var passo = Math.min(resta, c - feito), t0 = feito / c, t1 = (feito + passo) / c;
          if (ligado) doc.linha(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, op);
          feito += passo;
          resta -= passo;
          if (resta < 1e-9) { ligado = !ligado; resta = ligado ? liga : desliga; }
        }
      }
    }

    /* Figura com dois painéis de mesmo eixo de datas: chuva em cima e depleção embaixo (0 no alto = solo cheio). */
    function figuraBalanco(d, doc, r, cit) {
      var z = r.irrigacao_zona, dias = z.dias, n = dias.length, taw = z.taw;
      var hAlto = 5, hChuva = 44, vao = 12, hDr = 168, hEixo = 14, hLegenda = 26, MARGEM = 40;
      var chuvaMax = Math.max.apply(null, dias.map(function (x) { return x.chuva || 0; }));
      var tetoChuva = [5, 10, 20, 40, 60, 80, 100, 150, 200, 300, 500].filter(function (t) { return t >= chuvaMax; })[0] || Math.ceil(chuvaMax / 100) * 100;
      d.figura("Balanço hídrico na zona de manejo da irrigação (Zr de " + metros(z.zr) + " m): faixa provável da depleção (Dr), RAW e chuva diária, de " +
        dia(dias[0].data) + " a " + dia(dias[n - 1].data), hAlto + hChuva + vao + hDr + hEixo + hLegenda, function (x, topo, w) {
        var y = topo + hAlto, px = x + MARGEM, pw = w - MARGEM - 4, passo = pw / n, y2 = y + hChuva + vao;
        function X(i) { return px + (i + 0.5) * passo; }
        function Y(v) { return y2 + hDr * v / taw; }
        // dias sem ET0: faixa cinza nos dois painéis
        dias.forEach(function (k, i) {
          if (k.et0 === null) doc.retangulo(px + i * passo, y, passo, hChuva + vao + hDr, { preencher: CINZA_LACUNA });
        });
        // painel da chuva
        [0, 0.5, 1].forEach(function (q) {
          var yq = y + hChuva * (1 - q);
          doc.linha(px, yq, px + pw, yq, { cor: q ? GRADE : EIXO, espessura: 0.5 });
          doc.texto(px - 4, yq + 2.5, fmt(tetoChuva * q, tetoChuva * q % 1 ? 1 : 0), { tam: 7, alinhar: "direita", cor: EIXO });
        });
        dias.forEach(function (k, i) {
          if (!k.chuva) return;
          var h = hChuva * k.chuva / tetoChuva, lb = Math.min(passo * 0.75, 12);
          doc.retangulo(X(i) - lb / 2, y + hChuva - h, lb, h, { preencher: AZUL });
        });
        // painel da depleção: 0 no alto (capacidade de campo) e TAW embaixo (ponto de murcha)
        [0, 0.25, 0.5, 0.75, 1].forEach(function (q) {
          var yq = Y(taw * q);
          doc.linha(px, yq, px + pw, yq, { cor: q === 1 ? EIXO : GRADE, espessura: 0.5 });
          doc.texto(px - 4, yq + 2.5, fmt(taw * q, 0), { tam: 7, alinhar: "direita", cor: EIXO });
        });
        var cima = dias.map(function (k, i) { return [X(i), Y(k.lo)]; }), baixo = dias.map(function (k, i) { return [X(i), Y(k.hi)]; });
        doc.caminho([cima.concat(baixo.slice().reverse())], { preencher: LARANJA_CLARO });
        [cima, baixo].forEach(function (linha) {
          for (var i = 1; i < linha.length; i++) doc.linha(linha[i - 1][0], linha[i - 1][1], linha[i][0], linha[i][1], { cor: LARANJA, espessura: 1.4 });
        });
        var trecho = [];
        dias.concat([{ raw: null }]).forEach(function (k, i) {
          if (k.raw !== null) { trecho.push([X(i), Y(k.raw)]); return; }
          tracejada(doc, trecho, 5, 2.5, { cor: REFERENCIA, espessura: 1.2 });
          trecho = [];
        });
        // eixo das datas: o dia 1º de cada mês e as pontas
        var yd = y2 + hDr + 10, ocupado = [];
        dias.forEach(function (k, i) {
          var ponta = i === 0 || i === n - 1, primeiro = k.data.slice(8) === "01";
          if (!ponta && !primeiro) return;
          if (primeiro) doc.linha(px + i * passo, y, px + i * passo, y2 + hDr, { cor: GRADE, espessura: 0.5 });
          var rotulo = k.data.slice(8) + "/" + k.data.slice(5, 7), lr = doc.largura(rotulo, 7), xr = Math.min(Math.max(X(i), px + lr / 2), px + pw - lr / 2);
          if (ocupado.some(function (o) { return Math.abs(o - xr) < lr + 4; })) return;
          ocupado.push(xr);
          doc.texto(xr, yd, rotulo, { tam: 7, alinhar: "centro", cor: EIXO });
        });
        // legenda: o nome ao lado da marca, na cor do texto
        var xl = px, yl = y2 + hDr + hEixo + 12;
        function item(marca, larguraMarca, rotulo) {
          var wt = doc.largura(rotulo, 8);
          if (xl + larguraMarca + 4 + wt > x + w) { xl = px; yl += 11; }
          marca(xl, yl);
          doc.texto(xl + larguraMarca + 4, yl, rotulo, { tam: 8 });
          xl += larguraMarca + 4 + wt + 14;
        }
        item(function (a, b) { doc.retangulo(a, b - 6.5, 9, 7, { preencher: AZUL }); }, 9, "Chuva (mm/dia)");
        item(function (a, b) {
          doc.retangulo(a, b - 6.5, 14, 7, { preencher: LARANJA_CLARO });
          doc.linha(a, b - 6.5, a + 14, b - 6.5, { cor: LARANJA, espessura: 1.4 });
          doc.linha(a, b + 0.5, a + 14, b + 0.5, { cor: LARANJA, espessura: 1.4 });
        }, 14, "Faixa provável de Dr (mm)");
        item(function (a, b) { doc.linha(a, b - 3, a + 14, b - 3, { cor: REFERENCIA, espessura: 1.2, tracejado: [5, 2.5] }); }, 14, "RAW");
        item(function (a, b) { doc.linha(a, b - 3, a + 14, b - 3, { cor: EIXO, espessura: 0.8 }); }, 14, "TAW");
        item(function (a, b) { doc.retangulo(a, b - 6.5, 9, 7, { preencher: CINZA_LACUNA }); }, 9, "Sem ET0");
        return yl + 5 - topo;
      }, { fonte: "calculado pelo aplicativo com a série " + daNasa(r) + " " + citarClima(r, cit) + ".",
        notas: ["Dr de 0 mm (no alto) é o solo na capacidade de campo; Dr igual à TAW, de " + fmt(taw, 0) + " mm (embaixo), é o ponto de murcha. Abaixo da linha da RAW, a cultura " +
          "já transpira menos do que poderia."] });
    }

    function textoFaixa(z, total) {
      if (z.primeiro_convergido === null) {
        return "Como a umidade inicial não foi medida, o balanço parte de todos os estados possíveis, do solo cheio ao ponto de murcha, e a faixa não se fechou nesta série: " +
          "só uma medição da umidade do solo reduz a dúvida.";
      }
      return "Como a umidade inicial não foi medida, o balanço parte de todos os estados possíveis, do solo cheio ao ponto de murcha. Com o passar dos dias as pontas se " +
        "aproximam: a faixa ficou mais estreita que 5% da TAW pela primeira vez em " + dia(z.primeiro_convergido) + " e assim permaneceu ou voltou a ficar em " + z.convergidos + " dos " +
        total + " dias. Faixa estreita no fim da série quer dizer que o resultado já não depende da umidade inicial.";
    }

    function blocoBalanco(d, doc, r, cit) {
      var z = r.irrigacao_zona, s = r.sequeiro, arroz = alertaDe(r, "arroz"), fim = r.et0.serie[r.et0.serie.length - 1].data;
      d.subsecao("Balanço hídrico");
      if (!z) {
        d.paragrafo(arroz ? arroz.texto + " A ETc média da série foi de " + fmt(r.etc.media, 1) + " mm/dia (" + milhar(r.etc.total) + " mm em " + r.etc.com_etc +
          " dias): é a água que a lâmina de inundação precisa repor, além da percolação do tabuleiro." :
          "Sem Kc, Zr e p da cultura, o balanço de água nas raízes não foi calculado. A ET0 da subseção anterior e a evaporação do solo exposto, adiante, não dependem dela.");
        return;
      }
      d.paragrafo("O balanço soma, dia a dia, a chuva que entra e a água que a cultura retira da zona de raízes (Eq. 8.7 do Boletim 56). O resultado é a depleção (Dr): quanto falta " +
        "para o solo voltar à capacidade de campo. Ela fica sempre entre 0 e a TAW. Quando a Dr passa da RAW, o coeficiente Ks (Eq. 8.6) reduz a transpiração, e a " +
        "produção começa a cair. A chuva entra no começo do dia, sem escoamento e sem ascensão capilar " + cit.c("pereira2025") + ".");
      d.paragrafo(textoFaixa(z, r.et0.dias) + " Quem medir a umidade pode trocar a faixa por um valor, pela Eq. 8.8.");
      figuraBalanco(d, doc, r, cit);
      var dec = z.decisao, corAcao = dec.acao === "irrigar" ? u.VERMELHO : dec.acao === "aguardar" ? u.VERDE : u.AMBAR, iguais = zonasIguais(r);
      var acao = { t: dec.acao === "medir" ? "medir" : ROT_ACAO[dec.acao], negrito: true, cor: corAcao };
      function linha(nome, zona, acao) {
        var f = zona.final;
        return [{ t: nome, negrito: true }, entre(f.lo, f.hi, 1), dec.p_ref !== null ? fmt(dec.p_ref * zona.taw, 1) : ND, fmt(zona.taw, 1),
          pct(f.lo / zona.taw) === pct(f.hi / zona.taw) ? pct(f.hi / zona.taw) : pct(f.lo / zona.taw) + " a " + pct(f.hi / zona.taw), acao];
      }
      d.tabela([{ t: "Zona de raízes", w: 0.21 }, { t: "Dr (mm)", w: 0.19, a: "d" }, { t: "RAW (mm)", w: 0.13, a: "d" }, { t: "TAW (mm)", w: 0.13, a: "d" },
        { t: "Dr/TAW", w: 0.15, a: "d" }, { t: "Decisão", w: 0.19, a: "c" }],
      iguais ? [linha("Irrigada e de sequeiro", z, acao)] : [linha("Para a irrigação", z, acao), linha("De sequeiro", s, NA)],
      { titulo: "Estado da água no solo no dia anterior à coleta (" + dia(fim) + ") e decisão",
        fonte: "calculado pelo aplicativo " + cit.c("claro") + ".",
        notas: [iguais ? "estado calculado só com a chuva, sem nenhuma irrigação no período." :
          "estado calculado só com a chuva, sem nenhuma irrigação no período. Sinal convencional: .. não se aplica (a decisão de irrigar usa só a zona para a irrigação)."] });
      d.paragrafo(textoDecisao(r));
      if (s.final.lo / s.taw >= 0.9) {
        d.paragrafo((iguais ? "A" : "Na zona de sequeiro, a") + " depleção chegou a " + entre(100 * s.final.lo / s.taw, 100 * s.final.hi / s.taw, 0) + "% da água disponível: sem irrigação, uma lavoura na fase " +
          ROT_FASE[r.kc.fase] + " estaria praticamente no ponto de murcha.");
      }
    }

    function textoDecisao(r) {
      var z = r.irrigacao_zona, x = z.decisao, t = x.texto;
      if (x.acao === "irrigar") {
        return t + " A depleção provável é de " + entre(x.dr[0], x.dr[1], 1) + " mm e a RAW, de " + fmt(x.raw_ref, 1) + " mm. A lâmina líquida que leva o solo de volta à capacidade de campo é " +
          "de " + entre(x.lamina[0], x.lamina[1], 1) + " mm, ou " + entre(10 * x.lamina[0], 10 * x.lamina[1], 0) + " m³/ha. O que passar disso, fora a fração que lava os sais, percola abaixo das raízes e é desperdício.";
      }
      if (x.acao === "aguardar") {
        return t + " A depleção provável é de " + entre(x.dr[0], x.dr[1], 1) + " mm, abaixo da RAW de " + fmt(x.raw_ref, 1) + " mm. " + (x.dias ? "Sem chuva e com a ETc recente de " +
          fmt(x.etc_ref, 1) + " mm/dia, a RAW se esgota em " + entre(x.dias[0], x.dias[1], 1) + " dias." : "") + " Irrigar agora desperdiçaria água e levaria nutrientes para baixo das raízes.";
      }
      if (x.acao === "medir") {
        return t + " A depleção provável vai de " + entre(x.dr[0], x.dr[1], 1) + " mm e cruza a RAW de " + fmt(x.raw_ref, 1) + " mm: a série não basta para decidir.";
      }
      return t;
    }

    // -------------------------------------------------------------------- 4: manejo --
    function linhasSistemas(lista, anual) {
      return lista.map(function (s) {
        var L = [s.metodo, { t: s.nome, negrito: true }, pct(s.eficiencia), s.total_bruto === null ? ND : milhar(s.total_bruto), s.perda === null ? ND : milhar(s.perda)];
        if (anual) L.push(s.m3_ha === null ? ND : milhar(s.m3_ha));
        return L;
      });
    }
    function extremosDe(lista) {
      var v = lista.filter(function (s) { return s.total_bruto !== null; }).slice().sort(function (a, b) { return a.total_bruto - b.total_bruto; });
      return v.length > 1 ? [v[0], v[v.length - 1]] : null;
    }
    /* A parcela da lâmina que lava os sais da zona de raízes, ou por que ela ficou em zero. */
    function textoLixiviacao(m, cit) {
      if (m.nota_lr) return "A primeira seria a lixiviação dos sais, que ficou em zero: " + minuscula(m.nota_lr) + " ";
      return "A primeira é a lixiviação: a água de irrigação tem sais, e " + pct(m.lr, 1) + " da lâmina precisam atravessar as raízes para levá-los embora (Eq. 9 do Boletim 29), o que " +
        "eleva o total para " + milhar(m.total_lr, 1) + " mm (Eq. 7) " + cit.c("fao29") + ". ";
    }

    function blocoManejo(d, r, cit) {
      var m = r.manejo;
      d.subsecao("Manejo da irrigação");
      if (!m) {
        d.paragrafo(alertaDe(r, "arroz") ? "A lâmina de inundação do arroz é mantida, e não reposta por turnos: a simulação de manejo por depleção não se aplica." :
          "Sem Kc, Zr e p da cultura, não há simulação de manejo.");
        return;
      }
      if (m.situacao !== "ok") {
        d.paragrafo("A série não tem sete dias seguidos com ET0 e chuva: a simulação do manejo não foi feita, porque pular dias daria uma lâmina errada.");
        return;
      }
      d.paragrafo("Para mostrar como a irrigação se comportaria neste clima, o aplicativo simulou o manejo pelo balanço no trecho mais recente com ET0 e chuva em todos os dias, de " +
        dia(m.inicio) + " a " + dia(m.fim) + " (" + m.dias + " dias). O solo parte da capacidade de campo; quando a depleção alcança a RAW, a irrigação repõe exatamente o que falta. " +
        (m.n ? "Resultado: " + plural(m.n, "irrigação", "irrigações") + " de " + fmt(m.lamina_media, 1) + " mm em média" +
          (m.intervalo_medio !== null ? ", uma a cada " + fmt(m.intervalo_medio, 1) + " dias" : "") + ", num total líquido de " + milhar(m.total_liquido, 1) + " mm, " :
          "Resultado: nenhuma irrigação necessária no trecho, ") + (m.percolacao > 0.05 ? "com " + fmt(m.percolacao, 1) + " mm de percolação vindos da chuva." : "sem percolação.") +
        " É esse o manejo sem desperdício: a água aplicada fica toda ao alcance das raízes.");
      if (!m.n) return;
      var ex = extremosDe(m.sistemas);
      d.paragrafo("Sobre o total líquido entram duas parcelas. " + textoLixiviacao(m, cit) + "A segunda é a perda do próprio sistema de irrigação, pela eficiência de referência " + cit.c("ana_atlas") + "." +
        (ex ? " Entre " + minuscula(ex[0].nome) + " e " + minuscula(ex[1].nome) + ", a diferença no período é de " + milhar(ex[1].total_bruto - ex[0].total_bruto) + " mm, ou " +
          milhar(10 * (ex[1].total_bruto - ex[0].total_bruto)) + " m³/ha: é o que se economiza só pela escolha do sistema." : ""));
      d.tabela([{ t: "Método", w: 0.17 }, { t: "Sistema", w: 0.33 }, { t: "Eficiência", w: 0.14, a: "d" }, { t: "Lâmina bruta (mm)", w: 0.19, a: "d" }, { t: "Perda (mm)", w: 0.17, a: "d" }],
        linhasSistemas(m.sistemas, false), { titulo: "Lâmina bruta por sistema de irrigação, de " + dia(m.inicio) + " a " + dia(m.fim), tam: 9,
          fonte: "calculado pelo aplicativo com as eficiências de referência da ANA " + cit.c("ana_atlas", "claro") + ".",
          notas: ["lâmina bruta = total com lixiviação ÷ eficiência; 1 mm equivale a 10 m³/ha. A eficiência é de referência: a do seu sistema depende do projeto e da manutenção."] });
    }

    // ---------------------------------------------------- 5: evaporação e reanálise --
    function blocoEvaporacao(d, r, cit) {
      var v = r.evaporacao, a = r.reanalise, em = a.emenda, c = r.concordancia;
      d.subsecao("Evaporação e reanálise");
      d.paragrafo("A evaporação do solo exposto mede o que a terra nua perde pelos primeiros " + fmt(100 * v.ze_m, 0) + " cm, sem planta nenhuma. Nesta textura" +
        (v.calculada ? "" : " (“" + v.linha + "” na Tabela 7.5 do Boletim 56)") + ", a camada perde de " + entre(v.rew[0], v.rew[1], 0) + " mm na velocidade que o ar pede (REW) e, depois disso, cada vez mais devagar, até o " +
        "máximo de " + entre(v.tew[0], v.tew[1], 0) + " mm (TEW)" + (v.calculada ? "" : " " + cit.c("pereira2025")) + ". No período, a perda foi de " + entre(v.total[0], v.total[1], 0) + " mm e, nos últimos sete dias, de " +
        entre(v.ultimos7[0], v.ultimos7[1], 1) + " mm. Os dois limites valem para toda a faixa da textura e para qualquer umidade no início da série." +
        (v.final.lo / v.tew_medio >= 0.9 ? " A superfície já secou e quase não evapora; a perda volta a subir depois da próxima chuva ou irrigação." : ""));
      if (v.calculada) d.paragrafo(textoTexturaCalculada(r, cit));
      d.nota("Cálculo pelas Eq. 7.3 a 7.10 do Boletim 56, com Kcb de " + fmt(v.kcb, 2) + ", Kc máximo de " + fmt(v.kc_max, 1) + " e fração exposta e molhada de " + fmt(v.few, 0) + ".");
      var tr = a.trechos;
      d.paragrafo("A umidade do solo da NASA POWER vem de reanálise: um modelo da atmosfera e da superfície corrigido por observações, e não uma medição no talhão. " +
        (em.tipo === "emenda" ? "A série emenda duas reanálises, a MERRA-2 até " + dia(tr[0].fim) + " e a GEOS-IT a partir de " + dia(em.data) + ", com um salto de " + fmt(em.delta, 2) +
          " na umidade sem chuva que o explique. Por isso os trechos são lidos separados e nunca somados " :
          em.tipo === "unico" ? "Toda a série vem de uma só reanálise, a " + em.rotulo + " " :
            "A série traz a MERRA-2 e a GEOS-IT, mas o dia da emenda não pôde ser identificado: os totais por trecho não foram calculados ") + cit.c("bosilovich2016") + ".");
      d.tabela([{ t: "Camada", w: 0.34 }, { t: "Variável", w: 0.2 }, { t: "Último valor", w: 0.15, a: "d" }, { t: "Data", w: 0.16, a: "c" }, { t: "Média de 7 dias", w: 0.15, a: "d" }],
        GWET.map(function (g) {
          var x = a.gwet[g[0]];
          return [{ t: g[1], negrito: true }, g[0], fmt(x.ultimo, 2), x.data ? dia(x.data) : ND, fmt(x.media7, 2)];
        }), { titulo: "Umidade do solo na reanálise (0 = seco; 1 = saturado)", fonte: "NASA POWER " + cit.c("nasa_power") + ".",
          notas: ["fração da saturação na célula de 0,5° × 0,625°, que mistura solos e usos diferentes."] });
      var oque = "a EVLAND soma transpiração, evaporação do solo, água interceptada e sublimação da vegetação que existe na célula";
      function periodo(x) { return dia(x.inicio) + " a " + dia(x.fim) + " (" + plural(x.dias, "dia", "dias") + ")"; }
      if (tr.length && !r.sequeiro) {
        d.tabela([{ t: "Trecho", w: 0.16 }, { t: "Período", w: 0.44 }, { t: "Total (mm)", w: 0.18, a: "d" }, { t: "Média (mm/dia)", w: 0.22, a: "d" }],
          a.evland.map(function (x) { return [{ t: x.rotulo, negrito: true }, periodo(x), fmt(x.total, 1), fmt(x.media, 2)]; }),
          { titulo: "Evapotranspiração da reanálise (EVLAND) por trecho", fonte: "NASA POWER " + cit.c("nasa_power") + ".", notas: [oque + "."] });
      } else if (tr.length) {
        d.tabela([{ t: "Trecho", w: 0.13 }, { t: "Período", w: 0.36 }, { t: "EVLAND (mm)", w: 0.12, a: "d" }, { t: "Dias comparados", w: 0.14, a: "d" }, { t: "EVLAND nesses dias (mm)", w: 0.13, a: "d" },
          { t: "ETa de sequeiro (mm)", w: 0.12, a: "d" }],
        a.evland.map(function (x) {
          var k = x.comparacao;
          return [{ t: x.rotulo, negrito: true }, periodo(x), fmt(x.total, 1), k ? String(k.dias) : NA,
            k && k.dias ? fmt(k.evland, 1) : NA, k && k.dias ? entre(k.eta_seq[0], k.eta_seq[1], 1) : NA];
        }), { titulo: "Evapotranspiração da reanálise (EVLAND) e ETa calculada para a zona de sequeiro", tam: 9,
          fonte: "NASA POWER " + cit.c("nasa_power") + "; ETa calculada pelo aplicativo " + cit.c("claro") + ".",
          notas: [oque + "; a ETa é a da cultura de referência. " +
            "A comparação usa só os dias em que a faixa do balanço já tinha fechado. Sinal convencional: .. não se aplica."] });
      }
      d.paragrafo("Para saber se o balanço e a reanálise contam a mesma história, o aplicativo calculou a correlação de postos " + cit.c("spearman1904") + ": " +
        textoConcordancia("na zona das raízes", c.raiz) + "; " + textoConcordancia("na superfície", c.superficie) +
        ". O número diz se as duas séries sobem e descem juntas; é " + (c.raiz.nota || c.superficie.nota) + ", porque nenhuma delas foi medida no talhão.");
    }
    /* Franco-argiloarenosa, franco-argilosa e argiloarenosa: a FAO não tabela a retenção, e a conta usa horizontes brasileiros. */
    function textoTexturaCalculada(r, cit) {
      var k = u.dados().agua.retencao[r.textura.retencao.linha].calculada;
      return "Esta textura (“" + r.textura.usda + "” no triângulo do USDA) não está na Tabela 7.5. A REW e a TEW foram calculadas pela Eq. 7.5 de duas formas: com a água retida no ponto de murcha em " + k.n +
        " horizontes brasileiros dessa textura, de " + k.levantamentos + " levantamentos " + cit.c("bdsolos") + ", e com os valores típicos do manual do AquaCrop " + cit.c("raes2026") +
        ". A faixa vai do menor ao maior resultado.";
    }
    function textoConcordancia(onde, x) {
      if (!x.calculada) return onde + ", não calculada (" + x.motivo + ")";
      return onde + ", ρ\u00a0=\u00a0" + fmt(x.rho, 2) + ", com " + x.n + " dias do trecho " + x.trecho.rotulo;
    }

    // ------------------------------------------------------------ 6: plano mensal --
    function textoClima(r, cit) {
      var c = r.clima, t = "Pelas normais, chovem " + milhar(c.chuva_anual) + " mm por ano para uma ET0 de " + milhar(c.et0_anual) + " mm: a chuva cobre " + pct(c.razao) + " da demanda do ar (" +
        c.rotulo_razao + ").";
      if (c.oficial) {
        t += " O município " + (c.oficial.semiarido ? "está" : "não está") + " na delimitação oficial do Semiárido " + cit.c("ibge_semiarido", "sudene2021") + ".";
      } else {
        t += " Sem o código do município, vale o indicador de 800 mm por ano, que não substitui a delimitação oficial " + cit.c("ibge_semiarido", "sudene2021") + ".";
      }
      return t + (c.nota ? " " + c.nota : "");
    }
    function blocoPlano(d, r, cit) {
      var p = r.plano;
      d.subsecao("Planejamento mensal");
      d.paragrafo(textoClima(r, cit));
      if (!p) {
        d.paragrafo(alertaDe(r, "arroz") ? "O plano mensal por depleção não se aplica ao arroz inundado; a lâmina de projeto vem da ETc e da percolação medida no tabuleiro." :
          "Sem as tabelas da cultura, o plano mensal da irrigação não foi calculado.");
        return;
      }
      var anos = p.anos, crit = p.mes_critico ? p.meses[p.mes_critico - 1] : null;
      d.paragrafo("O plano usa as normais de " + anos[0] + " a " + anos[1] + " e trabalha com ano seco: a P80 é a chuva que é igualada ou superada em 80% dos anos, ou seja, em quatro de cada cinco. A " +
        "necessidade do mês é a ETc menos a P80, e a lâmina de cada irrigação é a RAW do mês. O Kc é o da fase " + ROT_FASE[r.kc.fase] + " em todos os meses: o plano dimensiona a água para o caso mais " +
        "exigente, e não um ciclo completo " + cit.c("pereira2025") + ".");
      var T = { et0: 0, etc: 0, ch: 0, p80: 0, ok: true };
      var linhas = p.meses.map(function (m) {
        if (m.et0_mm === null || m.p80 === null || m.chuva_normal === null) T.ok = false;
        T.et0 += m.et0_mm || 0; T.etc += m.etc_mm || 0; T.ch += m.chuva_normal || 0; T.p80 += m.p80 || 0;
        var critico = m.mes === p.mes_critico;
        return [{ t: u.MESES_ABNT[m.mes - 1], negrito: critico }, fmt(m.et0_mm, 0), fmt(m.kc, 2), fmt(m.etc_mm, 0), fmt(m.chuva_normal, 0), fmt(m.p80, 0),
          { t: fmt(m.necessidade, 0), negrito: critico }, m.lamina === null ? NA : fmt(m.lamina, 0), m.intervalo === null ? NA : fmt(m.intervalo, 1)];
      });
      linhas.push([{ t: "Ano", negrito: true }, T.ok ? milhar(T.et0) : ND, NA, T.ok ? milhar(T.etc) : ND, T.ok ? milhar(T.ch) : ND, NA,
        { t: p.total_liquido === null ? ND : milhar(p.total_liquido), negrito: true }, NA, NA]);
      d.tabela([{ t: "Mês", w: 0.09 }, { t: "ET0 (mm)", w: 0.1, a: "d" }, { t: "Kc", w: 0.08, a: "d" }, { t: "ETc (mm)", w: 0.1, a: "d" }, { t: "Chuva normal (mm)", w: 0.13, a: "d" },
        { t: "P80 (mm)", w: 0.1, a: "d" }, { t: "Necessidade (mm)", w: 0.16, a: "d" }, { t: "Lâmina (mm)", w: 0.11, a: "d" }, { t: "Turno (dias)", w: 0.13, a: "d" }], linhas,
      { titulo: "Planejamento mensal da irrigação de " + nomeCultura(r) + " pelas normais de " + anos[0] + " a " + anos[1], tam: 9,
        fonte: "calculado pelo aplicativo com as normais " + daNasa(r) + " " + citarClima(r, cit) + ".",
        notas: ["P80 não se soma entre meses, porque os anos secos de cada mês não são os mesmos; lâmina e turno são líquidos, sem lixiviação e sem perdas. Sinal convencional: .. não se aplica."] });
      if (crit) {
        d.paragrafo("O mês crítico é " + mes(p.mes_critico) + ", com necessidade de " + fmt(crit.necessidade, 0) + " mm (" + fmt(crit.necessidade / DIAS_MES[p.mes_critico - 1], 1) + " mm/dia). É ele que dimensiona a " +
          "captação: a vazão contínua equivale a " + fmt(L_S_HA * crit.necessidade / DIAS_MES[p.mes_critico - 1] / (1 - p.lr), 2) + " L/s por hectare" + (p.lr ? ", já com a lixiviação," : "") +
          " antes das perdas do sistema. " + (p.meses_lixiviacao.length ? "Em " + listar(p.meses_lixiviacao.map(mes)) + " a chuva normal passa da ETc e ajuda a lavar os sais das raízes." :
          "Em nenhum mês a chuva normal passa da ETc: a lavagem dos sais depende da própria irrigação."));
      }
      if (p.total_liquido === null) return;
      var ex = extremosDe(p.brutos);
      d.paragrafo("Somados os doze meses, a necessidade líquida é de " + milhar(p.total_liquido) + " mm" + (p.nota_lr ? ", sem a parcela de lixiviação (" + minuscula(p.nota_lr).replace(/\.$/, "") + ")" :
        " e chega a " + milhar(p.total_lr) + " mm com a lixiviação") + ". A Tabela " + (d.contagem.Tabela + 1) + " traz o volume que " + (ex ? "cada sistema precisa captar: de " + milhar(ex[0].m3_ha) +
        " a " + milhar(ex[1].m3_ha) + " m³/ha por ano." : "o sistema escolhido (" + minuscula(p.brutos[0].nome) + ") precisa captar."));
      d.tabela([{ t: "Método", w: 0.15 }, { t: "Sistema", w: 0.28 }, { t: "Eficiência", w: 0.12, a: "d" }, { t: "Lâmina bruta (mm/ano)", w: 0.17, a: "d" }, { t: "Perda (mm/ano)", w: 0.13, a: "d" },
        { t: "Volume (m³/ha por ano)", w: 0.15, a: "d" }],
      linhasSistemas(p.brutos, true), { titulo: "Volume anual de irrigação por sistema em ano seco, com a cultura o ano todo na fase " + ROT_FASE[r.kc.fase], tam: 9,
        fonte: "calculado pelo aplicativo com as eficiências de referência da ANA " + cit.c("ana_atlas", "claro") + ".",
        notas: ["é um teto de planejamento: a lavoura não fica o ano todo nessa fase. A captação depende da outorga e da disponibilidade do manancial."] });
    }
    var DIAS_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

    // -------------------------------------------------------------- 7: salinidade --
    function corRisco(c) { return c === "nenhuma" || c === "não salino" || c === "não sódico" ? u.VERDE : c === "leve a moderada" || c === "salino" || c === "solódico" ? u.AMBAR : u.VERMELHO; }
    /* "1,7 dS/m; acima disso, perde 12,0% da produção a cada dS/m"; com faixa na fonte, os dois extremos. */
    function textoLimiar(tol) {
      var f = tol.faixa, emFaixa = function (x, casas) { return Array.isArray(x) ? entre(x[0], x[1], casas) : fmt(x, casas); };
      if (!f) return fmt(tol.limiar, 1) + " dS/m; acima disso, perde " + fmt(tol.b, 1) + "% da produção a cada dS/m";
      return emFaixa(f.limiar, 1) + " dS/m; acima disso, perde de " + emFaixa(f.b, 1) + "% da produção a cada dS/m (a conta usa o ponto médio de cada faixa)";
    }
    function blocoSalinidade(d, r, cit) {
      var s = r.salinidade, a = s.agua, tol = s.tolerancia, so = s.solo, L = [];
      d.subsecao("Salinidade e sodicidade");
      d.paragrafo("Toda água de irrigação traz sais. A planta leva a água e deixa os sais no solo; sem lavagem, eles se acumulam até prejudicar a cultura, e o sódio em excesso desfaz os agregados e " +
        "fecha os poros. Dois números da água dizem o risco: a condutividade elétrica (CE), que mede os sais, e a relação de adsorção de sódio (RAS), que mede o sódio diante do cálcio e do " +
        "magnésio. As classes seguem a Tabela 1 do Boletim 29 da FAO " + cit.c("fao29") + ".");
      function risco(nome, valor, classe, leitura) {
        L.push([{ t: nome, negrito: true }, valor, classe ? { t: classe, negrito: true, cor: corRisco(classe) } : { t: "não avaliada", cor: u.CINZA }, leitura]);
      }
      risco("Salinidade da água", a.ecw === null ? "CE não informada" : "CE de " + fmt(a.ecw, 1) + " dS/m", a.salinidade,
        "Restrição ao uso pela dificuldade de a planta absorver água: nenhuma abaixo de 0,7 dS/m e severa acima de 3");
      risco("Infiltração", a.ecw === null || a.ras === null ? "CE e RAS não informadas" : "CE de " + fmt(a.ecw, 1) + " dS/m e RAS de " + fmt(a.ras, 1), a.infiltracao,
        "Risco de o sódio fechar os poros da superfície; piora com água muito pobre em sais");
      risco("Toxicidade do sódio pelas raízes", a.ras === null ? "RAS não informada" : "RAS de " + fmt(a.ras, 1), a.sodio_raizes, "Nenhuma abaixo de 3 e severa acima de 9 na irrigação por superfície");
      risco("Salinidade do solo", so.cees === null ? "CE do extrato não medida" : "CE do extrato de " + fmt(so.cees, 1) + " dS/m", so.salinidade, "Caráter salino de 4 a menos de 7 dS/m e sálico a partir de 7, pelo SiBCS");
      risco("Sodicidade do solo", so.pst === null ? "PST não medida" : "PST de " + fmt(so.pst, 1) + "%", so.sodicidade, "Caráter solódico de 6 a menos de 15% e sódico a partir de 15%, pelo SiBCS");
      d.tabela([{ t: "Risco", w: 0.21 }, { t: "Valor", w: 0.2 }, { t: "Classe", w: 0.17, a: "c" }, { t: "Como se lê", w: 0.42 }], L,
        { tipo: "Quadro", titulo: "Riscos de sais e de sódio na água e no solo", tam: 9, fonte: "classificação pelo aplicativo com os limites de " + cit.n("fao29") + " e de " + cit.n("santos2025") + "." });
      d.paragrafo(a.nota_sodio + (a.folhas ? " " + a.folhas : ""));
      if (s.localizada) d.paragrafo(s.localizada);
      if (tol && tol.limiar !== null && s.ece.usada !== null) {
        d.paragrafo("Pelas Tabelas 8.8 a 8.11 do Boletim 56, o cultivo de " + nomeCultura(r) + " (linha “" + tol.linha + "”) tolera uma CE do extrato de saturação de até " + textoLimiar(tol) +
          " " + cit.c("pereira2025") + ". " + (s.ece.origem === "medida" ? "Com a CE do extrato medida, de " + fmt(s.ece.usada, 1) + " dS/m," :
          "Com a água informada, a CE esperada no extrato é de " + fmt(s.ece.usada, 1) + " dS/m (1,5 vez a da água, Eq. 8.26, com lixiviação de 15 a 20%), e") + " o rendimento potencial é de " +
          fmt(s.rendimento, 1) + "% (Eq. 8.19)" + (s.rendimento >= 100 ? ": os sais não limitam a cultura." : s.rendimento >= 90 ? ": perda pequena, desde que a lixiviação seja feita." :
            ": a perda justifica trocar a água, a cultura ou o manejo."));
      } else if (tol && tol.limiar === null) {
        d.paragrafo("Nas Tabelas 8.8 a 8.11 do Boletim 56, o cultivo de " + nomeCultura(r) + " (linha “" + tol.linha + "”) é " + ROT_TOLERANCIA[tol.classe] + " aos sais, mas as tabelas não trazem o limiar de CE " +
          cit.c("pereira2025") + ": o rendimento potencial e a fração de lixiviação não foram calculados.");
      } else d.paragrafo(tol ? "Sem a CE da água nem a do extrato do solo, o rendimento potencial sob salinidade não foi calculado." : s.nota_tolerancia);
      if (s.lixiviacao) {
        d.paragrafo(s.lixiviacao.viavel ? "Para manter o solo no limite da cultura, " + pct(s.lixiviacao.lr, 1) + " da lâmina precisa percolar (Eq. 9 do Boletim 29). Essa sobra não é desperdício: sem ela, a economia de " +
          "água de hoje vira solo salinizado amanhã. Se o lençol for raso ou a drenagem, ruim, a sobra não sai do perfil, e a drenagem precisa ser resolvida antes " + cit.c("fao29") + "." : s.lixiviacao.texto);
      }
      if (s.medir.length) {
        d.paragrafo("Para fechar esta avaliação, falta medir em laboratório:", { depois: 3 });
        d.alineas(s.medir);
      }
    }

    // --------------------------------------------------- 8: cruzamentos e 9: limites --
    var ROT_TEMA = { arroz: "Arroz inundado", sem_parametro: "Cultura sem parâmetro", encharcamento: "Encharcamento", drenagem: "Drenagem", bioma: "Bioma", relevo: "Relevo", lixiviacao: "Lixiviação",
      argila_expansiva: "Argila expansiva", sodicidade: "Sodicidade", subsidencia: "Subsidência", horizontes_coesos: "Horizontes coesos", plintita: "Plintita", pedregosidade: "Pedregosidade",
      raso: "Solo raso" };
    function blocoCruzamentos(d, r, cit) {
      d.subsecao("Cruzamentos");
      if (!r.alertas.length) {
        d.paragrafo("O bioma, as classes de solo consideradas" + (textoClasses(r).length ? " (" + listar(textoClasses(r)) + ")" : "") + " e o relevo não geraram nenhum alerta para a irrigação de " +
          nomeCultura(r) + ". A análise integrada do solo, adiante, cruza os demais dados.");
        return;
      }
      d.paragrafo("O Quadro " + (d.contagem.Quadro + 1) + " junta o que o bioma, as classes de solo e o relevo mudam na leitura dos números anteriores.");
      d.tabela([{ t: "Tema", w: 0.2 }, { t: "O que muda na irrigação", w: 0.55 }, { t: "De onde vem", w: 0.25 }],
        r.alertas.map(function (a) { return [{ t: ROT_TEMA[a.tema] || a.tema, negrito: true }, a.texto, a.fonte]; }),
        { tipo: "Quadro", titulo: "Alertas do cruzamento entre solo, bioma, relevo e cultura", tam: 9, fonte: "regras do aplicativo " + cit.c("claro") + ", com os atributos das classes de solo." });
    }

    function blocoLimitacoes(d, r, ag, cit) {
      d.subsecao("Limitações");
      d.paragrafo("Os números desta seção são estimativas para planejar e decidir a próxima medição:", { depois: 3 });
      d.alineas(r.limitacoes);
      if (ag.revisao) {
        d.paragrafo("Os dados meteorológicos ficaram congelados na revisão " + ag.revisao.numero + ", aprovada antes da emissão. O resumo SHA-256 das evidências, logo abaixo, muda com qualquer " +
          "alteração nos dados " + cit.c("claro") + ".", { depois: 3 });
        d.nota("Resumo SHA-256 das evidências da revisão " + ag.revisao.numero + ":\n" + ag.revisao.resumo);
      }
    }

    // ----------------------------------------------------------------------- seção --
    function secao(d, doc, ctx, cit, temPonto) {
      d.secao("Água no solo, evaporação e irrigação");
      var falta = semCalculo(ctx, temPonto);
      if (falta) {
        d.paragrafo("A água no solo não foi calculada nesta emissão. Este laudo não estima umidade, evaporação, lâmina de irrigação nem risco de salinização, para não preencher a falta com números sem base.");
        d.paragrafo([{ t: "Motivo: ", negrito: true }, { t: falta.motivo }]);
        d.paragrafo([{ t: "O que fazer: ", negrito: true }, { t: falta.fazer }]);
        return;
      }
      var ag = ctx.agua, r = ag.resultado;
      d.paragrafo("Esta seção junta o solo da amostra, o clima do ponto e a cultura para responder a três perguntas: quanta água o solo guarda, quanta falta agora e com que lâmina irrigar sem " +
        "desperdiçar água nem salinizar o solo. Os cálculos seguem o Boletim 56 da FAO, para a evapotranspiração e o balanço de água " + cit.c("pereira2025") + ", e o Boletim 29, para a qualidade da " +
        "água " + cit.c("fao29") + ", com a série diária da NASA POWER" + (ag.revisao ? " congelada na revisão " + ag.revisao.numero : "") + " " + cit.c("nasa_power") +
        (corrigida(r) ? " e a correção da ET0 pelas estações do INMET " + cit.c("inmet") : "") + ". As tabelas e as equações citadas do Boletim 56 são " +
        "as da segunda edição, revisada em 2025, salvo indicação.");
      if (r.situacao === "sem_parametro") d.paragrafo(r.motivo);
      d.paragrafo("Os números foram recalculados para este ponto: o Quadro " + (d.contagem.Quadro + 1) + " mostra o que cada fator do local muda no resultado.");
      d.tabela([{ t: "Fator", w: 0.21 }, { t: "Neste ponto", w: 0.38 }, { t: "O que muda no cálculo", w: 0.41 }], linhasFatores(r),
        { tipo: "Quadro", titulo: "Fatores do local que ajustam o cálculo da água no solo", tam: 9, fonte: "dados da amostra, do cartão da água no solo" + (corrigida(r) ? ", da NASA POWER e do INMET " :
          " e da NASA POWER ") + citarClima(r, cit) + "." });
      blocoEt0(d, r, cit);
      blocoAguaDisponivel(d, r, cit);
      blocoBalanco(d, doc, r, cit);
      blocoManejo(d, r, cit);
      blocoEvaporacao(d, r, cit);
      blocoPlano(d, r, cit);
      blocoSalinidade(d, r, cit);
      blocoCruzamentos(d, r, cit);
      blocoLimitacoes(d, r, ag, cit);
    }

    // ------------------------------------------------------------- frases do laudo --
    function textoRiscoAgua(r) {
      var a = r.salinidade.agua;
      return a.salinidade === null ? "não avaliada, por falta da CE da água" : a.salinidade === "nenhuma" ? "sem restrição" : "restrição " + a.salinidade;
    }
    function estado(r) {
      var x = r.irrigacao_zona ? r.irrigacao_zona.decisao : null;
      return x && x.raw_ref !== null ? { dr: entre(x.dr[0], x.dr[1], 1), raw: fmt(x.raw_ref, 1), taw: fmt(r.irrigacao_zona.taw, 0), acao: ROT_ACAO[x.acao] } : null;
    }
    /* L3: a frase das considerações finais. */
    function fraseFinal(ctx, temPonto) {
      var falta = semCalculo(ctx, temPonto);
      if (falta) return "A água no solo não foi calculada nesta emissão: " + falta.motivo + " " + falta.fazer;
      var r = ctx.agua.resultado, x = estado(r), cultura = nomeCultura(r);
      return (x ? "Quanto à água, no dia anterior à coleta a zona de raízes de " + cultura + " tinha depleção provável de " + x.dr + " mm, para uma água facilmente disponível de " + x.raw + " mm; a decisão é " +
        x.acao + "." : r.situacao === "sem_parametro" ? "Quanto à água, " + cultura + " não tem parâmetros nas tabelas da FAO: a decisão de irrigar depende da medição da umidade do solo." :
        r.irrigacao_zona ? "Quanto à água, " + minuscula(r.irrigacao_zona.decisao.texto) + " A decisão de irrigar depende da medição da umidade do solo." :
          "Quanto à água, a ETc média de " + cultura + " foi de " + fmt(r.etc.media, 1) + " mm/dia; no cultivo inundado, a decisão de irrigar segue a lâmina do tabuleiro.") +
        " A salinidade da água de irrigação tem " + (r.salinidade.agua.salinidade === null ? "risco não avaliado: meça a CE e a RAS antes de irrigar." :
        r.salinidade.agua.salinidade === "nenhuma" ? "risco baixo pela classe da FAO, sem restrição de uso." : "restrição " + r.salinidade.agua.salinidade + " pela classe da FAO: a lixiviação faz parte da lâmina.");
    }
    /* Frase do resumo (NBR 6028), só com cálculo. */
    function fraseResumo(ctx, temPonto) {
      if (semCalculo(ctx, temPonto)) return null;
      var r = ctx.agua.resultado, x = estado(r);
      if (!x) return "A evapotranspiração de referência média da série foi de " + fmt(r.et0.et0_media, 1) + " mm/dia.";
      return "O balanço hídrico da zona de raízes de " + nomeCultura(r) + " indica depleção provável de " + x.dr + " mm no dia anterior à coleta, para uma água facilmente disponível de " + x.raw +
        " mm, o que leva à decisão de " + x.acao + "; " + (r.salinidade.agua.salinidade === null ? "o risco de sais não foi avaliado, por falta da condutividade elétrica da água." :
        "pela condutividade elétrica, a água de irrigação " + (r.salinidade.agua.salinidade === "nenhuma" ? "não tem restrição de uso." : "tem restrição " + r.salinidade.agua.salinidade + " de uso."));
    }
    /* L6: a linha do laudo em texto. */
    function linhaTexto(ctx, temPonto) {
      if (!temPonto || !ctx.agua || !ctx.agua.resultado) return null;
      var r = ctx.agua.resultado, falta = semCalculo(ctx, temPonto), rev = ctx.agua.revisao;
      if (falta) return "*Água no solo*: não calculada (" + r.motivo + ")";
      var x = estado(r), a = r.salinidade.agua.salinidade, sal = "; salinidade da água: " + (a === null ? "não avaliada (falta a CE)" : a) + ".";
      var inicio = "*Água no solo*" + (rev ? " (revisão " + rev.numero + ")" : "") + ": ";
      if (x) return inicio + x.acao + "; depleção provável de " + x.dr + " mm, RAW de " + x.raw + " mm (TAW de " + x.taw + " mm)" + sal;
      return inicio + "ET0 média de " + fmt(r.et0.et0_media, 1) + " mm/dia" + (r.etc ? " e ETc de " + fmt(r.etc.media, 1) + " mm/dia" : "") + "; sem balanço de depleção para " + nomeCultura(r) + sal;
    }

    // o cartão do app usa as mesmas frases, os mesmos nomes e os mesmos formatos
    return { secao: secao, fraseFinal: fraseFinal, fraseResumo: fraseResumo, linhaTexto: linhaTexto, semCalculo: semCalculo, textoDecisao: textoDecisao, textoRiscoAgua: textoRiscoAgua,
      corrigida: corrigida, erroDaRegiao: erroDaRegiao, distancia: distancia, milhar: milhar, entre: entre, dia: dia, mes: mes, contar: plural, metros: metros, zonasIguais: zonasIguais,
      ROTULOS: { tema: ROT_TEMA, fase: ROT_FASE, origem: ROT_ORIGEM } };
  }

  return { criar: criar, calculada: calculada, corrigida: corrigida };
});
