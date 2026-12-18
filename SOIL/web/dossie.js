/*
 * GeoMaker Solo – dossiê de triagem para crédito rural no aparelho (docs/AGROTERRITORIAL_ESPEC.md, seções 6 e 11.1).
 *
 * Operações puras sobre o dossiê: criar, mudar a operação e o perfil, guardar o levantamento do ponto, anexar evidências
 * (só tipo, SHA-256, tamanho e data), registrar os requisitos, os requisitos do edital, as calculadoras e as consultas
 * online. Sem rede, relógio nem tela: o app passa a hora (ISO 8601 com fuso) e o registro de normas.
 *
 * Toda função que muda o dossiê devolve uma cópia nova, passada por normalizar, que guarda só as chaves da seção 6: nome
 * de arquivo, nome de pessoa, CPF ou CNPJ não chegam ao banco, à exportação nem à minuta. As regras ficam em GeoAgro;
 * nada aqui aprova crédito.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./agro.js"));
  else raiz.GeoDossie = fabrica(raiz.GeoAgro);
})(typeof self !== "undefined" ? self : this, function (Agro) {
  "use strict";

  var ESQUEMA = "geomaker-dossie-1";
  var FONTES = ["lista_mma", "power", "soilgrids", "pam", "sgs_432", "sgs_433", "sgs_13522", "sgs_20770"];
  var CALCULOS = ["solo", "irrigacao", "viabilidade"];
  var CAMPOS_OPERACAO = ["data", "recursos", "finalidade", "modulos_fiscais", "coletivo"];
  var CAMPOS_REGISTRO = ["estado", "evidencias", "conferido", "justificativa"];
  var RECURSOS = ["controlados", "direcionados", "outros"];
  var RE_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
  var RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
  var RE_SHA256 = /^[0-9a-f]{64}$/;
  var RE_ALEATORIO = /^[0-9a-f]{6}$/;
  var RE_ID = /^dos-(\d{8})-([0-9a-f]{6})$/;
  var RE_EXTRA = /^edital-(\d+)$/;

  function erro(msg) { throw new Error(msg); }
  function objeto(x) { return x !== null && typeof x === "object" && !Array.isArray(x); }
  function tem(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function finito(x) { return typeof x === "number" && isFinite(x); }
  function copia(x) { return x === undefined ? null : JSON.parse(JSON.stringify(x)); }
  function texto(x) { return typeof x === "string" ? x.trim() : ""; }
  function textoOuNulo(x) { return typeof x === "string" ? x : null; }

  function horaValida(v) { return typeof v === "string" && RE_HORA.test(v) && Agro.dataValida(v.slice(0, 10)); }
  function hora(v, rotulo) {
    if (!horaValida(v)) erro(rotulo + ": use ISO 8601 com fuso");
    return v;
  }
  function dataValida(v) { return typeof v === "string" && RE_DATA.test(v) && Agro.dataValida(v); }

  function registroValido(registro) {
    if (!objeto(registro) || !Array.isArray(registro.perfis)) erro("registro de normas ausente");
    return registro;
  }
  function perfilDe(registro, id) {
    var achado = null;
    registroValido(registro).perfis.forEach(function (p) { if (objeto(p) && p.id === id) achado = p; });
    if (!achado) erro("perfil desconhecido: " + id);
    return achado;
  }

  // ------------------------------------------------------------------ normalizar --
  function operacaoLimpa(o) {
    o = objeto(o) ? o : {};
    return {
      data: dataValida(o.data) ? o.data : null,
      recursos: RECURSOS.indexOf(o.recursos) >= 0 ? o.recursos : null,
      finalidade: typeof o.finalidade === "string" && o.finalidade ? o.finalidade : null,
      modulos_fiscais: finito(o.modulos_fiscais) && o.modulos_fiscais > 0 ? o.modulos_fiscais : null,
      coletivo: typeof o.coletivo === "boolean" ? o.coletivo : null
    };
  }

  function evidenciaLimpa(e) {
    return { id: e.id, tipo: textoOuNulo(e.tipo), sha256: textoOuNulo(e.sha256), bytes: finito(e.bytes) ? e.bytes : null,
      anexado_em: textoOuNulo(e.anexado_em) };
  }

  function listaDeIds(lista) {
    var out = [];
    (Array.isArray(lista) ? lista : []).forEach(function (x) { if (typeof x === "string" && x && out.indexOf(x) < 0) out.push(x); });
    return out;
  }

  function registroLimpo(r) {
    return { estado: typeof r.estado === "string" && r.estado ? r.estado : null, evidencias: listaDeIds(r.evidencias),
      conferido_em: typeof r.conferido_em === "string" && r.conferido_em ? r.conferido_em : null,
      justificativa: typeof r.justificativa === "string" ? r.justificativa : "" };
  }

  function extraLimpo(x) {
    return { id: x.id, titulo: typeof x.titulo === "string" ? x.titulo : "", base: typeof x.base === "string" ? x.base : "",
      resumo: typeof x.resumo === "string" ? x.resumo : "" };
  }

  /* Só as chaves da seção 6, em todos os níveis; o que mais vier é descartado. Dossiê de outra versão sai completo. */
  function normalizar(d) {
    if (!objeto(d)) erro("dossiê inválido");
    var requisitos = {}, calculos = {}, fontes = {};
    if (objeto(d.requisitos)) {
      Object.keys(d.requisitos).forEach(function (k) { if (k && objeto(d.requisitos[k])) requisitos[k] = registroLimpo(d.requisitos[k]); });
    }
    CALCULOS.forEach(function (k) { calculos[k] = objeto(d.calculos) && objeto(d.calculos[k]) ? copia(d.calculos[k]) : null; });
    if (objeto(d.fontes)) {
      FONTES.forEach(function (k) {
        var f = d.fontes[k];
        if (!objeto(f)) return;
        fontes[k] = { url: textoOuNulo(f.url), consultado_em: textoOuNulo(f.consultado_em), resultado: objeto(f.resultado) ? copia(f.resultado) : null };
      });
    }
    return {
      id: textoOuNulo(d.id), criado_em: textoOuNulo(d.criado_em), atualizado_em: textoOuNulo(d.atualizado_em), perfil: textoOuNulo(d.perfil),
      operacao: operacaoLimpa(d.operacao),
      analise_id: typeof d.analise_id === "string" && d.analise_id ? d.analise_id : null,
      levantamento: objeto(d.levantamento) ? copia(d.levantamento) : null,
      perfil_revisado_em: typeof d.perfil_revisado_em === "string" && d.perfil_revisado_em ? d.perfil_revisado_em : null,
      evidencias: (Array.isArray(d.evidencias) ? d.evidencias : []).filter(function (e) { return objeto(e) && typeof e.id === "string" && e.id; })
        .map(evidenciaLimpa),
      requisitos: requisitos,
      extras: (Array.isArray(d.extras) ? d.extras : []).filter(function (x) { return objeto(x) && typeof x.id === "string" && x.id; })
        .map(extraLimpo),
      calculos: calculos,
      fontes: fontes
    };
  }

  /* Aplica a mudança numa cópia limpa e marca a hora da gravação. */
  function mudar(d, agora, f) {
    var n = normalizar(d);
    hora(agora, "hora da alteração");
    f(n);
    n.atualizado_em = agora;
    return normalizar(n);
  }

  // ------------------------------------------------------------- criar e código --
  function novo(perfil, agora, aleatorio, registro) {
    registroValido(registro);
    perfilDe(registro, perfil);
    if (typeof aleatorio !== "string" || !RE_ALEATORIO.test(aleatorio)) erro("sufixo sorteado: use 6 dígitos hexadecimais minúsculos");
    hora(agora, "hora da criação");
    return normalizar({ id: "dos-" + agora.slice(0, 10).replace(/-/g, "") + "-" + aleatorio, criado_em: agora, atualizado_em: agora,
      perfil: perfil });
  }

  function codigo(d) {
    var m = objeto(d) && typeof d.id === "string" ? RE_ID.exec(d.id) : null;
    if (!m) erro("dossiê sem identificador válido");
    return "GMS-DC-" + m[1] + "-" + m[2].toUpperCase();
  }

  // ------------------------------------------------------------ operação e perfil --
  function valorOperacao(k, v, registro) {
    if (v === undefined || v === null || v === "") return null;
    if (k === "data") {
      if (!dataValida(v)) erro("data da operação: use uma data válida no formato AAAA-MM-DD");
      return v;
    }
    if (k === "recursos") {
      if (RECURSOS.indexOf(v) < 0) erro("recursos: controlados, direcionados, outros ou nulo");
      return v;
    }
    if (k === "finalidade") {
      var ids = (Array.isArray(registro.finalidades) ? registro.finalidades : []).map(function (f) { return objeto(f) ? f.id : null; });
      if (typeof v !== "string" || ids.indexOf(v) < 0) erro("finalidade desconhecida: " + v);
      return v;
    }
    if (k === "modulos_fiscais") {
      if (!finito(v) || v <= 0) erro("módulos fiscais: informe um número maior que zero, ou deixe vazio para usar o do CAR do ponto");
      return v;
    }
    if (typeof v !== "boolean") erro("CAR coletivo: use verdadeiro, falso ou nulo");
    return v;
  }

  function operacao(d, campos, agora, registro) {
    registroValido(registro);
    if (!objeto(campos)) erro("operação: informe um objeto");
    var valores = {};
    Object.keys(campos).forEach(function (k) {
      if (CAMPOS_OPERACAO.indexOf(k) < 0) erro("campo da operação desconhecido: " + k);
      valores[k] = valorOperacao(k, campos[k], registro);
    });
    return mudar(d, agora, function (n) { Object.keys(valores).forEach(function (k) { n.operacao[k] = valores[k]; }); });
  }

  /* A conferência do perfil valia para o anterior: troca o perfil e apaga a revisão. Os registros ficam. */
  function perfil(d, id, agora, registro) {
    perfilDe(registro, id);
    return mudar(d, agora, function (n) { n.perfil = id; n.perfil_revisado_em = null; });
  }

  function revisarPerfil(d, sim, agora) {
    if (typeof sim !== "boolean") erro("revisão do perfil: use verdadeiro ou falso");
    return mudar(d, agora, function (n) { n.perfil_revisado_em = sim ? agora : null; });
  }

  // ------------------------------------------------------------------------ ponto --
  function ponto(d, analiseId, levantamento, agora) {
    if (levantamento !== null && levantamento !== undefined) {
      if (typeof analiseId !== "string" || !analiseId.trim()) erro("análise: informe o identificador da análise do ponto");
      if (!objeto(levantamento) || !Array.isArray(levantamento.resultados)) erro("levantamento inválido: use o levantamento do território");
    }
    return mudar(d, agora, function (n) {
      var com = objeto(levantamento);
      n.analise_id = com ? analiseId.trim() : null;
      n.levantamento = com ? copia(levantamento) : null;
    });
  }

  // ------------------------------------------------------------------- evidências --
  function evidenciaValida(ev) {
    return objeto(ev) && typeof ev.tipo === "string" && ev.tipo !== "" && typeof ev.sha256 === "string" && RE_SHA256.test(ev.sha256) &&
      ev.id === "ev-" + ev.sha256.slice(0, 12) && finito(ev.bytes) && Math.floor(ev.bytes) === ev.bytes && ev.bytes >= 1 &&
      horaValida(ev.anexado_em);
  }

  /* O mesmo arquivo (mesmo SHA-256) é uma evidência só: a primeira anexação vale. */
  function anexar(d, ev, agora) {
    if (!evidenciaValida(ev)) erro("evidência inválida: use a saída de GeoAgro.evidencia");
    var atual = normalizar(d);
    if (atual.evidencias.some(function (e) { return e.id === ev.id; })) return { dossie: atual, nova: false };
    return { dossie: mudar(atual, agora, function (n) { n.evidencias.push(evidenciaLimpa(ev)); }), nova: true };
  }

  function remover(d, evId, agora) {
    var atual = normalizar(d);
    if (!atual.evidencias.some(function (e) { return e.id === evId; })) erro("evidência não encontrada: " + evId);
    return mudar(atual, agora, function (n) {
      n.evidencias = n.evidencias.filter(function (e) { return e.id !== evId; });
      Object.keys(n.requisitos).forEach(function (k) {
        n.requisitos[k].evidencias = n.requisitos[k].evidencias.filter(function (e) { return e !== evId; });
      });
    });
  }

  // -------------------------------------------------------------------- registros --
  function registrar(d, reqId, campos, agora) {
    var id = texto(reqId);
    if (!id) erro("requisito sem identificador");
    if (!objeto(campos)) erro("registro do requisito: informe um objeto");
    var atual = normalizar(d), anexadas = atual.evidencias.map(function (e) { return e.id; });
    Object.keys(campos).forEach(function (k) { if (CAMPOS_REGISTRO.indexOf(k) < 0) erro("campo do requisito desconhecido: " + k); });
    var estado = campos.estado;
    if (tem(campos, "estado") && estado !== null && estado !== undefined && estado !== "" && Agro.ESTADOS.indexOf(estado) < 0) {
      erro("estado desconhecido (" + id + "): " + estado);
    }
    var evidencias = null;
    if (tem(campos, "evidencias")) {
      if (!Array.isArray(campos.evidencias)) erro("evidências: informe uma lista de identificadores");
      evidencias = [];
      campos.evidencias.forEach(function (e) {
        if (anexadas.indexOf(e) < 0) erro("evidência não anexada ao dossiê: " + e);
        if (evidencias.indexOf(e) < 0) evidencias.push(e);
      });
    }
    if (tem(campos, "conferido") && typeof campos.conferido !== "boolean") erro("conferido: use verdadeiro ou falso");
    if (tem(campos, "justificativa") && typeof campos.justificativa !== "string") erro("justificativa: use um texto");
    return mudar(atual, agora, function (n) {
      var r = n.requisitos[id] || { estado: null, evidencias: [], conferido_em: null, justificativa: "" };
      if (tem(campos, "estado")) r.estado = estado ? estado : null;
      if (evidencias !== null) r.evidencias = evidencias;
      if (tem(campos, "conferido")) r.conferido_em = campos.conferido ? agora : null;
      if (tem(campos, "justificativa")) r.justificativa = campos.justificativa.trim();
      n.requisitos[id] = r;
    });
  }

  // ------------------------------------------------------- requisitos do edital --
  function adicionarExtra(d, campos, agora) {
    if (!objeto(campos)) erro("requisito do edital: informe título, cláusula e resumo");
    ["titulo", "base", "resumo"].forEach(function (k) {
      if (campos[k] !== undefined && campos[k] !== null && typeof campos[k] !== "string") erro("requisito do edital: use texto em " + k);
    });
    var titulo = texto(campos.titulo);
    if (!titulo) erro("requisito do edital: informe o título");
    return mudar(d, agora, function (n) {
      var maior = 0;
      n.extras.forEach(function (x) { var m = RE_EXTRA.exec(x.id); if (m && Number(m[1]) > maior) maior = Number(m[1]); });
      n.extras.push({ id: "edital-" + (maior + 1), titulo: titulo, base: texto(campos.base), resumo: texto(campos.resumo) });
    });
  }

  function removerExtra(d, id, agora) {
    var atual = normalizar(d);
    if (!atual.extras.some(function (x) { return x.id === id; })) erro("requisito do edital não encontrado: " + id);
    return mudar(atual, agora, function (n) {
      n.extras = n.extras.filter(function (x) { return x.id !== id; });
      delete n.requisitos[id];
    });
  }

  // ------------------------------------------------------- calculadoras e fontes --
  function calculo(d, tipo, valor, agora) {
    if (CALCULOS.indexOf(tipo) < 0) erro("cálculo desconhecido: " + tipo);
    if (valor !== null && !objeto(valor)) erro("cálculo: informe um objeto ou nulo");
    return mudar(d, agora, function (n) { n.calculos[tipo] = valor === null ? null : copia(valor); });
  }

  /* Cada consulta online, com sucesso ou não: endereço, hora e o resultado lido (seção 10). */
  function fonte(d, id, url, consultadoEm, resultado, agora) {
    if (FONTES.indexOf(id) < 0) erro("fonte desconhecida: " + id);
    if (typeof url !== "string" || url.indexOf("https://") !== 0) erro("endereço da consulta: use https");
    hora(consultadoEm, "hora da consulta");
    if (!objeto(resultado)) erro("resultado da consulta: informe um objeto");
    return mudar(d, agora, function (n) { n.fontes[id] = { url: url, consultado_em: consultadoEm, resultado: copia(resultado) }; });
  }

  // ------------------------------------------------------------ levantamento --
  /* Entre os registros de território do ponto, o mais recente que consultou a camada do CAR; sem nenhum, o mais recente. */
  function escolherLevantamento(levantamentos, pontoId) {
    var doPonto = (Array.isArray(levantamentos) ? levantamentos : []).filter(function (x) {
      return objeto(x) && x.tipo === "territorio" && x.ponto === pontoId && objeto(x.resultado);
    });
    function quando(x) { return typeof x.consultado_em === "string" ? x.consultado_em : textoOuNulo(x.resultado.quando) || ""; }
    doPonto.sort(function (a, b) { return quando(a) < quando(b) ? 1 : quando(a) > quando(b) ? -1 : 0; });
    function comCar(x) {
      return Array.isArray(x.resultado.resultados) && x.resultado.resultados.some(function (r) { return objeto(r) && r.id === "car"; });
    }
    var comCamada = doPonto.filter(comCar);
    return comCamada.length ? comCamada[0] : doPonto.length ? doPonto[0] : null;
  }

  // ------------------------------------------------------------------ exportar --
  function exportar(d, avaliacao, registro, app, agora, aparelho) {
    registroValido(registro);
    hora(agora, "hora da exportação");
    if (!objeto(avaliacao) || !objeto(avaliacao.resultado)) erro("avaliação do dossiê ausente");
    var r = avaliacao.resultado;
    return {
      esquema: ESQUEMA, gerado_em: agora, app_versao: objeto(app) ? textoOuNulo(app.versao) : null,
      aparelho: typeof aparelho === "string" ? aparelho : null,
      registro_normas: { versao: textoOuNulo(registro.versao), conferido_em: textoOuNulo(registro.conferido_em) },
      dossie: normalizar(d),
      avaliacao: { situacao: r.situacao, relatorio: r.relatorio, motivo_situacao: r.motivo_situacao === undefined ? null : r.motivo_situacao,
        pendentes: copia(r.pendentes), motivos: copia(r.motivos), bloqueios: copia(r.bloqueios), contagem: copia(r.contagem),
        nota: textoOuNulo(r.nota) }
    };
  }

  return {
    ESQUEMA: ESQUEMA, ESTADOS: Agro.ESTADOS, FONTES: FONTES, CALCULOS: CALCULOS, RECURSOS: RECURSOS,
    novo: novo, codigo: codigo, operacao: operacao, perfil: perfil, revisarPerfil: revisarPerfil, ponto: ponto, anexar: anexar,
    remover: remover, registrar: registrar, adicionarExtra: adicionarExtra, removerExtra: removerExtra, calculo: calculo, fonte: fonte,
    normalizar: normalizar, escolherLevantamento: escolherLevantamento, exportar: exportar
  };
});
