/*
 * GeoMaker Solo – cartão "Água no solo e irrigação" (docs/AGUA_SOLO_ESPEC.md, 6.1, I1 a I5).
 *
 * Junta a análise, a resposta de campo, o mapa de solos, o laboratório e o que a pessoa digitou na entrada de GeoAgua.avaliar,
 * recalcula a cada mudança e mostra a decisão, as lâminas, a evaporação, os sais e os alertas. As frases da decisão e do risco são
 * as do laudo (GeoRelatorio.agua), para a tela e o PDF dizerem o mesmo. As funções puras devolvem HTML ou dados; `iniciar` liga o
 * cartão à página e à loja "agua". Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./agua.js"), require("./relatorio.js"), require("./telas.js"));
  else raiz.GeoTelaAgua = fabrica(raiz.GeoAgua, raiz.GeoRelatorio, raiz.GeoTelas);
})(typeof self !== "undefined" ? self : this, function (Agua, R, Telas) {
  "use strict";

  var S = R.agua, fmt = R.fmt, pct = R.pct, esc = Telas.esc;
  var FASES = [["inicial", "Inicial"], ["intermediaria", "Intermediária"], ["final", "Final"]];
  // fases do Boletim 56 da FAO, capítulo 5
  var AJUDA_FASE = "<b>Inicial</b>: do plantio até as plantas cobrirem cerca de 10% do chão.<br><b>Intermediária</b>: da lavoura fechada até o começo da maturação, " +
    "quando ela mais gasta água.<br><b>Final</b>: do começo da maturação à colheita.<br>Enquanto a lavoura cresce e fecha, use a intermediária: a conta fica do lado da maior necessidade.";
  var CAMPOS_SOLO = [["areia", "Areia (g/kg)"], ["silte", "Silte (g/kg)"], ["argila", "Argila (g/kg)"], ["cees", "CE do extrato do solo (dS/m)"], ["pst", "Sódio trocável, PST (%)"],
    ["zr", "Profundidade das raízes, Zr (m)"]];
  var CAMPOS_AGUA = [["ecw", "CE da água (dS/m)"], ["ras", "RAS da água, (mmol/L)<sup>0,5</sup>"]];
  var TITULO = { irrigar: "Irrigar", aguardar: "Aguardar", medir: "Medir a umidade antes de irrigar", indeterminada: "Sem decisão" };

  // ---------------------------------------------------------------------- entrada --
  /* Os campos como foram digitados; vazio é ausência, e não zero. */
  function vazios() { return { areia: "", silte: "", argila: "", fase: "intermediaria", sistema: "", ecw: "", ras: "", cees: "", pst: "", zr: "" }; }
  /* "1,2" → 1,2; vazio → null; texto que não é número → NaN, que GeoAgua recusa com o nome do campo. */
  function numero(texto) {
    var t = String(texto === null || texto === undefined ? "" : texto).trim();
    return t === "" ? null : Number(t.replace(",", "."));
  }
  /* A argila do laboratório (em %) vale no cartão, em g/kg, até a pessoa digitar outra. */
  function argilaDoLab(c) { return typeof c.argila_lab === "number" ? Math.round(100 * c.argila_lab) / 10 : null; }
  function valorDoCampo(id, c) {
    var digitado = c.campos[id];
    if (id !== "argila" || String(digitado).trim() !== "") return digitado;
    var lab = argilaDoLab(c);
    return lab === null ? "" : String(lab).replace(".", ",");
  }
  function aprovada(c) { return c.revisao && c.revisao.aprovada_em ? c.revisao : null; }
  /* A classe da imagem e, se for outra, a do mapa de solos do IBGE. */
  function classes(c) {
    var lista = [{ codigo: c.res.classes[0].codigo, fonte: "imagem" }], mapa = c.levantamento && c.levantamento.pedologia ? c.levantamento.pedologia.codigo : null;
    return mapa && mapa !== lista[0].codigo ? lista.concat([{ codigo: mapa, fonte: "mapa" }]) : lista;
  }
  /* c: { id, res, cultura, argila_lab, levantamento, terreno, revisao, coleta, versao, campos } → entrada de GeoAgua.avaliar. */
  function entrada(c) {
    var rv = aprovada(c), visto = c.res.entrada, v = {}, lev = c.levantamento;
    ["areia", "silte", "argila", "ecw", "ras", "cees", "pst", "zr"].forEach(function (k) { v[k] = numero(valorDoCampo(k, c)); });
    return {
      produto: rv && rv.produtos && rv.produtos.agua_solo ? rv.produtos.agua_solo : null, revisao_aprovada: !!rv, coleta: c.coleta,
      cultura: c.cultura, fase: c.campos.fase, sistema: c.campos.sistema || null, bioma: c.res.bioma.nome || null, classes: classes(c),
      granulometria: { areia: v.areia, silte: v.silte, argila: v.argila }, composicao: c.res.composicao, zr_informada: v.zr,
      agua: { ecw: v.ecw, ras: v.ras }, solo_quimica: { cees: v.cees, pst: v.pst },
      municipio_ibge: lev && lev.municipio && lev.municipio.ibge ? lev.municipio.ibge : null,
      // o relevo visto no campo vale sobre o medido no mapa de declividade
      relevo: visto.relevo ? visto.relevo.replace(/_/g, " ") : c.terreno && c.terreno.classe_relevo ? c.terreno.classe_relevo : null,
      campo: { profundidade: visto.profundidade_solo || null, drenagem: visto.drenagem || null }
    };
  }
  /* O resultado e, quando ainda não houve cálculo, o dado que já está errado no formulário. */
  function calcular(c, T) {
    var e = entrada(c), r = Agua.avaliar(e, T);
    return { r: r, invalido: r.situacao === "entrada_invalida" ? r.motivo : calculado(r) ? null : Agua.conferirEntrada(e, T) };
  }
  function calculado(r) { return r.situacao === "ok" || r.situacao === "sem_parametro"; }

  // ------------------------------------------------------------------- formulário --
  function campo(par, c) {
    return '<label class="campo"><span>' + par[1] + '</span><input inputmode="decimal" autocomplete="off" data-agua="' + par[0] + '" value="' + esc(valorDoCampo(par[0], c)) + '"></label>';
  }
  function grade(titulo, campos, c) {
    return '<p class="rotulo">' + titulo + '</p><div class="grade">' + campos.map(function (p) { return campo(p, c); }).join("") + "</div>";
  }
  function opcao(id, nome, atual) { return '<option value="' + id + '"' + (id === atual ? " selected" : "") + ">" + esc(nome) + "</option>"; }
  function sistemas(TAB, atual) {
    var metodos = [];
    TAB.sistemas.forEach(function (s) { if (metodos.indexOf(s.metodo) < 0) metodos.push(s.metodo); });
    return opcao("", "Comparar todos", atual) + metodos.map(function (m) {
      return '<optgroup label="' + esc(m) + '">' + TAB.sistemas.filter(function (s) { return s.metodo === m; }).map(function (s) { return opcao(s.id, s.nome, atual); }).join("") + "</optgroup>";
    }).join("");
  }
  function formulario(c, TAB) {
    var medidos = CAMPOS_SOLO.concat(CAMPOS_AGUA).some(function (p) { return String(valorDoCampo(p[0], c)).trim() !== ""; });
    return '<p class="rotulo">Fase da cultura <button type="button" class="link" data-ajuda="ajuda-fase" aria-expanded="false" aria-controls="ajuda-fase">como saber?</button></p>' +
      '<div class="ajuda" id="ajuda-fase" hidden>' + AJUDA_FASE + "</div>" +
      '<div class="segmentado tres" role="radiogroup" aria-label="Fase da cultura">' + FASES.map(function (f) {
        return '<button type="button" role="radio" data-agua-fase="' + f[0] + '" aria-checked="' + (f[0] === c.campos.fase) + '">' + f[1] + "</button>";
      }).join("") + "</div>" +
      '<label class="campo"><span>Sistema de irrigação</span><select data-agua="sistema">' + sistemas(TAB, c.campos.sistema) + "</select></label>" +
      '<details class="lab"' + (medidos ? " open" : "") + "><summary>Tenho medidas do solo ou da água</summary>" +
      '<p class="dica">Copie do laudo do laboratório e deixe vazio o que não foi medido. Sem a areia, o silte e a argila, vale a estimativa pela imagem.</p>' +
      grade("Solo", CAMPOS_SOLO, c) + grade("Água de irrigação", CAMPOS_AGUA, c) + "</details>";
  }
  function cartao(c, TAB) {
    var h = '<section class="cartao" id="cartao-agua"><h2>Água no solo e irrigação</h2>', e = c.res.entrada;
    if (e.lat === null || e.lon === null) return h + '<p class="dica">Sem coordenadas não há como consultar a chuva, o vento e a radiação do ponto para calcular a água no solo.</p></section>';
    return h + '<p class="dica">Quanta água este solo guarda, quanta falta e com que lâmina irrigar sem desperdício nem risco de sal, para a cultura marcada em “Culturas e correção do solo”.</p>' +
      formulario(c, TAB) + '<p class="sub" id="agua-situacao" role="status"></p><div id="agua-resultado"></div></section>';
  }

  // -------------------------------------------------------------------- resultado --
  function mm(x, casas) { return fmt(x, casas) + " mm"; }
  function linhasSolo(r) {
    var t = r.ad.textura;
    return [["Textura", r.textura.sbcs + " (" + S.ROTULOS.origem[r.ad.origem] + ")"],
      ["Areia, silte e argila", fmt(10 * t.areia, 0) + ", " + fmt(10 * t.silte, 0) + " e " + fmt(10 * t.argila, 0) + " g/kg"],
      ["O solo guarda (água disponível, AD)", mm(r.ad.ad, 2) + " por cm"]];
  }
  function linhasZonas(r) {
    var z = r.irrigacao_zona, s = r.sequeiro, x = z.decisao;
    return [["Falta para encher o solo (depleção, Dr)", S.entre(z.final.lo, z.final.hi, 1) + " mm"],
      x.raw_ref === null ? null : ["A planta usa sem sofrer (RAW)", mm(x.raw_ref, 1)],
      ["Cabe ao todo (TAW), com raízes até " + S.metros(z.zr) + " m", mm(z.taw, 0)],
      S.zonasIguais(r) ? null : ["Na lavoura sem irrigação, com raízes até " + S.metros(s.zr) + " m", "TAW de " + mm(s.taw, 0) + (x.p_ref === null ? "" : ", RAW de " + mm(x.p_ref * s.taw, 1)) + "; faltam " +
        S.entre(s.final.lo, s.final.hi, 1) + " mm"]];
  }
  function linhasClima(r) {
    var v = r.evaporacao, n = r.et0.nasa;
    return [["Evapotranspiração de referência (ET0)", fmt(r.et0.et0_media, 1) + " mm/dia; " + r.et0.com_et0 + " de " + r.et0.dias + " dias com dado"],
      r.et0.dias_corrigidos ? ["Antes da correção pelas estações do INMET", fmt(n.et0_media, 1) + " mm/dia, com o vento da NASA (" + fmt(n.u2_media, 1) + " m/s, contra " + fmt(r.et0.u2_media, 1) +
        " m/s nas estações)"] : null,
      r.etc ? ["Consumo da cultura (ETc)", fmt(r.etc.media, 1) + " mm/dia, com Kc de " + fmt(r.kc.kc, 2)] : null,
      ["Evaporação do solo nu", S.entre(v.ultimos7[0], v.ultimos7[1], 1) + " mm em 7 dias; " + S.entre(v.total[0], v.total[1], 0) + " mm na série"]];
  }
  function linhasManejo(r) {
    var m = r.manejo, p = r.plano, critico = p && p.mes_critico ? p.meses[p.mes_critico - 1] : null;
    return [!m || m.situacao !== "ok" ? null : ["Irrigação simulada em " + m.dias + " dias", !m.n ? "nenhuma necessária" : S.contar(m.n, "irrigação", "irrigações") + " de " + mm(m.lamina_media, 1) +
        (m.intervalo_medio === null ? "" : ", uma a cada " + fmt(m.intervalo_medio, 1) + " dias")],
      critico ? ["Mês que mais precisa de água", S.mes(p.mes_critico) + ": " + mm(critico.necessidade, 0)] : null];
  }
  function linhasSais(r) {
    var s = r.salinidade, a = s.agua, lr = r.plano ? r.plano.lr : 0, solo = [s.solo.salinidade, s.solo.sodicidade].filter(Boolean);
    return [["Sais da água", a.salinidade === null ? "não avaliados: informe a CE da água" : S.textoRiscoAgua(r) + (lr > 0 ? "; " + pct(lr, 1) + " da lâmina lava os sais" : "")],
      a.infiltracao ? ["Risco de o sódio fechar os poros", a.infiltracao] : null, solo.length ? ["Sais e sódio do solo", solo.join("; ")] : null,
      s.rendimento === null || s.rendimento === undefined ? null : ["Produção possível com esses sais", fmt(s.rendimento, 0) + "%"]];
  }
  function tabelaSistemas(r) {
    var m = r.manejo, p = r.plano;
    if (!p || !m || m.situacao !== "ok" || !m.n) return "";
    var ano = {};
    p.brutos.forEach(function (b) { ano[b.id] = b.m3_ha; });
    return '<details class="lab"' + (m.sistemas.length === 1 ? " open" : "") + "><summary>Quanto captar em cada sistema</summary>" +
      '<div class="rolagem"><table class="tabela grade-tabela"><thead><tr><th>Sistema</th><th>Eficiência</th><th>Por irrigação (mm)</th><th>Por ano (m³/ha)</th></tr></thead><tbody>' +
      m.sistemas.map(function (s) {
        return "<tr><td>" + esc(s.nome) + "</td><td>" + pct(s.eficiencia) + "</td><td>" + fmt(s.total_bruto / m.n, 1) + "</td><td>" + (ano[s.id] === null ? "–" : S.milhar(ano[s.id])) + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="dica">A lâmina já inclui a perda de cada sistema e a água que lava os sais. O volume do ano supõe a cultura sempre nesta fase, em ano seco: é o teto para o projeto.</p></details>';
  }
  /* C6a: o que as estações mudaram em cada mês, quais pesam mais e o erro medido na região. Sem estação, só o aviso. */
  function correcaoDaEt0(r) {
    var a = r.ajuste, erro, maiores;
    if (!S.corrigida(r)) return '<p class="dica">' + esc(a.aviso) + "</p>";
    erro = S.erroDaRegiao(r);
    maiores = a.estacoes.slice().sort(function (x, y) { return y.peso - x.peso; }).slice(0, 3);
    return '<details class="lab"><summary>Como a ET0 foi corrigida</summary>' +
      '<p class="sub">O vento da NASA deu lugar ao das estações automáticas do INMET mais próximas, e um fator do mês ajustou o resultado. ET0 em mm/dia e vento em m/s.</p>' +
      '<div class="rolagem"><table class="tabela grade-tabela"><thead><tr><th>Mês</th><th>ET0 da NASA</th><th>Vento: NASA → estações</th><th>Fator</th><th>ET0 corrigida</th></tr></thead><tbody>' +
      r.clima.meses.map(function (m, i) {
        var k = a.meses[i];
        return "<tr><td>" + S.mes(i + 1) + "</td><td>" + fmt(m.et0_nasa_mm_dia, 1) + "</td><td>" + fmt(m.u2_nasa, 1) + (k ? "\u00a0→\u00a0" + fmt(k.u2, 1) : "") + "</td><td>" + (k ? fmt(k.fator, 2) : "–") + "</td><td>" +
          fmt(m.et0_mm_dia, 1) + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="dica">' + (a.situacao === "parcial" ? "No mês com traço não há estação por perto: ficou a ET0 da NASA. " : "") + (maiores.length > 1 ? "Estações que mais pesam: " : "Estação usada: ") +
      maiores.map(function (x) { return esc(x.nome) + " (" + x.uf + "), " + S.distancia(x.distancia_km) + " (" + pct(x.peso) + ")"; }).join("; ") +
      (a.estacoes.length > maiores.length ? "; o laudo traz as " + a.estacoes.length : "") + ". Na região " + erro.nome + ", o erro típico da ET0 do mês foi de " + fmt(erro.com.mediano_pct, 1) +
      "% com a correção e de " + fmt(erro.sem.mediano_pct, 1) + "% sem ela.</p></details>";
  }
  /* A barra só aparece quando a série já fechou a faixa: com a faixa larga, um número só enganaria. */
  function barraDaAgua(z) {
    var ultimo = z.dias[z.dias.length - 1];
    if (z.decisao.raw_ref === null || !ultimo || !ultimo.convergiu) return "";
    return Telas.barra("Água que resta na zona das raízes", Math.max(0, 1 - (z.final.lo + z.final.hi) / 2 / z.taw));
  }
  function decisao(r, c) {
    var z = r.irrigacao_zona, serie = r.et0.serie, fase = r.kc ? ", fase " + S.ROTULOS.fase[r.kc.fase] : "";
    var arroz = r.alertas.some(function (a) { return a.tema === "arroz"; }), texto = z ? S.textoDecisao(r) : arroz ? "" : r.motivo;
    return '<p class="sub">' + esc(c.cultura + fase) + " · situação em " + S.dia(serie[serie.length - 1].data) + ", véspera da coleta</p>" +
      '<p class="destaque">' + (z ? TITULO[z.decisao.acao] : arroz ? "Manter a lâmina de inundação" : "Sem decisão") + "</p>" + (texto ? '<p class="sub">' + esc(texto) + "</p>" : "") + (z ? barraDaAgua(z) : "");
  }
  function alertas(r) {
    var l = r.alertas.filter(function (a) { return a.tema !== "sem_parametro"; });
    return l.length ? '<h3>O que muda neste lugar</h3><ul class="motivos">' + l.map(function (a) { return "<li><b>" + esc(S.ROTULOS.tema[a.tema] || a.tema) + ":</b> " + esc(a.texto) + "</li>"; }).join("") + "</ul>" : "";
  }
  function erro(motivo) { return '<p class="erro" role="alert">' + esc(motivo.charAt(0).toUpperCase() + motivo.slice(1)) + ".</p>"; }
  function semCalculo(r, invalido) {
    var h = invalido ? erro(invalido) : "";
    if (r.situacao === "entrada_invalida") return h;
    var falta = r.situacao === "sem_produto" ? { motivo: r.motivo, fazer: "Dela vêm a chuva, a temperatura, a umidade do ar, o vento e a radiação dos últimos 120 dias." } :
      S.semCalculo({ agua: { resultado: r } }, true);
    return h + '<p class="alerta">' + esc(falta.motivo) + '</p><p class="dica">' + esc(falta.fazer) + "</p>" +
      '<div class="acoes"><button type="button" class="botao" data-ir="cartao-meteo">Ir para a meteorologia</button></div>';
  }
  function resultado(r, c, invalido) {
    if (!calculado(r)) return semCalculo(r, r.situacao === "entrada_invalida" ? r.motivo : invalido);
    return decisao(r, c) + Telas.linhasTabela(linhasSolo(r).concat(r.irrigacao_zona ? linhasZonas(r) : [], linhasClima(r), linhasManejo(r), linhasSais(r))) +
      (r.ad.aviso ? '<p class="dica">' + esc(r.ad.aviso) + "</p>" : "") + alertas(r) + tabelaSistemas(r) + correcaoDaEt0(r) +
      '<p class="dica">Estimativa para planejar, com o clima de uma célula de cerca de 50 km: a chuva dela não substitui um pluviômetro na área, e a umidade do solo deve ser conferida antes de irrigar. ' +
      "O laudo traz o gráfico do balanço, as contas, as fontes e os limites.</p>";
  }
  /* A frase curta anunciada a cada mudança (role="status"). */
  function situacao(r, c, invalido) {
    if (r.situacao === "entrada_invalida" || invalido) return "Corrija o dado para calcular.";
    if (calculado(r)) return "Calculado para " + c.cultura + " com a revisão " + c.revisao.numero + " da consulta.";
    return "Ainda não calculado: " + (r.situacao === "sem_produto" ? "falta a revisão aprovada." : "a série diária não serviu.");
  }

  // --------------------------------------------------------------------- registro --
  /* Só há o que guardar com um dado digitado ou com o cálculo feito. */
  function guardavel(r, c) { return calculado(r) || Object.keys(c.campos).some(function (k) { return c.campos[k] !== vazios()[k]; }); }
  /* O que fica na loja "agua": os campos digitados, a revisão usada e o resumo do resultado. A série está na loja "meteo". */
  function registro(r, c, quando) {
    var rv = aprovada(c), z = r.irrigacao_zona, m = r.manejo, p = r.plano;
    return {
      id: c.id, salvo_em: quando, app_versao: c.versao, cultura: c.cultura, campos: Object.assign({}, c.campos), revisao: rv ? { numero: rv.numero, resumo: rv.resumo } : null,
      resultado: {
        situacao: r.situacao, motivo: r.motivo, entrada: r.entrada, decisao: z ? z.decisao : null, taw: z ? z.taw : null, taw_sequeiro: r.sequeiro ? r.sequeiro.taw : null,
        ad: r.ad ? { ad: r.ad.ad, faixa: r.ad.faixa, origem: r.ad.origem } : null, et0_media: r.et0 ? r.et0.et0_media : null, et0_nasa_media: r.et0 ? r.et0.nasa.et0_media : null,
        ajuste: r.ajuste ? { versao: r.ajuste.versao, situacao: r.ajuste.situacao, estacoes: r.ajuste.estacoes.map(function (x) { return x.codigo; }) } : null, etc_media: r.etc ? r.etc.media : null,
        evaporacao: r.evaporacao ? { total: r.evaporacao.total, ultimos7: r.evaporacao.ultimos7 } : null,
        manejo: m && m.situacao === "ok" ? { inicio: m.inicio, fim: m.fim, n: m.n, lamina_media: m.lamina_media, intervalo_medio: m.intervalo_medio, total_liquido: m.total_liquido, lr: m.lr } : null,
        plano: p ? { mes_critico: p.mes_critico, total_liquido: p.total_liquido, total_lr: p.total_lr } : null, salinidade: r.salinidade, auditoria: r.auditoria
      }
    };
  }

  // -------------------------------------------------------------- ligação à página --
  /* dep: { $, TABELAS, banco, marcarRadio, contexto(), aoCalcular(r) }; contexto() é o `c` das funções acima, sem os campos, ou null sem análise. */
  function iniciar(dep) {
    var $ = dep.$, campos = vazios(), salvo = "", mostrado = "";

    function atual() { var c = dep.contexto(); return c ? Object.assign(c, { campos: campos }) : null; }
    function assinatura(reg) { return JSON.stringify([reg.id, reg.cultura, reg.campos, reg.revisao, reg.resultado]); }
    /* O que já foi guardado acompanha o cartão até ele ficar vazio: o dado apagado não pode voltar ao reabrir a análise. */
    function guardar(r, c) {
      var reg = registro(r, c, new Date().toISOString());
      if (assinatura(reg) === salvo || (!salvo && !guardavel(r, c))) return;
      salvo = assinatura(reg);
      dep.banco.salvarAgua(reg);
    }
    /* Outra análise entrou na tela: valem os campos guardados com ela, ou o formulário vazio. */
    function definir(reg) {
      campos = Object.assign(vazios(), reg ? reg.campos : null);
      salvo = reg ? assinatura(reg) : "";
    }
    function bloco() { mostrado = ""; return cartao(atual(), dep.TABELAS.agua); }
    /* Recalcula com o que está na tela. O território chega em partes: o que não mudou fica como está, com os quadros abertos. */
    function atualizar() {
      var c = atual(), el = $("agua-resultado"), aviso = $("agua-situacao");
      if (!c || !el) return;
      var x = calcular(c, dep.TABELAS), h = resultado(x.r, c, x.invalido), frase = situacao(x.r, c, x.invalido);
      guardar(x.r, c);
      if (aviso.textContent !== frase) aviso.textContent = frase;
      if (h !== mostrado) { el.innerHTML = h; mostrado = h; }
      el.parentNode.querySelector('[data-agua="argila"]').value = valorDoCampo("argila", c);
      if (dep.aoCalcular) dep.aoCalcular(x.r);
    }
    function doLaudo() {
      var c = atual(), rv = c ? aprovada(c) : null;
      // a série que entrou na conta vai junto: o memorial do laudo refaz a ET0 a partir dela
      return c ? { resultado: calcular(c, dep.TABELAS).r, revisao: rv ? { numero: rv.numero, resumo: rv.resumo } : null, produto: rv && rv.produtos ? rv.produtos.agua_solo || null : null } : null;
    }

    $("resultado").addEventListener("change", function (ev) {
      var id = ev.target.getAttribute("data-agua");
      if (!id) return;
      var valor = ev.target.value.trim(), c = atual();
      campos[id] = id === "argila" && valor === valorDoCampo("argila", Object.assign({}, c, { campos: vazios() })) ? "" : valor;
      atualizar();
    });
    $("resultado").addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-agua-fase]");
      if (!b) return;
      campos.fase = b.getAttribute("data-agua-fase");
      dep.marcarRadio(b.closest("[role=radiogroup]"), "data-agua-fase", campos.fase);
      atualizar();
    });
    return { definir: definir, bloco: bloco, atualizar: atualizar, doLaudo: doLaudo };
  }

  return { vazios: vazios, entrada: entrada, calcular: calcular, valorDoCampo: valorDoCampo, formulario: formulario, cartao: cartao, resultado: resultado, situacao: situacao,
    guardavel: guardavel, registro: registro, iniciar: iniciar };
});
