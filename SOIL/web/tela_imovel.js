/*
 * GeoMaker Solo – cartão "Imóvel e melhor uso da área" (docs/IMOVEL_USO_ESPEC.md, A2, A4 e A5).
 *
 * Mostra o que GeoImovel.analisar calculou para o ponto da amostra: de onde veio o polígono, o mapa com as classes de uso e as glebas
 * numeradas, as áreas, a Reserva Legal e onde tirar as próximas amostras. Sem a divisão, diz o motivo e oferece o botão que resolve. As
 * frases e os formatos são os do laudo (GeoRelatorio.imovel), para a tela e o PDF dizerem o mesmo. As funções puras devolvem HTML;
 * `iniciar` liga o cartão à página. Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica(require("./imovel.js"), require("./relatorio.js"), require("./telas.js"));
  else raiz.GeoTelaImovel = fabrica(raiz.GeoImovel, raiz.GeoRelatorio, raiz.GeoTelas);
})(typeof self !== "undefined" ? self : this, function (Imovel, R, Telas) {
  "use strict";

  var S = R.imovel, fmt = R.fmt, esc = Telas.esc, SIGLA = { car: "CAR", sigef: "SIGEF" };
  var IR = '<div class="acoes"><button type="button" class="botao" data-ir="cartao-onr">Ir para o levantamento</button></div>';
  var REFAZER = '<div class="acoes"><button type="button" class="botao" id="imovel-levantar">Consultar de novo</button></div>';

  function maiuscula(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ----------------------------------------------------------------- sem a divisão --
  /* O que falta para dividir a área; null com a divisão feita. c: { temPonto, territorio, amostra, data, app }. */
  function semDivisao(c) {
    var t = c.territorio, falta;
    if (!c.temPonto) return '<p class="dica">Sem coordenadas não há como procurar o polígono do imóvel nem dividir a área.</p>';
    if (!t) return '<p class="dica">O polígono do imóvel, o relevo e a drenagem vêm do levantamento do território, ainda não feito neste ponto.</p>' + IR;
    if (t.situacao === "consultando" || t.situacao === "mapas") return '<p class="sub" role="status">Esperando as camadas, o relevo e a drenagem para dividir a área…</p>';
    if (t.situacao === "sem_internet") return '<p class="alerta">Sem internet agora. A área é dividida junto com o levantamento do território, quando houver sinal.</p>' + IR;
    if (t.situacao !== "pronto" || !t.lev) return '<p class="alerta">Nenhum serviço respondeu ao levantamento do território, e a área não foi dividida.</p>' + IR;
    falta = S.semDivisao({ territorio: t }, true);
    return falta ? '<p class="alerta">' + esc(maiuscula(falta.motivo)) + "</p>" + REFAZER : null;
  }

  // ----------------------------------------------------------------- com a divisão --
  function origem(z) {
    var m = z.imovel.motivos, area = "<b>" + S.ha(z.area_ha) + "</b>";
    if (z.fonte === "janela") {
      return '<p class="alerta">O ponto não está em nenhum polígono do CAR nem do SIGEF que pudesse ser usado: o mapa mostra 1 km × 1 km em volta da amostra, e não o imóvel.</p>' +
        '<ul class="motivos"><li><b>CAR:</b> ' + esc(m.car) + "</li><li><b>SIGEF:</b> " + esc(m.sigef) + '</li></ul><p class="sub">Área do mapa: ' + area + ".</p>";
    }
    return '<p class="sub">' + (z.fonte === "car" ? "Imóvel do Cadastro Ambiental Rural (CAR) que contém a amostra, em situação " + esc(S.situacao(z)) + " no cadastro: " :
      "Parcela do Sistema de Gestão Fundiária (SIGEF) que contém a amostra, com a situação “" + esc(S.situacao(z)) + "”: ") + area + ".</p>";
  }

  /* O desenho e o que cada linha significa; as cores estão na tabela logo abaixo. */
  function mapa(z) {
    var n = z.glebas.lista.length, rio = z.trechos_desenho.length > 0, curvas = z.curvas && z.curvas.linhas.length ? z.curvas.intervalo_m : null;
    var rotulo = "Mapa síntese " + (z.fonte === "janela" ? "da janela de 1 km" : "do imóvel") + ": classes de uso, " + n + (n === 1 ? " gleba numerada" : " glebas numeradas") +
      (rio ? ", cursos d'água" : "") + (curvas ? ", curvas de nível" : "") + " e o ponto da amostra";
    return Imovel.svg(z, { largura: 640 }).replace("<svg ", '<svg class="mapa" role="img" aria-label="' + esc(rotulo) + '" ') +
      '<p class="dica">Linha preta: limite ' + (z.fonte === "janela" ? "da janela" : "do polígono") + (rio ? ". Azul: curso d'água" : "") + (curvas ? ". Marrom: curva de nível a cada " + fmt(curvas, 0) + " m" : "") +
      ". Ponto vermelho: a amostra." + (n ? " Números: as glebas." : "") + " O norte fica para cima.</p>";
  }

  /* As áreas por classe, que são também a legenda do desenho. */
  function classes(com) {
    return '<table class="tabela grade-tabela numeros" id="imovel-classes"><thead><tr><th>Uso indicado</th><th>Área (ha)</th><th>Parte (%)</th></tr></thead><tbody>' + com.map(function (c) {
      return '<tr><td><span class="mini-cor" style="background:rgb(' + c.cor.join(",") + ')"></span> ' + esc(c.nome) + "</td><td>" + S.ha(c.ha).replace(" ha", "") + "</td><td>" + fmt(c.pct, 1) + "</td></tr>";
    }).join("") + "</tbody></table>";
  }

  function linhas(z) {
    var im = z.imovel, rl = z.rl, janela = z.fonte === "janela", onde = S.ondeEsta(z), total = z.glebas.lista.reduce(function (s, g) { return s + (g.amostras || 0); }, 0);
    return [
      janela ? null : ["Código no " + SIGLA[z.fonte], im.codigo === null ? "sem código" : String(im.codigo)],
      janela || im.area_declarada_ha === null ? null : ["Área no cadastro", S.ha(im.area_declarada_ha)],
      z.fonte === "car" && im.modulos_fiscais !== null ? ["Tamanho", fmt(im.modulos_fiscais, 2) + " módulos fiscais"] : null,
      onde ? ["Lugar da amostra", onde] : null,
      ["Reserva Legal exigida", rl.percentual === null ? "não definida: " + rl.motivo : S.ha(rl.exigida_ha) + " (" + fmt(rl.percentual, 0) + "%, " + rl.base + ")"],
      ["Cursos d'água na área", z.drenagem_m === null ? "a base da ANA não respondeu" : z.drenagem_m > 0 ? S.metros(z.drenagem_m) : "nenhum na base da ANA"],
      ["Relevo", z.declive ? "declive médio de " + S.parte(z.declive.medio_pct) + " e máximo de " + S.parte(z.declive.max_pct) : "sem resposta do modelo de elevação"],
      total ? ["Amostras de solo para a área", total + (total === 1 ? " composta" : " compostas") + ", uma para cada " + S.regras().amostra_max_ha + " ha ou fração"] : null
    ];
  }

  /* As glebas com o ponto de referência: é onde a pessoa chega com o GNSS do celular para tirar a próxima amostra. */
  function glebas(z) {
    var G = z.glebas, nome = {};
    if (!G.lista.length) return '<p class="dica">Nenhuma mancha contínua de um mesmo uso chegou ao tamanho mínimo de ' + S.ha(G.minimo_ha) + ".</p>";
    z.classes.forEach(function (c) { nome[c.codigo] = c.nome; });
    return '<details class="lab"><summary>Glebas e pontos para as próximas amostras (' + G.lista.length + ")</summary>" +
      '<div class="rolagem"><table class="tabela grade-tabela numeros"><thead><tr><th>Gleba</th><th>Uso, área, declive médio e amostras</th><th>Ponto (latitude; longitude)</th></tr></thead><tbody>' +
      G.lista.map(function (g) {
        return "<tr><td><b>" + g.n + "</b></td><td>" + esc(nome[g.codigo]) + "<br>" + S.ha(g.ha) + (g.declive_medio_pct === null ? "" : " · " + S.parte(g.declive_medio_pct)) +
          (g.amostras === null ? "" : " · " + g.amostras + (g.amostras === 1 ? " amostra" : " amostras")) + (g.com_ponto ? "<br><b>gleba da amostra</b>" : "") + "</td><td>" + fmt(g.lat, 5) + "; " + fmt(g.lon, 5) + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="dica">O ponto é o lugar da gleba mais longe da borda, em graus decimais (SIRGAS 2000). O solo da análise vale na gleba da amostra: nas outras, escolha a cultura e a correção depois da amostra própria.' +
      (G.demais.n ? " Ficaram de fora " + G.demais.n + (G.demais.n === 1 ? " mancha menor" : " manchas menores") + " que " + S.ha(G.minimo_ha) + ", " + S.ha(G.demais.ha) + " ao todo." : "") + "</p></details>";
  }

  function usos(com) {
    return '<details class="lab"><summary>O que a lei e o relevo permitem em cada uso</summary><ul class="motivos">' + com.map(function (c) {
      return "<li><b>" + esc(c.nome) + ":</b> " + esc(c.uso) + (c.artigo ? " Base: " + esc(c.artigo) + "." : "") + "</li>";
    }).join("") + "</ul></details>";
  }

  function resultado(c) {
    var falta = semDivisao(c), z, com;
    if (falta) return falta;
    z = c.territorio.imovel;
    com = z.classes.filter(function (x) { return x.celulas; });
    return origem(z) + mapa(z) + classes(com) + Telas.linhasTabela(linhas(z)) +
      (z.alertas.length ? '<h3>O que conferir</h3><ul class="motivos">' + z.alertas.map(function (a) { return "<li>" + esc(a) + "</li>"; }).join("") + "</ul>" : "") + glebas(z) + usos(com) +
      '<div class="acoes"><button type="button" class="botao" id="imovel-geojson">Baixar o mapa (GeoJSON)</button></div>' +
      '<p class="dica">Divisão técnica de triagem, para planejar o uso da terra: não é desmembramento, loteamento nem georreferenciamento. O arquivo GeoJSON abre no QGIS e no Google Earth. O laudo traz os vértices ' +
      "do polígono, as fontes e os limites.</p>";
  }

  // -------------------------------------------------------------- ligação à página --
  /* dep: { $, contexto(), baixar(nome, mime, dados), levantar() }; contexto() é o `c` de cima, ou null sem análise na tela. */
  function iniciar(dep) {
    var mostrado = "";
    function bloco() {
      var c = dep.contexto();
      mostrado = c ? resultado(c) : "";
      return '<section class="cartao" id="cartao-imovel"><h2>Imóvel e melhor uso da área</h2><div id="imovel-resultado">' + mostrado + "</div></section>";
    }
    /* O levantamento chega em partes: o que não mudou fica como está, com os quadros abertos. */
    function atualizar() {
      var c = dep.contexto(), el = dep.$("imovel-resultado"), h = c ? resultado(c) : "";
      if (!c || !el || h === mostrado) return;
      el.innerHTML = h;
      mostrado = h;
    }
    function baixar() {
      var c = dep.contexto(), z = c.territorio.imovel;
      dep.baixar(R.nomeArquivo("imovel", c.amostra, c.data, "geojson"), "application/geo+json",
        JSON.stringify(Imovel.geojson(z, { criado_em: new Date().toISOString(), app: c.app.app + " " + c.app.versao })));
    }
    dep.$("resultado").addEventListener("click", function (ev) {
      if (ev.target.id === "imovel-geojson") baixar();
      if (ev.target.id === "imovel-levantar") dep.levantar();
    });
    return { bloco: bloco, atualizar: atualizar };
  }

  return { resultado: resultado, iniciar: iniciar };
});
