/*
 * GeoMaker Solo – minuta em PDF do dossiê de triagem para crédito rural (docs/AGROTERRITORIAL_ESPEC.md, seção 11.5).
 *
 * Mesmo padrão ABNT do laudo (NBR 10719, com a diagramação de GeoRelatorio): folha de rosto com a palavra MINUTA num
 * quadro, resumo (NBR 6028), sumário (NBR 6027), dez seções numeradas (NBR 6024) e referências (NBR 6023), com "MINUTA"
 * no alto de todas as páginas. Lê só as chaves do dossiê da seção 6 (passa por GeoDossie.normalizar) e refaz as contas
 * das calculadoras com GeoAgro: campo estranho no dossiê não aparece. As referências das fontes do registro de normas, das
 * bases oficiais e das consultas online são montadas aqui, com a data de conferência ou de consulta como data de acesso
 * e as letras a, b, c para o mesmo autor e ano. Nada aqui aprova crédito: a minuta é triagem para a revisão do
 * profissional habilitado, e a decisão é da instituição financeira.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) {
    module.exports = fabrica(require("./pdf.js"), require("./relatorio.js"), require("./agro.js"), require("./dossie.js"));
  } else raiz.GeoMinuta = fabrica(raiz.GeoPDF, raiz.GeoRelatorio, raiz.GeoAgro, raiz.GeoDossie);
})(typeof self !== "undefined" ? self : this, function (GeoPDF, R, Agro, Dossie) {
  "use strict";

  var ND = R.ND, NA = R.NA;
  var VERMELHO = [0.7, 0.15, 0.12], CINZA = [0.42, 0.4, 0.38], FIO = [0.2, 0.18, 0.17];
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  var RE_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
  var RE_ANO = /\b(19|20)\d{2}\b/;
  var PALAVRAS = ["crédito rural", "triagem documental", "Manual de Crédito Rural", "Cadastro Ambiental Rural",
    "zoneamento agrícola de risco climático"];
  var SERIES = ["432", "433", "13522", "20770"];

  /* Entrada da referência (NBR 6023) e da citação (NBR 10520) pelo órgão da fonte: a administração direta entra por
     BRASIL, seguida do órgão; autarquias e o Banco Central, pelo próprio nome ou pela sigla conhecida. */
  var AUTORIAS = {
    "Banco Central do Brasil": ["Banco Central do Brasil", "BANCO CENTRAL DO BRASIL"],
    "Conselho Monetário Nacional": ["Brasil", "BRASIL. Conselho Monetário Nacional"],
    "Ministério da Agricultura e Pecuária": ["Brasil", "BRASIL. Ministério da Agricultura e Pecuária"],
    MAPA: ["Brasil", "BRASIL. Ministério da Agricultura e Pecuária"],
    "Ministério do Meio Ambiente e Mudança do Clima": ["Brasil", "BRASIL. Ministério do Meio Ambiente e Mudança do Clima"],
    "Ministério do Desenvolvimento Agrário e Agricultura Familiar": ["Brasil", "BRASIL. Ministério do Desenvolvimento Agrário e Agricultura Familiar"],
    "Secretaria de Política Agrícola, Ministério da Agricultura e Pecuária": ["Brasil",
      "BRASIL. Ministério da Agricultura e Pecuária. Secretaria de Política Agrícola"],
    "Serviço Florestal Brasileiro": ["Serviço Florestal Brasileiro", "SERVIÇO FLORESTAL BRASILEIRO"],
    "Instituto Nacional de Colonização e Reforma Agrária": ["INCRA", "INCRA"],
    INCRA: ["INCRA", "INCRA"],
    "Presidência da República": ["Brasil", "BRASIL"],
    IBGE: ["IBGE", "IBGE"]
  };
  var TIPOS_CAR = { IRU: "imóvel rural (IRU)", AST: "assentamento da reforma agrária (AST)",
    PCT: "território de povos e comunidades tradicionais (PCT)" };
  var ROTULO_FAIXA = { coletivo: "CAR coletivo", ate_4: "até 4 módulos fiscais", "4_a_15": "mais de 4 até 15 módulos fiscais",
    acima_15: "mais de 15 módulos fiscais" };
  var SITUACAO_MARCO = {
    MARCO_FUTURO_REVISAR: "o marco ainda não chegou na data da operação: confira de novo perto da data",
    MARCO_ATINGIDO_REVISAR: "marco atingido na data da operação: consulte a lista do MMA e anexe o resultado",
    ESCOPO_REVISAR: "confirme se a operação usa recursos controlados ou direcionados"
  };
  var SITUACAO_ZARC = {
    FORA_DO_SNAPSHOT: "o município não é da UF da cópia da tábua", SEM_ZARC_NA_UF: "a cultura não tem indicação na tábua da UF",
    SEM_ZARC_NO_MUNICIPIO: "a cultura não tem indicação no município", SEM_INDICACAO: "sem indicação para este solo, ciclo ou manejo"
  };
  var MOTIVO_TIR = { sem_troca_de_sinal: "o fluxo não troca de sinal", fluxo_nao_convencional: "o fluxo troca de sinal mais de uma vez",
    sem_convergencia: "o cálculo não convergiu" };
  var SIGNIFICADO = {
    DOSSIE_EM_PREPARACAO: "Falta o básico para a triagem: registrar os requisitos, anexar as evidências e conferir cada uma com a cláusula.",
    PENDENCIAS_PARA_ANALISE: "Há requisitos com pendência, ou as regras do perfil ainda não foram conferidas com o texto vigente.",
    APTO_PARA_ENCAMINHAMENTO_A_REVISAO: "Todos os requisitos têm estado aceito, evidência anexada, cláusula de base e conferência " +
      "registrada, e as regras do perfil foram conferidas com o texto vigente: o dossiê pode seguir para a revisão do profissional habilitado.",
    ESTUDO_LIVRE: "O perfil de estudo não avalia requisitos de crédito: só as calculadoras."
  };
  /* Seções do laudo técnico completo que o app não elabora (A14). */
  var NAO_ELABORADAS = [
    "perímetro, área e sobreposições do imóvel, a partir do arquivo do perímetro",
    "CAR × SIGEF pelo perímetro do imóvel",
    "aptidão agrícola por cultura",
    "exceções de embargo (MCR 2-9-11 a 13)",
    "cadastro, renda e capacidade de pagamento do proponente",
    "garantias",
    "regularidade fundiária (matrícula e certidões)",
    "licenciamento ambiental e outorga de água",
    "formato exigido pela instituição financeira"
  ];
  var CALCULADORAS = [
    ["solo", "solo e ZARC", "calculadora de solo e ZARC (granulometria, tipo de solo, água disponível e janela de plantio)"],
    ["irrigacao", "demanda de irrigação", "calculadora de demanda de irrigação"],
    ["viabilidade", "viabilidade e cenários", "calculadora de viabilidade e cenários"]
  ];
  var ROTULO_FONTE = { lista_mma: "Consulta à lista do MMA/INPE pelo CAR", power: "NASA POWER, clima mensal",
    soilgrids: "ISRIC SoilGrids, água no solo", pam: "IBGE, Produção Agrícola Municipal (tabela 5457)" };
  var REF_ONLINE = { lista_mma: "web:inpe", power: "web:nasa", soilgrids: "web:isric", pam: "web:pam" };

  // ------------------------------------------------------------------- utilidades --
  function erro(msg) { throw new Error(msg); }
  function objeto(x) { return x !== null && typeof x === "object" && !Array.isArray(x); }
  function tem(o, k) { return objeto(o) && Object.prototype.hasOwnProperty.call(o, k); }
  function finito(x) { return typeof x === "number" && isFinite(x); }
  function tente(f) { try { return f(); } catch (e) { return null; } }
  /* Texto de uma chave conhecida: só string, sem caracteres de controle e com tamanho limitado. */
  function texto(x, max) {
    if (typeof x !== "string") return "";
    var s = x.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/ {2,}/g, " ").trim();
    return max && s.length > max ? s.slice(0, max - 1) + "…" : s;
  }
  function urlSegura(u) { return typeof u === "string" && /^https?:\/\/\S+$/.test(u.trim()) ? u.trim() : ""; }
  function semAcento(s) { return String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, ""); }
  function ordem(a, b) { return semAcento(a).localeCompare(semAcento(b), "pt", { sensitivity: "base" }); }
  function emLista(itens) {
    return itens.length < 2 ? itens.join("") : itens.slice(0, -1).join(", ") + " e " + itens[itens.length - 1];
  }
  function minuscula(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /* Número com separador de milhar (ponto) e vírgula decimal, nas casas pedidas. */
  function numero(x, casas) {
    if (!finito(x)) return ND;
    casas = casas === undefined ? 0 : casas;
    var escala = Math.pow(10, casas), k = Math.floor(Math.abs(x) * escala + 0.5);
    var inteira = Math.floor(k / escala), frac = k - inteira * escala;
    var s = String(inteira).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    if (casas > 0) {
      var f = String(frac);
      while (f.length < casas) f = "0" + f;
      s += "," + f;
    }
    return (x < 0 && k > 0 ? "-" : "") + s;
  }
  /* Até as casas pedidas, sem os zeros à direita (80 ha, 7,5 ha). */
  function curto(x, casas) {
    var s = numero(x, casas === undefined ? 2 : casas);
    return s.indexOf(",") >= 0 ? s.replace(/0+$/, "").replace(/,$/, "") : s;
  }
  function pct(x, casas) { return finito(x) ? numero(100 * x, casas === undefined ? 1 : casas) + "%" : ND; }
  function pctCurto(x) { return finito(x) ? curto(100 * x, 2) + "%" : ND; }
  function variacao(x) { return (x > 0 ? "+" : "") + curto(100 * x, 2) + "%"; }
  function periodos(x, casas) { return numero(x, casas) + (Math.abs(x) >= 2 ? " períodos" : " período"); }

  function partesData(s) {
    var m = typeof s === "string" ? /^(\d{4})-(\d{2})-(\d{2})/.exec(s) : null;
    return m && Agro.dataValida(m[0]) ? m : null;
  }
  function dataBR(s) { var m = partesData(s); return m ? m[3] + "/" + m[2] + "/" + m[1] : ND; }
  function dataHoraUTC(s) {
    if (typeof s !== "string" || !RE_HORA.test(s)) return dataBR(s);
    var t = new Date(s);
    if (isNaN(t.getTime())) return ND;
    var i = t.toISOString();
    return i.slice(8, 10) + "/" + i.slice(5, 7) + "/" + i.slice(0, 4) + " " + i.slice(11, 16) + " UTC";
  }
  /* Data de acesso da NBR 6023 (13 dez. 2026), tirada do texto da data, sem passar pelo fuso do aparelho. */
  function dataAcesso(s) { var m = partesData(s); return m ? Number(m[3]) + " " + R.MESES_ABNT[Number(m[2]) - 1] + " " + m[1] : null; }
  function anoDe(s) { var m = partesData(s); return m ? m[1] : null; }

  function rotulo(lista, id) {
    var achado = null;
    (Array.isArray(lista) ? lista : []).forEach(function (x) { if (objeto(x) && x.id === id) achado = texto(x.rotulo); });
    return achado;
  }
  function rotuloEstado(e) { return tem(Agro.ROTULOS, e) ? Agro.ROTULOS[e] : ND; }
  function ok(f) { return objeto(f) && objeto(f.resultado) && f.resultado.situacao === "ok"; }

  // ----------------------------------------------------------- referências (NBR 6023) --
  function autoria(orgao) {
    var o = texto(orgao, 200) || "Fonte sem órgão identificado";
    return tem(AUTORIAS, o) ? AUTORIAS[o] : [o, o.toUpperCase()];
  }
  /* Ano da publicação: o primeiro ano no texto da publicação ou no título; sem ele, o da conferência, entre colchetes. */
  function anoPublicacao(f, padrao) {
    var m = RE_ANO.exec(texto(f.publicacao)) || RE_ANO.exec(texto(f.titulo));
    return m ? m[0] : "[" + (anoDe(f.conferido_em) || padrao) + "]";
  }

  /* Catálogo das referências próprias da minuta: fontes do registro ("reg:"), das bases ("base:"), da tábua do ZARC
     ("zarc:"), das consultas online que deram certo ("web:") e o FAO-56. A letra entra depois de ver o que o texto citou. */
  function catalogo(p) {
    var cat = {};
    function fonte(id, f) {
      if (!objeto(f) || !texto(f.titulo)) return;
      var a = autoria(f.orgao), t = texto(f.titulo, 400), i = t.indexOf(": "), pub = texto(f.publicacao, 300);
      var url = urlSegura(f.url), acesso = dataAcesso(f.conferido_em);
      cat[id] = { autor: a[0], autoria: a[1] + ". ", destaque: i > 0 ? t.slice(0, i) : t, antes: (i > 0 ? t.slice(i) : "") + ". " + (pub ? pub + ", " : ""),
        ano: anoPublicacao(f, p.ano), depois: "." + (url ? " Disponível em: " + url + "." : "") + (acesso ? " Acesso em: " + acesso + "." : "") };
    }
    function online(id, f, autor, autoriaRef, destaque, antes, depois) {
      var acesso = dataAcesso(f.consultado_em);
      cat[id] = { autor: autor, autoria: autoriaRef, destaque: destaque, antes: antes, ano: anoDe(f.consultado_em) || p.ano,
        depois: depois + (acesso ? " Acesso em: " + acesso + "." : "") };
    }
    var fr = objeto(p.registro.fontes) ? p.registro.fontes : {}, fb = p.bases && objeto(p.bases.fontes) ? p.bases.fontes : {};
    Object.keys(fr).forEach(function (k) { fonte("reg:" + k, fr[k]); });
    Object.keys(fb).forEach(function (k) { fonte("base:" + k, fb[k]); });
    if (p.solo && p.solo.janela && p.solo.janela.fonte) fonte("zarc:" + p.solo.janela.idFonte, p.solo.janela.fonte);
    var F = p.fontes;
    if (ok(F.lista_mma)) {
      online("web:inpe", F.lista_mma, "INPE", "INPE. ", "TerraBrasilis", ": PRODES, lista de imóveis do CAR com supressão de vegetação " +
        "nativa após 31/07/2019 para o atendimento ao Manual de Crédito Rural. São José dos Campos: INPE, ",
        ". Disponível em: https://terrabrasilis.dpi.inpe.br/app/prodes/mcr.");
    }
    if (ok(F.power)) {
      online("web:nasa", F.power, "NASA", "NASA. ", "POWER", ": Prediction Of Worldwide Energy Resources, Monthly API, comunidade " +
        "agroclimatológica (AG). Hampton: NASA Langley Research Center, ", ". Disponível em: https://power.larc.nasa.gov/api/temporal/monthly/point.");
    }
    if (ok(F.soilgrids)) {
      online("web:isric", F.soilgrids, "ISRIC", "ISRIC. ", "SoilGrids REST API", ": propriedades do solo, versão 2.0, conteúdo volumétrico " +
        "de água a 33 kPa e a 1.500 kPa (wv0033 e wv1500). Wageningen: ISRIC – World Soil Information, ",
        ". Disponível em: https://rest.isric.org/soilgrids/v2.0/docs.");
    }
    if (ok(F.pam)) {
      online("web:pam", F.pam, "IBGE", "IBGE. ", "Produção Agrícola Municipal", ": tabela 5457, área plantada, área colhida, quantidade " +
        "produzida, rendimento médio e valor da produção. Rio de Janeiro: IBGE, ",
        ". API de agregados do SIDRA. Disponível em: https://servicodados.ibge.gov.br/api/docs/agregados.");
    }
    var sgs = SERIES.filter(function (n) { return ok(F["sgs_" + n]); });
    if (sgs.length) {
      var ultima = sgs.map(function (n) { return F["sgs_" + n]; }).sort(function (a, b) {
        return String(a.consultado_em) < String(b.consultado_em) ? 1 : -1;
      })[0];
      online("web:sgs", ultima, "Banco Central do Brasil", "BANCO CENTRAL DO BRASIL. ", "Sistema Gerenciador de Séries Temporais (SGS)",
        ": " + (sgs.length > 1 ? "séries " : "série ") + emLista(sgs) + ". Brasília, DF: BCB, ", ". Disponível em: https://api.bcb.gov.br/dados/serie.");
    }
    cat["min:fao56"] = { autor: "Allen et al.", autoria: "ALLEN, R. G. et al. ", destaque: "Crop evapotranspiration",
      antes: ": guidelines for computing crop water requirements. Rome: FAO, ", ano: "1998", depois: ". (FAO Irrigation and Drainage Paper, 56)." };
    return cat;
  }

  function textoRef(e) { return e.autoria + e.destaque + e.antes + e.ano + e.depois; }

  /* Letras a, b, c... para as referências citadas com o mesmo autor e ano, na ordem alfabética das referências. */
  function letras(cat, usadas) {
    var grupos = {}, out = {};
    usadas.forEach(function (id) {
      if (!tem(cat, id)) return;
      var g = cat[id].autor + ", " + cat[id].ano;
      (grupos[g] = grupos[g] || []).push(id);
    });
    Object.keys(grupos).forEach(function (g) {
      var ids = grupos[g];
      if (ids.length < 2) return;
      ids.sort(function (a, b) { return ordem(textoRef(cat[a]), textoRef(cat[b])) || (a < b ? -1 : 1); })
        .forEach(function (id, i) { out[id] = String.fromCharCode(97 + i); });
    });
    return out;
  }

  /* As referências no formato de GeoRelatorio (citação, autoria, título em destaque, restante). */
  function extrasDe(cat, ls) {
    var out = {};
    Object.keys(cat).forEach(function (id) {
      var e = cat[id], l = ls[id] || "";
      out[id] = [e.autor + ", " + e.ano + l, e.autoria, e.destaque, e.antes + e.ano + l + e.depois];
    });
    return out;
  }

  // ------------------------------------------------------------- dados da minuta --
  function municipioDe(lev) {
    var m = lev && objeto(lev.municipio) ? lev.municipio : null;
    if (!m || !texto(m.nome)) return null;
    var ibge = String(m.ibge === undefined || m.ibge === null ? "" : m.ibge);
    return { nome: texto(m.nome, 80), uf: texto(m.uf, 4), ibge: /^\d{7}$/.test(ibge) ? ibge : null };
  }

  function perfilDe(registro, id, av) {
    var reg = null;
    registro.perfis.forEach(function (x) { if (objeto(x) && x.id === id) reg = x; });
    var ap = av.perfil, vig = objeto(ap.vigencia) ? ap.vigencia : {};
    return { id: id, nome: texto(ap.nome, 200) || (reg ? texto(reg.nome, 200) : "") || String(id), tipo: reg ? reg.tipo : ap.tipo,
      situacao: reg ? reg.situacao : ap.situacao, inicio: typeof vig.inicio === "string" ? vig.inicio : null,
      fim: typeof vig.fim === "string" ? vig.fim : null, vigente: ap.vigente, inclui: reg && Array.isArray(reg.inclui) ? reg.inclui : [] };
  }

  /* O perfil e os que ele inclui (os incluídos antes), como na avaliação. */
  function cadeia(registro, id) {
    var ordemPerfis = [], vistos = {};
    function achar(k) { var a = null; registro.perfis.forEach(function (x) { if (objeto(x) && x.id === k) a = x; }); return a; }
    function visitar(k) {
      var x = achar(k);
      if (!x || vistos[k]) return;
      vistos[k] = true;
      (Array.isArray(x.inclui) ? x.inclui : []).forEach(visitar);
      ordemPerfis.push(x);
    }
    visitar(id);
    return ordemPerfis;
  }

  function profundidade(v) { return Array.isArray(v) && v.length === 2 && finito(v[0]) && finito(v[1]) ? [v[0], v[1]] : null; }

  function soloDe(c) {
    if (!objeto(c)) return null;
    var e = objeto(c.entrada) ? c.entrada : {};
    var out = { areia: e.areia, silte: e.silte, argila: e.argila, metodo: texto(e.metodo, 120),
      tolerancia: finito(e.tolerancia) ? e.tolerancia : null, profundidade: profundidade(e.profundidade_cm), janela: null };
    try {
      out.resultado = Agro.zarcSolo(e.areia, e.silte, e.argila, { tolerancia: out.tolerancia, metodo: out.metodo, profundidade_cm: out.profundidade });
    } catch (x) { out.erro = x.message; }
    var j = objeto(c.janela) ? c.janela : null;
    if (j && objeto(j.resultado)) {
      out.janela = { solo: j.solo, resultado: j.resultado, idFonte: j.resultado.fonte === "zarc_perene" ? "zarc_perene" : "zarc_safra",
        fonte: objeto(j.fonte) ? { titulo: j.fonte.titulo, orgao: j.fonte.orgao, url: j.fonte.url, conferido_em: j.fonte.conferido_em } : null };
    }
    return out;
  }

  function irrigacaoDe(c) {
    if (!objeto(c)) return null;
    var e = objeto(c.entrada) ? c.entrada : {};
    var meses = (Array.isArray(e.meses) ? e.meses : []).filter(objeto).map(function (m) {
      return { mes: m.mes, et0_mm: m.et0_mm, kc: m.kc, chuva_efetiva_mm: m.chuva_efetiva_mm, contribuicao_solo_mm: m.contribuicao_solo_mm };
    });
    var presentes = meses.map(function (m) { return m.mes; }), fora = [];
    var lista = Array.isArray(e.excluidos) ? e.excluidos : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    lista.forEach(function (m) { if (finito(m) && m >= 1 && m <= 12 && Math.floor(m) === m && presentes.indexOf(m) < 0 && fora.indexOf(m) < 0) fora.push(m); });
    fora.sort(function (a, b) { return a - b; });
    var out = { area: e.area_ha, eficiencia: e.eficiencia, meses: meses, fora: fora };
    try { out.resultado = Agro.irrigacaoMensal(e.area_ha, e.eficiencia, meses); } catch (x) { out.erro = x.message; }
    return out;
  }

  function viabilidadeDe(c) {
    if (!objeto(c)) return null;
    var e = objeto(c.entrada) ? c.entrada : {};
    var projeto = { taxa: e.taxa, periodos: (Array.isArray(e.periodos) ? e.periodos : []).map(function (x) {
      x = objeto(x) ? x : {};
      return { receita: x.receita, custo: x.custo, investimento: x.investimento, liberacao: x.liberacao, servico_divida: x.servico_divida };
    }) };
    var cen = (Array.isArray(e.cenarios) ? e.cenarios : []).filter(objeto).map(function (x) {
      return { id: texto(x.id, 40), nome: texto(x.nome, 80), preco: x.preco, producao: x.producao, custo: x.custo, atraso: x.atraso };
    });
    var out = { projeto: projeto };
    try { out.resultado = Agro.viabilidade(projeto); } catch (x) { out.erro = x.message; return out; }
    if (cen.length) {
      try { out.cenarios = Agro.cenarios(projeto, cen); } catch (x) { out.erroCenarios = x.message; }
    }
    return out;
  }

  /* A consulta que trouxe a camada: a última ou, quando o serviço não respondeu nela, a anterior (docs/AGUA_SOLO_ESPEC.md, M9). */
  function quandoCamada(lev, id) {
    var r = (Array.isArray(lev.resultados) ? lev.resultados : []).filter(function (x) { return objeto(x) && x.id === id; })[0];
    return dataHoraUTC(r && r.consulta_em || lev.quando);
  }

  function preparar(ctx) {
    if (!objeto(ctx) || !objeto(ctx.dossie)) erro("dossiê inválido");
    var av = ctx.avaliacao;
    if (!objeto(av) || !objeto(av.resultado) || !Array.isArray(av.linhas) || !objeto(av.perfil)) erro("avaliação do dossiê ausente");
    var data = ctx.data === undefined || ctx.data === null ? new Date().toISOString() : ctx.data;
    if (typeof data !== "string" || !RE_HORA.test(data) || !Agro.dataValida(data.slice(0, 10))) erro("data da minuta: use ISO 8601 com fuso");
    if (!objeto(ctx.registro) || !Array.isArray(ctx.registro.perfis)) erro("registro de normas ausente");
    if (!objeto(ctx.ajuste)) erro("tabela das estações do INMET ausente");
    var d = Dossie.normalizar(ctx.dossie), registro = ctx.registro, lev = objeto(d.levantamento) ? d.levantamento : null;
    var p = { d: d, av: av, registro: registro, bases: objeto(ctx.bases) ? ctx.bases : null, app: objeto(ctx.app) ? ctx.app : {},
      data: data, ano: data.slice(0, 4), codigo: Dossie.codigo(d), lev: lev, mun: municipioDe(lev), car: lev ? Agro.carDoPonto(lev) : null,
      fontes: d.fontes, linhas: av.linhas.filter(objeto) };
    p.perfil = perfilDe(registro, d.perfil, av);
    p.cadeia = cadeia(registro, d.perfil);
    p.ctxMun = p.mun && p.mun.ibge && p.bases ? tente(function () { return Agro.contextoMunicipio(p.mun.ibge, p.bases); }) : null;
    var car = p.car, mf = p.ctxMun ? p.ctxMun.mf_ha : null;
    p.classe = car && finito(car.area_ha) && car.area_ha > 0 && finito(mf) ?
      tente(function () { return Agro.classeImovel(car.area_ha, mf, p.ctxMun.fmp_ha); }) : null;
    p.conferencia = p.classe && finito(car.modulos_fiscais) && car.modulos_fiscais > 0 ?
      tente(function () { return Agro.conferirModulosCar(car.area_ha, mf, car.modulos_fiscais); }) : null;
    p.solo = soloDe(d.calculos.solo);
    p.irr = irrigacaoDe(d.calculos.irrigacao);
    p.viab = viabilidadeDe(d.calculos.viabilidade);
    p.et0 = ok(p.fontes.power) ? tente(function () {
      var c = p.fontes.power.resultado;
      return Agro.et0Mensal(c, Agro.ajusteInmet(c.lat, c.lon, ctx.ajuste));
    }) : null;
    return p;
  }

  // ------------------------------------------------------------------- o documento --
  function desenhar(p, extras) {
    var app = p.app, nomeApp = app.app || "GeoMaker Solo", versao = app.versao || "", r = p.av.resultado;
    var situacao = Agro.ROTULOS[r.situacao] || String(r.situacao), motivo = typeof r.motivo_situacao === "string" ? r.motivo_situacao : null;
    var doc = GeoPDF.documento({ titulo: "Minuta do dossiê de triagem para crédito rural " + p.codigo, autor: app.autor, data: p.data,
      assunto: "Perfil: " + p.perfil.nome + " · situação: " + situacao, palavras: PALAVRAS.join("; "), criador: nomeApp + " " + versao });
    var d = R.Diagramacao(doc), cit = R.Citador(app, p.data, extras), M = d.M, W = d.W, LH = d.LH;
    var op = p.d.operacao, registro = p.registro, estudo = p.perfil.tipo === "estudo";
    var linhas = p.linhas, temMun = !!p.mun, mun = temMun ? p.mun.nome + " – " + p.mun.uf : null;

    function proximo(tipo) { return tipo + " " + (d.contagem[tipo] + 1); }
    /* Citação entre parênteses só com as referências que existem neste documento; "" sem nenhuma. */
    function cc() {
      var ids = [];
      Array.prototype.slice.call(arguments).forEach(function (x) {
        (Array.isArray(x) ? x : [x]).forEach(function (id) {
          if (typeof id === "string" && ids.indexOf(id) < 0 && (id.indexOf(":") < 0 || tem(extras, id))) ids.push(id);
        });
      });
      return ids.length ? cit.c.apply(null, ids) : "";
    }
    function com(s, citacao) { return citacao ? s + " " + citacao : s; }
    /* Sinais convencionais do IBGE: a nota vai com a tabela ou o quadro que os usa. */
    function sinais(linhasTabela, notas) {
      var usa = false;
      linhasTabela.forEach(function (l) {
        (l || []).forEach(function (c) {
          var t = c !== null && typeof c === "object" ? c.t : c;
          if (String(t === undefined || t === null ? "" : t).split(/[\s;,()]+/).some(function (x) { return x === ND || x === NA; })) usa = true;
        });
      });
      return (usa ? [R.NOTA_SINAIS] : []).concat(notas || []);
    }
    function tabela(colunas, ls, o) { o.notas = sinais(ls, o.notas); d.tabela(colunas, ls, o); }
    function pares(ls, o) {
      ls = ls.filter(function (x) { return x; });
      o.notas = sinais(ls, o.notas);
      d.pares(ls, o);
    }
    function linhaDe(id) { var a = null; linhas.forEach(function (l) { if (l.id === id) a = l; }); return a; }
    function nomeLinha(l) { return texto(l.titulo, 200) + " (" + (texto(l.base, 120) || "sem cláusula de base") + ")"; }

    var fontesCadeia = [];
    p.cadeia.forEach(function (x) { (Array.isArray(x.fontes) ? x.fontes : []).forEach(function (f) { fontesCadeia.push("reg:" + f); }); });
    linhas.forEach(function (l) { if (typeof l.fonte === "string") fontesCadeia.push("reg:" + l.fonte); });
    var fontesMf = p.ctxMun ? (p.ctxMun.fontes.modulo_fiscal || []).map(function (f) { return "base:" + f; }) : [];

    // ---- folha de rosto (NBR 10719) ----
    d.centrado((app.entidade || "GeoMaker").toUpperCase(), { negrito: true });
    if (app.site) d.centrado(app.site);
    d.espaco(LH);
    d.centrado("Projeto " + nomeApp + ": triagem de solos e dossiê de crédito rural");
    d.y = Math.max(d.y, 270);
    d.centrado("DOSSIÊ DE TRIAGEM PARA CRÉDITO RURAL:", { negrito: true });
    d.centrado(p.perfil.nome);
    d.espaco(LH);
    d.centrado("Código do dossiê: " + p.codigo);
    d.espaco(LH);
    var wq = 132, hq = 28, yq = d.y;
    doc.retangulo(M + (W - wq) / 2, yq, wq, hq, { contorno: VERMELHO, espessura: 1.2 });
    doc.texto(M + W / 2, yq + hq / 2 + 4.3, "MINUTA", { tam: d.T, negrito: true, cor: VERMELHO, alinhar: "centro" });
    d.y = yq + hq + 8;
    d.centrado("Documento de triagem para revisão: não substitui o parecer do profissional habilitado nem a decisão da instituição financeira.",
      { tam: d.P, cor: CINZA });
    d.y = Math.max(d.y, 470);
    d.centrado("Responsável técnico:", { negrito: true });
    d.espaco(1.6 * LH);
    doc.linha(M + W / 2 - 150, d.y, M + W / 2 + 150, d.y, { cor: FIO, espessura: 0.6 });
    d.espaco(4);
    d.centrado("nome, formação e registro no conselho profissional, a preencher pelo profissional habilitado", { tam: d.P, cor: CINZA });
    d.espaco(LH);
    d.centrado("Gerado pelo aplicativo " + nomeApp + (versao ? " " + versao : ""));
    if (app.autor) d.centrado(app.autor + ", autor do aplicativo", { negrito: true });
    if (app.orcid) d.centrado("ORCID: " + (app.orcid_url || app.orcid));
    d.y = d.BASE - (temMun ? 2 : 1) * LH;
    if (temMun) d.centrado(mun);
    d.centrado(p.ano);

    // ---- resumo (NBR 6028) e sumário (NBR 6027) ----
    function textoOperacao() {
      var fin = rotulo(registro.finalidades, op.finalidade), rec = rotulo(registro.recursos, op.recursos);
      if (!fin && !rec && !op.data) return "";
      return "Operação" + (fin ? " de " + minuscula(fin) : "") + (rec ? " com " + minuscula(rec) : "") +
        (op.data ? ", prevista para " + dataBR(op.data) : "") + ".";
    }
    function textoContagem() {
      if (!linhas.length) return "";
      var cont = objeto(r.contagem) ? r.contagem : {};
      var partes = Agro.ESTADOS.filter(function (e) { return finito(cont[e]) && cont[e] > 0; })
        .map(function (e) { return Agro.ROTULOS[e] + ", " + cont[e]; });
      return "Contagem dos " + linhas.length + " requisitos por estado na avaliação de " + dataBR(p.av.hoje) + ": " +
        (partes.length ? partes.join("; ") : ND) + ".";
    }
    var preenchidas = CALCULADORAS.filter(function (c) { return objeto(p.d.calculos[c[0]]); });
    var resumo = ["Minuta do dossiê de triagem documental para crédito rural " + p.codigo + ", no perfil “" + p.perfil.nome +
      "”, gerada pelo aplicativo " + nomeApp + (versao ? " " + versao : "") + " em " + dataBR(p.data) + "."];
    if (textoOperacao()) resumo.push(textoOperacao());
    resumo.push(temMun ? "O ponto fica em " + mun + (p.car && p.car.codigo ? ", no imóvel do CAR " + p.car.codigo : "") + "." :
      "O dossiê não tem levantamento do território do ponto.");
    if (textoContagem()) resumo.push(textoContagem());
    resumo.push("A situação do dossiê é “" + situacao + "”" + (motivo ? " (" + (Agro.ROTULOS_MOTIVO[motivo] || motivo) + ")" : "") + ".");
    if (r.relatorio === "REVISAO_REGISTRADA") resumo.push("Há parecer assinado anexado ao dossiê; o aplicativo não confere a assinatura.");
    resumo.push(preenchidas.length ? "Calculadoras preenchidas: " + preenchidas.map(function (c) { return c[1]; }).join("; ") + "." :
      "Nenhuma calculadora foi preenchida.");
    resumo.push("A minuta organiza as evidências, a triagem e os cálculos para a revisão do profissional habilitado. " + Agro.NOTA_AVALIACAO);
    d.tituloCentral("RESUMO");
    d.linhas(resumo.join(" "), { justificar: true, depois: LH });
    d.linhas("Palavras-chave: " + PALAVRAS.join("; ") + ".");
    d.reservarSumario();
    d.nova();

    // ---- 1 identificação do dossiê ----
    d.secao("Identificação do dossiê");
    d.paragrafo("Esta minuta reúne o dossiê de triagem documental para crédito rural " + p.codigo + ", organizado no aplicativo " + nomeApp +
      " " + cit.c("claro") + ". O aplicativo confere os requisitos do perfil escolhido com as regras do seu registro de normas, guarda " +
      "cada evidência só pelo tipo, pelo SHA-256, pelo tamanho e pela data, e refaz as contas das calculadoras com os dados guardados " +
      "no dossiê. A decisão sobre o crédito é da instituição financeira, e o parecer, do profissional habilitado (seção 9).");
    d.paragrafo("O documento segue a estrutura de relatório técnico da ABNT NBR 10719 " + cit.c("abnt10719") + ", com referências, " +
      "citações, resumo, sumário e numeração das seções conforme as normas correspondentes " +
      cit.c("abnt6023", "abnt10520", "abnt6028", "abnt6027", "abnt6024") + ". As tabelas e os quadros seguem as normas de apresentação " +
      "tabular do " + cit.n("ibge1993") + ", com os sinais convencionais para o dado não disponível e para o que não se aplica.");
    var vig = p.perfil.inicio && p.perfil.fim ? "de " + dataBR(p.perfil.inicio) + " a " + dataBR(p.perfil.fim) :
      p.perfil.inicio ? "a partir de " + dataBR(p.perfil.inicio) : ND;
    if (p.perfil.vigente === true) vig += "; a data da operação está na vigência";
    else if (p.perfil.vigente === false) vig += "; a data da operação está fora da vigência";
    var incluidos = p.cadeia.filter(function (x) { return x.id !== p.perfil.id; }).map(function (x) { return "“" + texto(x.nome, 200) + "”"; });
    var perfilTexto = p.perfil.nome + (p.perfil.situacao === "nao_carregado" ? ", com os requisitos do programa não carregados no registro " +
      "de normas" : "") + (incluidos.length ? "; inclui " + emLista(incluidos) : "");
    var mfTexto = finito(op.modulos_fiscais) ? numero(op.modulos_fiscais, 4) + " (informados)" :
      p.car && finito(p.car.modulos_fiscais) ? numero(p.car.modulos_fiscais, 4) + " (do CAR do ponto)" : ND;
    var coletivo = op.coletivo === true ? "sim (informado)" : op.coletivo === false ? "não (informado)" :
      p.car ? (p.car.coletivo ? "sim" : "não") + ", pelo tipo do CAR do ponto" : ND;
    var contexto = null;
    if (p.ctxMun) {
      var cm = p.ctxMun, fs = cm.fontes;
      contexto = com((finito(cm.mf_ha) ? "módulo fiscal de " + curto(cm.mf_ha) + " ha" : "módulo fiscal " + ND) +
        (finito(cm.fmp_ha) ? " e fração mínima de parcelamento de " + curto(cm.fmp_ha) + " ha" : ""), cc(fontesMf)) +
        "; " + com("Semiárido: " + (cm.semiarido ? "sim" : "não"), cc((fs.semiarido || []).map(function (f) { return "base:" + f; }))) +
        "; " + com("área de atuação da SUDENE: " + (cm.sudene ? "sim" : "não"), cc((fs.sudene || []).map(function (f) { return "base:" + f; })));
    }
    var co = p.lev && finito(p.lev.lat) && finito(p.lev.lon) ? R.coordenadas(p.lev.lat, p.lev.lon) : null;
    d.paragrafo("O " + proximo("Quadro") + " reúne a identificação do dossiê, a operação informada e o contexto do município do ponto.");
    pares([
      ["Código do dossiê", p.codigo],
      ["Perfil", perfilTexto],
      ["Vigência do perfil", vig],
      ["Data da operação", op.data ? dataBR(op.data) : ND],
      ["Recursos", rotulo(registro.recursos, op.recursos) || ND],
      ["Finalidade", rotulo(registro.finalidades, op.finalidade) || ND],
      ["Módulos fiscais", mfTexto],
      ["CAR coletivo", coletivo],
      ["Município do ponto", temMun ? mun + (p.mun.ibge ? " (código IBGE " + p.mun.ibge + ")" : "") : ND],
      contexto ? ["Contexto do município", contexto] : null,
      ["Coordenadas do ponto", co ? co.gms + " (" + co.decimal + "); " + co.datum : ND],
      ["Levantamento do território", p.lev ? "consulta de " + dataHoraUTC(p.lev.quando) : "Nenhum levantamento do território no dossiê"],
      ["Criação e última gravação", dataHoraUTC(p.d.criado_em) + "; " + dataHoraUTC(p.d.atualizado_em)],
      ["Registro de normas", "versão " + (registro.versao === undefined ? ND : String(registro.versao)) + ", conferido com as fontes oficiais em " +
        dataBR(registro.conferido_em)],
      ["Aplicativo", nomeApp + (versao ? " " + versao : "")]
    ], { titulo: "Identificação do dossiê " + p.codigo, fonte: "dados do dossiê, levantamento do território do ponto e bases oficiais do " +
      "aplicativo." });

    // ---- 2 situação da triagem ----
    d.secao("Situação da triagem");
    var significado = SIGNIFICADO[r.situacao] || "";
    d.paragrafo("Na avaliação de " + dataBR(p.av.hoje) + ", o dossiê está na situação “" + situacao + "”" +
      (motivo ? " (" + (Agro.ROTULOS_MOTIVO[motivo] || motivo) + ")" : "") + ". " + significado);
    var parecer = p.d.evidencias.filter(function (e) { return e.tipo === "parecer_assinado"; }).map(function (e) { return e.id; });
    if (r.relatorio === "REVISAO_REGISTRADA") {
      d.paragrafo("O tipo de relatório é “" + Agro.ROTULOS.REVISAO_REGISTRADA + "”: um parecer assinado por profissional habilitado foi " +
        "anexado ao dossiê" + (parecer.length ? " (evidência " + parecer.join(", ") + ")" : "") + "; o aplicativo não confere a assinatura " +
        "nem o conteúdo do parecer.");
    } else d.paragrafo("O tipo de relatório é “" + Agro.ROTULOS.MINUTA + "”." + (parecer.length ? " Há parecer assinado anexado, mas a " +
      "situação ainda não permite registrar a revisão." : ""));
    d.paragrafo(Agro.NOTA_AVALIACAO);
    var contagem = objeto(r.contagem) ? r.contagem : {}, total = 0;
    var linhasContagem = Agro.ESTADOS.map(function (e) {
      var n = finito(contagem[e]) ? contagem[e] : 0;
      total += n;
      return [Agro.ROTULOS[e], { t: n ? String(n) : "-" }];
    });
    linhasContagem.push([{ t: "Total", negrito: true }, { t: total ? String(total) : "-", negrito: true }]);
    d.paragrafo("A " + proximo("Tabela") + " traz a contagem dos requisitos por estado.");
    tabela([{ t: "Estado na avaliação", w: 0.7 }, { t: "Requisitos", w: 0.3, a: "d" }], linhasContagem, {
      titulo: "Requisitos do dossiê " + p.codigo + " por estado, avaliação de " + dataBR(p.av.hoje),
      fonte: "avaliação do dossiê pelo aplicativo " + nomeApp + ".",
      notas: ["o hífen (-) indica dado numérico igual a zero não resultante de arredondamento."] });
    var pendentes = Array.isArray(r.pendentes) ? r.pendentes.filter(function (id) { return typeof id === "string"; }) : [];
    var motivos = objeto(r.motivos) ? r.motivos : {};
    if (pendentes.length) {
      d.paragrafo("O " + proximo("Quadro") + " lista as pendências de cada requisito, com os motivos.");
      tabela([{ t: "Requisito", w: 0.42 }, { t: "Motivos da pendência", w: 0.58 }], pendentes.map(function (id) {
        var l = linhaDe(id);
        return [l ? nomeLinha(l) : id, (Array.isArray(motivos[id]) ? motivos[id] : []).map(function (m) {
          return Agro.ROTULOS_MOTIVO[m] || String(m);
        }).join("; ") || ND];
      }), { tipo: "Quadro", titulo: "Pendências do dossiê " + p.codigo, fonte: "avaliação do dossiê pelo aplicativo " + nomeApp + "." });
    } else if (linhas.length) d.paragrafo("Nenhum requisito tem pendência.");
    var bloqueios = Array.isArray(r.bloqueios) ? r.bloqueios.filter(function (id) { return typeof id === "string"; }) : [];
    if (bloqueios.length) {
      d.paragrafo("Requisitos registrados como não atendidos: " + bloqueios.map(function (id) {
        var l = linhaDe(id);
        return l ? nomeLinha(l) : id;
      }).join("; ") + ". Requisito não atendido impede o encaminhamento até ser revisto.");
    }

    // ---- 3 CAR do ponto e verificação de supressão ----
    d.secao("CAR do ponto e verificação de supressão");
    d.subsecao("CAR do ponto e classe do imóvel");
    var lCar = null, lSup = null;
    linhas.forEach(function (l) { if (l.verificacao === "car" && !lCar) lCar = l; if (l.verificacao === "supressao" && !lSup) lSup = l; });
    if (!p.lev) {
      d.paragrafo("Nenhum levantamento do território no dossiê: o CAR do ponto e a classe do imóvel não foram verificados. Escolha a " +
        "análise do ponto na aba “Crédito rural” ou consulte o território.");
    } else if (!p.car) {
      d.paragrafo("O levantamento do território de " + quandoCamada(p.lev, "car") + " não encontrou um CAR só no ponto." +
        (lCar && objeto(lCar.triagem) && texto(lCar.triagem.nota) ? " Triagem do aplicativo: " + texto(lCar.triagem.nota, 900) : ""));
    } else {
      var car = p.car, cl = p.classe, cf = p.conferencia;
      d.paragrafo(com("O levantamento do território de " + quandoCamada(p.lev, "car") + " encontrou um cadastro do CAR no ponto, com os " +
        "dados da consulta pública do SICAR", cc("reg:sicar_dic")) + "." + (cl ? com(" A classe do imóvel segue a área declarada no CAR e o " +
        "módulo fiscal do município", cc("reg:lei_8629", fontesMf)) + "." : "") + " O " + proximo("Quadro") + " resume o cadastro.");
      pares([
        ["Código do CAR", texto(car.codigo, 60) || ND],
        ["Situação do cadastro", tem(Agro.ROTULO_CAR, car.situacao) ? Agro.ROTULO_CAR[car.situacao] : ND],
        ["Tipo", tem(TIPOS_CAR, car.tipo) ? TIPOS_CAR[car.tipo] : texto(car.tipo, 20) || ND],
        ["Área declarada", finito(car.area_ha) ? numero(car.area_ha, 4) + " ha" : ND],
        ["Módulos fiscais no CAR", finito(car.modulos_fiscais) ? numero(car.modulos_fiscais, 4) : ND],
        ["Inscrição no CAR", dataBR(car.criado_em)],
        ["Classe do imóvel", cl ? cl.rotulo + "; " + cl.modulos_texto + " módulos fiscais pela área declarada e o módulo fiscal de " +
          curto(p.ctxMun.mf_ha) + " ha" : ND],
        cf ? ["Conferência dos módulos fiscais", cf.divergente ? "a área dividida pelo módulo fiscal dá " + numero(cf.calculados, 4) +
          ", e o CAR declara " + numero(cf.car, 4) + ": diferença de " + pct(cf.diferenca_rel, 1) + ", confira no SICAR" :
          "a área dividida pelo módulo fiscal (" + numero(cf.calculados, 4) + ") confere com o CAR (diferença de " + pct(cf.diferenca_rel, 1) + ")"] : null
      ], { titulo: "CAR do ponto e classe do imóvel", fonte: "levantamento do território de " + quandoCamada(p.lev, "car") +
        " (SICAR) e bases oficiais do aplicativo.", notas: cl ? cl.alertas.slice() : [] });
    }
    d.subsecao("Verificação de supressão de vegetação nativa");
    if (!lSup) {
      d.paragrafo(estudo ? "O perfil de estudo não avalia requisitos de crédito: a verificação de supressão não se aplica." :
        "O perfil não tem o requisito da verificação de supressão de vegetação nativa.");
    } else {
      var calc = objeto(lSup.triagem) && objeto(lSup.triagem.calculo) ? lSup.triagem.calculo : null;
      d.paragrafo(com("Pelo MCR 2-9-17 e 2-9-17-A, as operações com recursos controlados ou direcionados passam pela verificação de " +
        "supressão de vegetação nativa após 31/07/2019, com início em datas que dependem do tamanho do imóvel", cc("reg:cmn_5303")) + "." +
        (calc ? " O " + proximo("Quadro") + " mostra o cálculo do marco para esta operação." : ""));
      if (calc) {
        pares([
          ["Data da operação", dataBR(calc.data_operacao)],
          ["Módulos fiscais", numero(calc.modulos_fiscais, 4) + (finito(op.modulos_fiscais) ? " (informados)" : " (do CAR do ponto)")],
          ["CAR coletivo", calc.coletivo ? "sim" : "não"],
          ["Recursos", rotulo(registro.recursos, calc.escopo) || "não informados"],
          ["Faixa do imóvel", ROTULO_FAIXA[calc.faixa] || ND],
          ["Início da verificação", dataBR(calc.inicio)],
          ["Situação do marco", SITUACAO_MARCO[calc.situacao] || ND],
          ["Base", texto(calc.base, 200) || ND]
        ], { titulo: "Marco da verificação de supressão de vegetação nativa", fonte: "cálculo do aplicativo com as datas do MCR 2-9-17-A.",
          notas: texto(calc.nota) ? [texto(calc.nota, 300)] : [] });
      }
      if (objeto(lSup.triagem) && texto(lSup.triagem.nota)) d.paragrafo("Triagem do aplicativo: " + texto(lSup.triagem.nota, 1500));
      if (ok(p.fontes.lista_mma)) {
        d.paragrafo(com("A consulta à lista de imóveis com supressão segue o atendimento do MMA ao Manual de Crédito Rural, com os dados " +
          "do PRODES", cc("reg:mma_lista", "web:inpe")) + ". Constar da lista é indício para revisão, e não constar não prova que não houve supressão.");
      }
    }

    // ---- 4 matriz de requisitos ----
    d.secao("Matriz de requisitos");
    if (!linhas.length) {
      d.paragrafo(estudo ? "O perfil de estudo não tem requisitos de crédito: a matriz não se aplica." :
        "O perfil não tem requisitos carregados no registro de normas nem requisitos do edital.");
    } else {
      var temEdital = linhas.some(function (l) { return l.origem === "edital"; });
      d.subsecao("Requisitos e triagem");
      d.paragrafo(com("O " + proximo("Quadro") + " traz os " + linhas.length + " requisitos do perfil “" + p.perfil.nome + "”" +
        (incluidos.length ? " e dos perfis que ele inclui" : "") + (temEdital ? ", com os requisitos do edital" : "") + ", na ordem da avaliação: " +
        "a cláusula de base, a triagem automática do aplicativo, o estado na avaliação e as evidências marcadas. As regras vêm do registro " +
        "de normas, conferido em " + dataBR(registro.conferido_em) + " com as fontes oficiais", cc(fontesCadeia)) + ".");
      tabela([{ t: "Requisito e cláusula", w: 0.36 }, { t: "Triagem do aplicativo", w: 0.17 }, { t: "Estado na avaliação", w: 0.25 },
        { t: "Evidências", w: 0.22 }], linhas.map(function (l) {
        var reg = objeto(l.registro) ? l.registro : null, ev = Array.isArray(l.evidencias) ? l.evidencias.filter(function (e) { return typeof e === "string"; }) : [];
        return [texto(l.titulo, 200) + (l.origem === "edital" ? " (requisito do edital)" : "") + "\n" + (texto(l.base, 120) || "sem cláusula de base"),
          objeto(l.triagem) ? rotuloEstado(l.triagem.estado) : l.origem === "edital" ? "sem triagem automática" : NA,
          rotuloEstado(l.estado) + (reg && reg.estado ? "; registrado" + (reg.estado !== l.estado ? " como " + rotuloEstado(reg.estado) : "") :
            "; sem registro") +
            (l.conferido === true && reg ? "; conferido em " + dataBR(reg.conferido_em) : "; não conferido") +
            (texto(l.justificativa) ? "; justificativa: " + texto(l.justificativa, 300) : ""),
          ev.length ? ev.join("\n") : "nenhuma"];
      }), { tipo: "Quadro", titulo: "Matriz de requisitos do dossiê " + p.codigo, fonte: "registro de normas do aplicativo, triagem " +
        "automática e registros do dossiê." });
      var comNota = linhas.filter(function (l) { return objeto(l.triagem) && texto(l.triagem.nota); });
      if (comNota.length) {
        d.subsecao("Notas da triagem automática");
        d.paragrafo("O " + proximo("Quadro") + " traz a nota da triagem automática de cada requisito: o que o aplicativo verificou no " +
          "levantamento do ponto e o que falta conferir.");
        tabela([{ t: "Requisito", w: 0.24 }, { t: "Nota da triagem do aplicativo", w: 0.76 }], comNota.map(function (l) {
          return [texto(l.base, 120) || texto(l.titulo, 120), texto(l.triagem.nota, 1500)];
        }), { tipo: "Quadro", titulo: "Notas da triagem automática do dossiê " + p.codigo, fonte: "triagem automática do aplicativo " + nomeApp + "." });
      }
    }
    d.subsecao("Evidências anexadas");
    if (p.d.evidencias.length) {
      d.paragrafo("O " + proximo("Quadro") + " lista as evidências anexadas ao dossiê. O aplicativo guarda só o tipo, o SHA-256, o tamanho " +
        "e a data de cada arquivo; o arquivo e o nome dele não ficam no aparelho nem nesta minuta. Para conferir uma evidência, calcule o " +
        "SHA-256 do arquivo original e compare com o do quadro.");
      tabela([{ t: "Evidência", w: 0.2 }, { t: "Tipo, tamanho, data e SHA-256", w: 0.8 }], p.d.evidencias.map(function (e) {
        var tipo = rotulo(registro.tipos_evidencia, e.tipo) || texto(e.tipo, 60) || ND;
        return [e.id, tipo + "; " + (finito(e.bytes) ? numero(e.bytes, 0) + " bytes" : ND) + "; anexada em " + dataHoraUTC(e.anexado_em) +
          "\n" + (e.sha256 || ND)];
      }), { tipo: "Quadro", titulo: "Evidências anexadas ao dossiê " + p.codigo, fonte: "registros do dossiê; SHA-256 calculado no aparelho." });
    } else d.paragrafo("Nenhuma evidência anexada ao dossiê.");

    // ---- 5 solo e ZARC ----
    d.secao("Solo e ZARC");
    var s = p.solo;
    if (!s) {
      d.paragrafo("Calculadora não preenchida no dossiê: a granulometria, o tipo de solo e a água disponível do ZARC não foram " +
        "calculados (seção 10).");
    } else {
      d.subsecao("Granulometria, tipo de solo e água disponível");
      if (s.erro) d.paragrafo("Os dados guardados da calculadora de solo não passam na validação: " + texto(s.erro, 300) + ".");
      else {
        var zs = s.resultado, g = zs.granulometria;
        d.paragrafo(com(com(com("A granulometria informada foi classificada pelas regras do ZARC: o tipo de solo pela Instrução Normativa " +
          "SPA/MAPA nº 2/2021", cc("reg:in_2_2021")) + " e a água disponível pela equação da Instrução Normativa SPA/MAPA nº 1/2022",
          cc("reg:in_1_2022")) + ", que o aplicativo reproduz como a calculadora oficial do MAPA", cc("reg:mapa_calc_ad")) + ". O " +
          proximo("Quadro") + " traz os dados e o resultado.");
        pares([
          ["Areia, silte e argila", curto(g.areia) + "%, " + curto(g.silte) + "% e " + curto(g.argila) + "% (" + curto(10 * g.areia, 1) + ", " +
            curto(10 * g.silte, 1) + " e " + curto(10 * g.argila, 1) + " g/kg)"],
          ["Soma e fechamento", curto(g.soma) + "%, com tolerância de " + curto(g.tolerancia) + " ponto percentual: " +
            (g.fechamento === "FECHAMENTO_OK" ? "fecha" : "revise o fechamento")],
          ["Método da análise granulométrica", s.metodo || "não informado"],
          ["Profundidade da amostra", s.profundidade ? curto(s.profundidade[0], 1) + " a " + curto(s.profundidade[1], 1) + " cm" : "não informada"],
          ["Tipo de solo do ZARC", zs.tipo ? (zs.tipo.tipo ? "Tipo " + zs.tipo.tipo + " (areia menos argila: " + curto(zs.tipo.delta) +
            " pontos percentuais)" : texto(zs.tipo.motivo, 300) || ND) : "não calculado: " + ND],
          ["Água disponível do ZARC", zs.ad ? (finito(zs.ad.ad) ? numero(zs.ad.ad, 2) + " mm/cm, classe " + zs.ad.classe :
            texto(zs.ad.motivo, 300) || ND) : "não calculada: " + ND]
        ], { titulo: "Granulometria, tipo de solo e água disponível do ZARC", fonte: "dados informados no dossiê; cálculo do aplicativo " +
          "pelas IN SPA/MAPA nº 2/2021 e nº 1/2022.", notas: zs.alertas.slice() });
      }
      if (s.janela) {
        var jr = s.janela.resultado, cultura = objeto(jr.cultura) ? jr.cultura : {}, nomeCultura = texto(cultura.nome, 80) || "a cultura";
        var safra = texto(String(cultura.safra === undefined || cultura.safra === null ? "" : cultura.safra), 20);
        var onde = temMun && p.mun.ibge === jr.geocodigo ? mun : "o município de código " + texto(String(jr.geocodigo || ""), 7);
        var soloJ = s.janela.solo === 1 || s.janela.solo === 2 || s.janela.solo === 3 ? "Tipo " + s.janela.solo : texto(String(s.janela.solo || ""), 4) || ND;
        d.subsecao("Janela de plantio do ZARC");
        if (jr.situacao === "INDICADO" && Array.isArray(jr.linhas) && jr.linhas.length) {
          d.paragrafo(com("A tábua de risco do ZARC", cc("zarc:" + s.janela.idFonte, "reg:zarc_portarias")) + " indica, para " + nomeCultura +
            (safra ? " (safra " + safra + ")" : "") + " em " + onde + " com solo " + soloJ + ", as janelas de plantio da " + proximo("Tabela") +
            ", por decêndio e risco climático (20%, 30% ou 40%). " + texto(jr.nota, 400));
          tabela([{ t: "Portaria", w: 0.22 }, { t: "Ciclo", w: 0.14 }, { t: "Manejo e clima", w: 0.2 }, { t: "Janelas de plantio (risco)", w: 0.44 }],
            jr.linhas.filter(objeto).map(function (l) {
              var nome = function (x) { return objeto(x) ? texto(x.nome, 60) : ""; };
              var clima = nome(l.clima);
              return [texto(l.portaria, 60) || ND, nome(l.ciclo) || ND, (nome(l.manejo) || ND) + (clima && clima !== "Não se aplica" ? "; " + clima : ""),
                (Array.isArray(l.janelas) ? l.janelas : []).filter(objeto).map(function (j) {
                  return texto(j.texto, 30) + " (" + (finito(j.risco) ? j.risco + "%" : ND) + ")";
                }).join("; ") || ND];
            }), { titulo: "Janelas de plantio do ZARC para " + nomeCultura + ", solo " + soloJ + ", em " + onde,
              fonte: "tábua de risco do ZARC (MAPA)" + (s.janela.fonte ? ", cópia de " + dataBR(s.janela.fonte.conferido_em) : "") + "." });
        } else {
          d.paragrafo("Janela do ZARC para " + nomeCultura + " em " + onde + " com solo " + soloJ + ": " +
            (SITUACAO_ZARC[jr.situacao] || "sem indicação") + ". " + texto(jr.nota, 400));
        }
      }
    }
    var sg = p.fontes.soilgrids;
    if (sg) {
      d.subsecao("Água disponível estimada pelo SoilGrids");
      if (ok(sg)) {
        var ra = sg.resultado, camadas = (Array.isArray(ra.camadas) ? ra.camadas : []).filter(objeto);
        d.paragrafo(com("Como referência, a água disponível no ponto foi estimada até " + curto(ra.prof_cm, 1) + " cm com o conteúdo de água " +
          "a 33 kPa e a 1.500 kPa do mapa global SoilGrids 2.0, com células de 250 m", cc("poggio", "web:isric")) + ": " +
          (finito(ra.total_mm) ? numero(ra.total_mm, 1) + " mm" : ND + (texto(ra.motivo) ? " (" + texto(ra.motivo, 200) + ")" : "")) + ". É " +
          "estimativa de mapa, não análise de laboratório: a classe de AD do ZARC continua vindo da granulometria.");
        if (camadas.length) {
          var ls = camadas.map(function (c) {
            return [curto(c.de, 1) + "–" + curto(c.ate, 1), numero(c.theta33, 1), numero(c.theta1500, 1), numero(c.ad_mm_cm, 2), numero(c.ad_mm, 1)];
          });
          ls.push([{ t: "Total", negrito: true }, NA, NA, NA, { t: numero(ra.total_mm, 1), negrito: true }]);
          tabela([{ t: "Camada (cm)", w: 0.2 }, { t: "Água a 33 kPa (% do volume)", w: 0.2, a: "d" }, { t: "Água a 1.500 kPa (% do volume)", w: 0.2, a: "d" },
            { t: "Água disponível (mm/cm)", w: 0.2, a: "d" }, { t: "Água disponível (mm)", w: 0.2, a: "d" }], ls, {
            titulo: "Água disponível estimada pelo SoilGrids no ponto, até " + curto(ra.prof_cm, 1) + " cm",
            fonte: "SoilGrids 2.0 (ISRIC), consulta de " + dataHoraUTC(sg.consultado_em) + "." });
        }
      } else d.paragrafo("A consulta ao SoilGrids de " + dataHoraUTC(sg.consultado_em) + " falhou (" + motivoFalha(sg) + ").");
    }

    // ---- 6 demanda de irrigação ----
    d.secao("Demanda de irrigação");
    var ir = p.irr;
    if (!ir) d.paragrafo("Calculadora não preenchida no dossiê: a demanda de irrigação não foi calculada (seção 10).");
    else if (ir.erro) d.paragrafo("Os dados guardados da calculadora de irrigação não passam na validação: " + texto(ir.erro, 300) + ".");
    else {
      var ri = ir.resultado, porMes = {};
      ir.meses.forEach(function (m) { porMes[m.mes] = m; });
      d.subsecao("Demanda mensal");
      d.paragrafo(com("A demanda foi calculada mês a mês para " + curto(ir.area, 4) + " ha, com eficiência de aplicação de " +
        pctCurto(ir.eficiencia) + ": a evapotranspiração da cultura é ETc = Kc × ET0, a lâmina líquida é a ETc menos a chuva efetiva e a " +
        "contribuição do solo, e a lâmina bruta é a líquida dividida pela eficiência", cc("min:fao56")) + ". " +
        (ir.fora.length ? "Ficaram fora do cálculo, sem ET0 ou sem Kc: " + emLista(ir.fora.map(function (m) { return MESES[m - 1]; })) + ". " : "") +
        "O volume dos meses calculados é de " + numero(ri.total_m3, 1) + " m³" + (ri.pico ? ", com o maior em " + MESES[ri.pico.mes - 1] +
        " (" + numero(ri.pico.volume_m3, 1) + " m³)" : "") + ". " + ri.nota);
      var soma = { et0: 0, chuva: 0, solo: 0, etc: 0, bruta: 0 };
      var lsIrr = ri.meses.map(function (x) {
        var m = porMes[x.mes] || {}, contrib = finito(m.contribuicao_solo_mm) ? m.contribuicao_solo_mm : 0;
        soma.et0 += m.et0_mm; soma.chuva += m.chuva_efetiva_mm; soma.solo += contrib; soma.etc += x.etc_mm; soma.bruta += x.bruta_mm;
        return [MESES[x.mes - 1], numero(m.et0_mm, 1), numero(m.kc, 2), numero(m.chuva_efetiva_mm, 1), numero(contrib, 1), numero(x.etc_mm, 1),
          numero(x.bruta_mm, 1), numero(x.volume_m3, 1)];
      });
      lsIrr.push([{ t: "Total", negrito: true }, numero(soma.et0, 1), NA, numero(soma.chuva, 1), numero(soma.solo, 1), numero(soma.etc, 1),
        numero(soma.bruta, 1), { t: numero(ri.total_m3, 1), negrito: true }]);
      tabela([{ t: "Mês", w: 0.12 }, { t: "ET0 (mm)", w: 0.1, a: "d" }, { t: "Kc", w: 0.07, a: "d" }, { t: "Chuva efetiva (mm)", w: 0.13, a: "d" },
        { t: "Contribuição do solo (mm)", w: 0.16, a: "d" }, { t: "ETc (mm)", w: 0.1, a: "d" }, { t: "Lâmina bruta (mm)", w: 0.14, a: "d" },
        { t: "Volume (m³)", w: 0.18, a: "d" }], lsIrr, {
        titulo: "Demanda de irrigação por mês em " + curto(ir.area, 4) + " ha, eficiência de " + pctCurto(ir.eficiencia),
        fonte: "dados informados no dossiê; cálculo do aplicativo." });
    }
    var pw = p.fontes.power;
    if (pw) {
      d.subsecao("ET0 e chuva no ponto");
      if (p.et0) {
        var e0 = p.et0, anos = (finito(e0.inicio) ? e0.inicio : ND) + " a " + (finito(e0.fim) ? e0.fim : ND);
        var corrigida = e0.meses.some(function (m) { return m && m.fator !== null; });   // há estação do INMET a até 250 km em algum mês
        var emMm = function (x) { return finito(x) ? numero(x, 0) + " mm" : ND; };
        d.paragrafo(com(com("A ET0 de referência pode ser preenchida com as médias mensais no ponto, de " + anos + ", calculadas com os dados da NASA POWER", cc("web:nasa")) +
          " pelo método de Penman-Monteith da FAO-56", cc("min:fao56")) + (corrigida ? com(", com o vento e um fator mensal das estações automáticas do INMET mais próximas", cc("inmet")) : "") +
          ". No ano médio são " + emMm(e0.total_et0_mm) + " de ET0" + (corrigida ? " (seriam " + emMm(e0.total_et0_nasa_mm) + " sem a correção pelas estações)" : "") + " e " + emMm(e0.total_chuva_mm) +
          " de chuva. " + e0.aviso + " A ET0 entra na calculadora como estimativa editável, e a chuva efetiva é escolha de quem faz o projeto.");
        var lsP = e0.meses.map(function (m, i) {
          return [MESES[i]].concat(corrigida ? [m ? numero(m.et0_nasa_mm, 1) : ND] : [], [m ? numero(m.et0_mm, 1) : ND, m ? numero(m.chuva_mm, 1) : ND]);
        });
        lsP.push([{ t: "Ano", negrito: true }].concat((corrigida ? [e0.total_et0_nasa_mm] : []).concat([e0.total_et0_mm, e0.total_chuva_mm]).map(function (x) { return { t: numero(x, 1), negrito: true }; })));
        tabela(corrigida ? [{ t: "Mês", w: 0.25 }, { t: "ET0 sem correção (mm)", w: 0.25, a: "d" }, { t: "ET0 corrigida (mm)", w: 0.25, a: "d" }, { t: "Chuva (mm)", w: 0.25, a: "d" }] :
          [{ t: "Mês", w: 0.34 }, { t: "ET0 (mm)", w: 0.33, a: "d" }, { t: "Chuva (mm)", w: 0.33, a: "d" }], lsP, {
          titulo: "ET0 e chuva mensais no ponto, médias de " + anos,
          fonte: "NASA POWER, consulta de " + dataHoraUTC(pw.consultado_em) + (corrigida ? "; INMET, estações automáticas" : "") + "; ET0 calculada pelo aplicativo (FAO-56)." });
      } else d.paragrafo("A consulta à NASA POWER de " + dataHoraUTC(pw.consultado_em) + " não deu a ET0 (" + motivoFalha(pw) + ").");
    }

    // ---- 7 viabilidade e cenários ----
    d.secao("Viabilidade e cenários");
    var vb = p.viab;
    if (!vb) d.paragrafo("Calculadora não preenchida no dossiê: a viabilidade e os cenários não foram calculados (seção 10).");
    else if (vb.erro) d.paragrafo("Os dados guardados da calculadora de viabilidade não passam na validação: " + texto(vb.erro, 300) + ".");
    else {
      var v = vb.resultado;
      d.subsecao("Fluxo de caixa e indicadores");
      var tirTexto = finito(v.tir) ? pct(v.tir, 2) + " por período" : "indefinida (" + (MOTIVO_TIR[v.tir_motivo] || "sem cálculo") + ")";
      d.paragrafo("O fluxo do projeto em cada período é a receita menos o custo e o investimento; o do mutuário soma a liberação do crédito " +
        "e desconta o serviço da dívida. À taxa de " + pctCurto(v.taxa) + " por período, o valor presente líquido (VPL) do projeto é " +
        numero(v.vpl, 2) + " e a taxa interna de retorno (TIR) é " + tirTexto + ". O payback simples é de " +
        (finito(v.payback) ? periodos(v.payback, 2) : "mais que o horizonte do projeto") + ", e o descontado, de " +
        (finito(v.payback_descontado) ? periodos(v.payback_descontado, 2) : "mais que o horizonte do projeto") + ". " +
        (finito(v.dscr_min) ? "O menor índice de cobertura do serviço da dívida (DSCR) é " + numero(v.dscr_min, 2) +
          (v.dscr_abaixo_de_1.length ? ", abaixo de 1 nos períodos " + emLista(v.dscr_abaixo_de_1.map(String)) : "") + ". " :
          "Não há serviço da dívida informado, e o DSCR não se aplica. ") +
        "Os valores estão na moeda e na unidade de período informadas no dossiê.");
      tabela([{ t: "Período", w: 0.12 }, { t: "Receita", w: 0.176, a: "d" }, { t: "Custo", w: 0.176, a: "d" }, { t: "Investimento", w: 0.176, a: "d" },
        { t: "Liberação do crédito", w: 0.176, a: "d" }, { t: "Serviço da dívida", w: 0.176, a: "d" }], v.periodos.map(function (x) {
        return [String(x.t), numero(x.receita, 2), numero(x.custo, 2), numero(x.investimento, 2), numero(x.liberacao, 2), numero(x.servico_divida, 2)];
      }), { titulo: "Fluxo de caixa informado por período", fonte: "dados informados no dossiê." });
      tabela([{ t: "Período", w: 0.12 }, { t: "Fluxo do projeto", w: 0.22, a: "d" }, { t: "Caixa disponível", w: 0.22, a: "d" },
        { t: "Fluxo do mutuário", w: 0.22, a: "d" }, { t: "DSCR", w: 0.22, a: "d" }], v.periodos.map(function (x) {
        return [String(x.t), numero(x.fluxo_projeto, 2), numero(x.caixa_disponivel, 2), numero(x.fluxo_mutuario, 2), finito(x.dscr) ? numero(x.dscr, 2) : NA];
      }), { titulo: "Fluxos e cobertura do serviço da dívida por período", fonte: "cálculo do aplicativo com os dados do dossiê." });
      if (vb.cenarios && vb.cenarios.length) {
        d.subsecao("Cenários");
        d.paragrafo("A " + proximo("Tabela") + " refaz os indicadores com as variações de cada cenário. As variações são sugestões editáveis " +
          "do aplicativo: não são regra nem limite para a decisão de crédito.");
        tabela([{ t: "Cenário", w: 0.3 }, { t: "Variações", w: 0.28 }, { t: "VPL", w: 0.15, a: "d" }, { t: "TIR", w: 0.13, a: "d" },
          { t: "DSCR mínimo", w: 0.14, a: "d" }], vb.cenarios.map(function (c) {
          var vs = [];
          if (c.preco) vs.push("preço " + variacao(c.preco));
          if (c.producao) vs.push("produção " + variacao(c.producao));
          if (c.custo) vs.push("custo " + variacao(c.custo));
          if (c.atraso) vs.push("receita com " + periodos(c.atraso, 0) + " de atraso");
          return [c.nome, vs.join("; ") || "nenhuma", numero(c.vpl, 2), finito(c.tir) ? pct(c.tir, 2) : NA, finito(c.dscr_min) ? numero(c.dscr_min, 2) : NA];
        }), { titulo: "Cenários de sensibilidade do projeto", fonte: "cálculo do aplicativo com os dados do dossiê." });
      } else if (vb.erroCenarios) d.paragrafo("Os cenários guardados não passam na validação: " + texto(vb.erroCenarios, 300) + ".");
    }
    var sgsPresentes = SERIES.filter(function (n) { return objeto(p.fontes["sgs_" + n]); });
    if (sgsPresentes.length) {
      d.subsecao("Taxas de referência");
      d.paragrafo(com("Como referência, a " + proximo("Tabela") + " traz o último valor de cada série consultada no Sistema Gerenciador de " +
        "Séries Temporais do Banco Central", cc("web:sgs")) + ". As taxas não entram no cálculo da viabilidade, que usa a taxa informada.");
      var falhas = [];
      tabela([{ t: "Série", w: 0.12 }, { t: "Nome", w: 0.5 }, { t: "Último valor", w: 0.2, a: "d" }, { t: "Data", w: 0.18, a: "d" }],
        sgsPresentes.map(function (n) {
          var f = p.fontes["sgs_" + n], info = Agro.SERIES_SGS[n] || { nome: "série " + n, unidade: "" }, u = ok(f) ? f.resultado.ultimo : null;
          if (!ok(f)) falhas.push("série " + n + ": " + motivoFalha(f) + ", consulta de " + dataHoraUTC(f.consultado_em));
          return [n, info.nome, objeto(u) && finito(u.valor) ? numero(u.valor, 2) + (/^%/.test(info.unidade) ? "" : " ") + info.unidade : ND,
            objeto(u) ? dataBR(u.data) : ND];
        }), { titulo: "Taxas de referência do Banco Central do Brasil (SGS)", fonte: "Banco Central do Brasil, SGS.",
          notas: falhas.length ? ["a consulta falhou: " + falhas.join("; ") + "."] : [] });
    }
    var pam = p.fontes.pam;
    if (pam) {
      d.subsecao("Produção agrícola do município");
      if (ok(pam)) {
        var rp = pam.resultado, anos = Array.isArray(rp.anos) ? rp.anos.filter(function (a) { return typeof a === "string"; }) : [];
        var produtos = (Array.isArray(rp.produtos) ? rp.produtos : []).filter(objeto);
        d.paragrafo(com("A Produção Agrícola Municipal do IBGE", cc("web:pam")) + " dá o histórico de " + (anos.length ? anos[0] + " a " +
          anos[anos.length - 1] : ND) + " em " + (texto(rp.municipio, 80) || ND) + ". A " + proximo("Tabela") + " resume o rendimento dos anos com " +
          "colheita. " + texto(rp.nota, 300));
        if (produtos.length) {
          tabela([{ t: "Produto", w: 0.22 }, { t: "Anos com rendimento", w: 0.15, a: "d" }, { t: "Rendimento médio (kg/ha)", w: 0.15, a: "d" },
            { t: "Mínimo e máximo (kg/ha)", w: 0.17, a: "d" }, { t: "CV (%)", w: 0.09, a: "d" }, { t: "Anos sem colheita", w: 0.22 }],
            produtos.map(function (x) {
              var rd = objeto(x.rendimento) ? x.rendimento : null, sem = Array.isArray(x.anos_sem_colheita) ? x.anos_sem_colheita : [];
              var semPlantio = anos.length > 0 && anos.every(function (a) {
                return objeto(x.valores) && objeto(x.valores[a]) && x.valores[a].area_plantada_ha === 0;
              });
              return [texto(x.nome, 80) || ND, rd ? rd.anos + " de " + anos.length : "0 de " + anos.length, rd ? numero(rd.media, 0) : ND,
                rd ? numero(rd.min, 0) + "–" + numero(rd.max, 0) : ND, rd && finito(rd.cv_pct) ? numero(rd.cv_pct, 1) : NA,
                sem.length ? sem.join(", ") : rd ? "nenhum" : semPlantio ? "sem área plantada no período" : ND];
            }), { titulo: "Rendimento das lavouras em " + (texto(rp.municipio, 80) || ND) + ", " + (anos.length ? anos[0] + " a " + anos[anos.length - 1] : ND),
              fonte: "IBGE, Produção Agrícola Municipal, consulta de " + dataHoraUTC(pam.consultado_em) + "." });
        }
      } else d.paragrafo("A consulta à Produção Agrícola Municipal de " + dataHoraUTC(pam.consultado_em) + " falhou (" + motivoFalha(pam) + ").");
    }

    // ---- 8 fontes consultadas ----
    d.secao("Fontes consultadas");
    var consultas = [];
    if (p.lev) {
      var rs = (Array.isArray(p.lev.resultados) ? p.lev.resultados : []).filter(objeto);
      var okCam = rs.filter(function (x) { return x.situacao === "ok" || x.situacao === "sem_dados"; }).length;
      consultas.push(["Levantamento do território do ponto (seção 3)", rs.map(function (x) {
        var notas = (x.situacao === "ok" ? [] : [x.situacao === "sem_dados" ? "sem valor no ponto" : "sem resposta"])
          .concat(x.consulta_em ? ["consulta de " + dataHoraUTC(x.consulta_em)] : []);
        return (texto(x.camada, 80) || texto(x.id, 40)) + (notas.length ? " (" + notas.join("; ") + ")" : "");
      }).join("; ") || ND, dataHoraUTC(p.lev.quando) + "; " + okCam + " de " + rs.length + " camadas com resposta"]);
    }
    ["lista_mma", "power", "soilgrids", "pam"].concat(SERIES.map(function (n) { return "sgs_" + n; })).forEach(function (id) {
      var f = p.fontes[id];
      if (!objeto(f)) return;
      var serie = id.indexOf("sgs_") === 0 ? id.slice(4) : null;
      var nome = serie ? "BCB, SGS " + serie + " (" + (Agro.SERIES_SGS[serie] ? Agro.SERIES_SGS[serie].nome : "série") + ")" : ROTULO_FONTE[id];
      consultas.push([com(nome, ok(f) ? cc(serie ? "web:sgs" : REF_ONLINE[id]) : ""), urlSegura(f.url) || ND,
        dataHoraUTC(f.consultado_em) + "; " + situacaoConsulta(id, f)]);
    });
    if (consultas.length) {
      d.paragrafo("O " + proximo("Quadro") + " lista o levantamento do território e as consultas online guardadas no dossiê, com o endereço, " +
        "a data e a situação de cada uma. Consulta que falhou não vira ausência de restrição.");
      tabela([{ t: "Fonte", w: 0.28 }, { t: "Endereço ou serviço consultado", w: 0.42 }, { t: "Data e situação", w: 0.3 }], consultas, {
        tipo: "Quadro", titulo: "Consultas registradas no dossiê " + p.codigo, fonte: "registros do dossiê; horas em UTC." });
    } else d.paragrafo("Nenhuma consulta registrada no dossiê: sem levantamento do território e sem consultas online.");

    // ---- 9 parecer técnico ----
    d.secao("Parecer técnico");
    d.paragrafo("O aplicativo não preenche esta seção. O parecer é do profissional habilitado, que confere as evidências com as cláusulas, " +
      "revisa a triagem e os cálculos e decide o que encaminhar à instituição financeira.");
    d.tabela([{ t: "Texto do parecer", w: 1 }], [["\n\n\n\n\n\n\n\n\n\n\n\n"]], { tipo: "Quadro", titulo: "Parecer técnico, a preencher pelo " +
      "profissional habilitado" });
    d.pares([["Local e data", "\n"], ["Profissional habilitado", "\n"], ["Registro no conselho", "\n"], ["Assinatura", "\n\n\n"]],
      { titulo: "Identificação e assinatura do profissional habilitado", w1: 0.3 });

    // ---- 10 seções não elaboradas (A14) ----
    d.secao("Seções não elaboradas");
    var faltam = CALCULADORAS.filter(function (c) { return !objeto(p.d.calculos[c[0]]); }).map(function (c) { return c[2]; });
    d.paragrafo("As partes do laudo técnico completo listadas abaixo não são elaboradas pelo aplicativo e ficam a cargo do profissional " +
      "habilitado e da instituição financeira" + (faltam.length ? ", assim como as calculadoras não preenchidas no dossiê" : "") + ":");
    d.alineas(NAO_ELABORADAS.concat(faltam));

    // ---- referências (NBR 6023) ----
    d.tituloCentral("REFERÊNCIAS", { sumario: true });
    d.referencias(cit.lista());

    d.finalizar({ capa: true, cabeca: "Dossiê " + p.codigo,
      pe: (app.autor || "") + (app.orcid ? " · ORCID " + app.orcid : "") + " · " + nomeApp + (versao ? " " + versao : "") });
    // a marca MINUTA no alto e ao centro de todas as páginas, na linha da paginação
    var yCab = R.ABNT.direita + d.P * 0.75;
    for (var i = 0; i < doc.numeroDePaginas(); i++) {
      doc.irParaPagina(i);
      doc.texto(M + W / 2, yCab, "MINUTA", { tam: d.P, negrito: true, cor: VERMELHO, alinhar: "centro" });
    }
    return { bytes: doc.bytes(), refs: cit.lista() };
  }

  function motivoFalha(f) {
    var r = objeto(f) && objeto(f.resultado) ? f.resultado : null;
    return r ? texto(r.motivo, 200) || "sem motivo registrado" : "resposta não registrada";
  }

  function contados(lista, um, varios) { var n = Array.isArray(lista) ? lista.length : 0; return n + " " + (n === 1 ? um : varios); }
  function situacaoConsulta(id, f) {
    if (!ok(f)) return "falha: " + motivoFalha(f);
    var r = f.resultado;
    if (id === "lista_mma") return r.consta === true ? "consta da lista" : r.consta === false ? "não consta" : "ok";
    if (id === "power") return finito(r.inicio) && finito(r.fim) ? "ok, " + (r.fim - r.inicio + 1) + " anos (" + r.inicio + " a " + r.fim + ")" : "ok";
    if (id === "pam") return "ok, " + contados(r.produtos, "produto", "produtos");
    if (id.indexOf("sgs_") === 0) return "ok, " + contados(r.valores, "valor", "valores");
    return "ok";
  }

  // ------------------------------------------------------------------- entrada --
  /* Duas passadas: a primeira descobre o que o texto citou; a segunda desenha com as letras dos autores e anos repetidos. */
  function montar(ctx) {
    var p = preparar(ctx), cat = catalogo(p);
    var usadas = desenhar(p, extrasDe(cat, {})).refs.map(function (x) { return x.id; });
    return desenhar(p, extrasDe(cat, letras(cat, usadas)));
  }

  function minutaPDF(ctx) { return montar(ctx).bytes; }
  function referencias(ctx) { return montar(ctx).refs; }

  return { minutaPDF: minutaPDF, referencias: referencias, numero: numero };
});
