/* Usa o app offline num Chromium de celular (400 px): chaves de crédito, análise, laudo em PDF,
 * lote com planilha, validação, mapas e exportações. Imprime um JSON conferido por tests/test_apk.py.
 * Uso: node tests/apk_navegador.js http://127.0.0.1:porta/ pasta_de_entrada
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const [base, pasta] = process.argv.slice(2);
const JANELA = { width: 400, height: 860 };
const RAIZ = path.resolve(__dirname, "..");
const TERRITORIO = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "territorio.json"), "utf8"));
const METEO = require(path.join(RAIZ, "web", "meteorologia.js")).HOSTS;
const RESPOSTAS = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
// geociências (1.6.0): respostas gravadas da ANA, da NOAA e do ORNL (MODIS por banda) no ponto p1
const GEO = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "geociencias", "respostas.json"), "utf8"));
const GEOCFG = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "geociencias.json"), "utf8"));
const BANDAS = Object.fromEntries(Object.entries(GEOCFG.espectral.bandas).map(([k, v]) => [v, k]));
// fontes online do dossiê (1.7.0): respostas gravadas das APIs oficiais (tests/agro/online/capturas.json diz de onde vieram)
const ONLINE = path.join(RAIZ, "tests", "agro", "online");
const CAR_NA_LISTA = "AC-1200013-216D04BF92C04FBEAA086058D52739C6";   // o CAR gravado que consta da lista do MMA
const externas = [];
// GEOMAKER_CAPTURAS=pasta grava capturas de tela das telas novas, para revisão visual (o teste não depende delas)
const CAPTURAS = process.env.GEOMAKER_CAPTURAS;
const capturar = (page, nome) => (CAPTURAS ? page.screenshot({ path: path.join(CAPTURAS, nome + ".png"), fullPage: true }) : null);

/* Os serviços públicos do levantamento respondem com as respostas gravadas do ponto de teste e com
 * imagens sintéticas (tests/test_apk.py grava mapa.png e tile.png): o teste não depende da internet. */
async function servicosFalsos(rota) {
  const url = rota.request().url(), u = new URL(url);
  externas.push(u.hostname);
  const json = (id) => rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(RESPOSTAS[id]),
    headers: { "Access-Control-Allow-Origin": "*" } });
  const png = (arq) => rota.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(arq), headers: { "Access-Control-Allow-Origin": "*" } });
  // fontes online do dossiê, antes do ramo meteorológico: a POWER e o INPE também estão em GeoMeteo.HOSTS, e o SoilGrids do território
  // usa o mesmo endereço (com outras propriedades)
  const gravada = (arq, tipo) => rota.fulfill({ status: 200, contentType: tipo || "application/json", body: fs.readFileSync(path.join(ONLINE, arq)),
    headers: { "Access-Control-Allow-Origin": "*" } });
  if (u.hostname === "power.larc.nasa.gov" && u.pathname === "/api/temporal/monthly/point") return gravada("power_mensal_2001_2025.json");
  if (u.hostname === "terrabrasilis.dpi.inpe.br" && u.pathname.endsWith("/mcr/download_txt.php")) {
    return gravada(u.searchParams.get("car_imovel") === CAR_NA_LISTA ? "lista_mma_consta.txt" : "lista_mma_crateus.txt", "application/octet-stream");
  }
  if (u.hostname === "rest.isric.org" && u.searchParams.getAll("property").includes("wv0033")) return gravada("soilgrids_agua.json");
  if (u.hostname === "servicodados.ibge.gov.br" && u.pathname.includes("/agregados/5457/")) return gravada("pam_crateus.json");
  const sgs = /\/bcdata\.sgs\.(\d+)\/dados$/.exec(u.pathname);
  if (u.hostname === "api.bcb.gov.br" && sgs && fs.existsSync(path.join(ONLINE, "sgs_" + sgs[1] + ".json"))) return gravada("sgs_" + sgs[1] + ".json");
  // fontes meteorológicas sem dados (sem cena, sem estação, feed de avisos vazio, sem edição do Monitor):
  // o laudo precisa sair com as limitações escritas
  if (url.indexOf("/noaa-goes19/") >= 0 || (METEO.indexOf(u.hostname) >= 0 && u.hostname !== "s3.amazonaws.com")) {
    const corpo = url.indexOf("/noaa-goes19/") >= 0 ? "<ListBucketResult></ListBucketResult>" : u.pathname.endsWith("/avisos/rss") ? "<rss><channel></channel></rss>" :
      u.hostname === "apimsbr.ana.gov.br" ? '{"data":{"list":[]}}' : u.pathname.indexOf("/previsao/") >= 0 ? "{}" : "[]";
    return rota.fulfill({ status: 200, body: corpo, headers: { "Access-Control-Allow-Origin": "*" } });
  }
  if (u.hostname === "s3.amazonaws.com") return png(path.join(pasta, "tile.png"));
  const corpo = (obj) => rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(obj), headers: { "Access-Control-Allow-Origin": "*" } });
  if (url.startsWith(GEOCFG.bacia.divisoes.url + "/")) return corpo(GEO.divisoes.p1);
  if (url.startsWith(GEOCFG.bacia.ottobacia.url + "/")) return corpo(GEO.ottobacia.p1);
  if (url.startsWith(GEOCFG.bacia.trechos.url + "/")) return corpo(GEO.trechos.p1);
  if (url.startsWith(GEOCFG.magnetismo.url + "/identify")) return corpo(GEO.magnetismo.p1);
  if (url.startsWith(GEOCFG.magnetismo.url + "/export")) return png(path.join(pasta, "mapa.png"));
  if (url.startsWith(GEOCFG.magnetismo.url + "/legend")) return corpo({ layers: [GEO.legenda_magnetica] });
  // o MOD13Q1 serve o território (NDVI) e as geociências (seis bandas): a resposta vai pela banda pedida
  if (url.startsWith(GEOCFG.espectral.url) && BANDAS[u.searchParams.get("band")]) return corpo(GEO.modis[BANDAS[u.searchParams.get("band")]]);
  if (u.searchParams.get("REQUEST") === "GetLegendGraphic") return png(path.join(RAIZ, "tests", "territorio", "legenda_pedologia.png"));
  if (u.searchParams.get("REQUEST") === "GetMap") return png(path.join(pasta, "mapa.png"));
  const fonte = TERRITORIO.fontes.find((f) => url.startsWith(f.url) &&
    (f.tipo !== "wfs" || (u.searchParams.get("typeName") || "").startsWith(f.camada_wfs.replace("{uf}", ""))));
  if (fonte) return json(fonte.id);
  return rota.fulfill({ status: 404, body: "" });
}

async function novaPagina(browser, erros) {
  const ctx = await browser.newContext({ viewport: JANELA, acceptDownloads: true });
  await ctx.route((u) => u.protocol === "https:", servicosFalsos);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => erros.push("pageerror: " + e));
  page.on("console", (m) => { if (m.type() === "error") erros.push("console: " + m.text()); });
  page.on("dialog", (d) => d.accept());
  await page.goto(base + "index.html");
  return page;
}
const saldo = async (page) => Number((await page.textContent("#saldo-creditos")).trim());
async function tentar(page, chave) {
  await page.fill("#chave", chave);
  await page.click("#resgatar");
  return { msg: (await page.textContent("#msg-chave")).trim(), saldo: await saldo(page) };
}
async function baixar(page, seletor, nome) {
  const [d] = await Promise.all([page.waitForEvent("download"), page.click(seletor)]);
  const arquivo = path.join(pasta, "baixado_" + nome);
  await d.saveAs(arquivo);
  return { nome: d.suggestedFilename(), arquivo };
}

(async () => {
  const browser = await chromium.launch();
  const erros = [], out = {};
  const page = await novaPagina(browser, erros);
  out.saldo_inicial = await saldo(page);
  // autoria visível na abertura, sem abrir nenhuma janela; o nome do app cabe em uma linha
  const limpo = (t) => (t || "").replace(/\s+/g, " ").trim();
  out.autoria = {
    topo: limpo(await page.textContent(".topo .marca")), faixa: limpo(await page.textContent("#autoria")),
    faixa_visivel: await page.isVisible("#autoria"), rodape: limpo(await page.textContent("#rodape")),
    orcid: await page.getAttribute("#autoria a", "href"),
    linhas_do_nome: await page.evaluate(() => {
      const h = document.querySelector(".marca h1"), e = getComputedStyle(h);
      return Math.round(h.getBoundingClientRect().height / parseFloat(e.lineHeight));
    }),
    autor_no_topo_cortado: await page.evaluate(() => { const p = document.querySelector(".marca p"); return p.scrollWidth > p.clientWidth + 1; })
  };

  // 1. foto e dados de campo; sem crédito, "Analisar" abre a janela da chave
  await page.setInputFiles("#entrada-galeria", path.join(pasta, "amostra.png"));
  await page.waitForFunction(() => !document.getElementById("analisar").disabled);
  await page.fill("#id-amostra", "P01-Bw");
  await page.fill("#obs", "Barranco, horizonte Bw");
  await page.fill("#lat", "-15,78");
  await page.fill("#lon", "-47,93");
  await page.click("details#perfil summary");
  await page.fill("#argila-a", "18");
  await page.fill("#argila-b", "42,5");
  await page.click("details.lab:has(#classe-ref) summary");
  await page.selectOption("#classe-ref", "LV");
  // laboratório da amostra (1.6.0): vírgula decimal aceita; "<1" recusado com o motivo, sem impedir a análise
  await page.fill("#lab-ph", "5,4");
  await page.fill("#lab-argila", "48");
  await page.fill("#lab-mo", "32");
  await page.fill("#lab-k", "<1");
  await page.fill("#lab-prod", "3200");
  await page.click("#analisar");
  out.dialogo_creditos_aberto = await page.evaluate(() => document.getElementById("creditos").open);
  out.resultado_sem_credito = await page.isVisible("#resultado");

  // 2. chaves
  out.chave_4 = await tentar(page, "4");
  out.chave_5 = await tentar(page, "5");
  out.chave_3 = await tentar(page, "3");
  out.chave_3_de_novo = await tentar(page, "3");
  await page.click("#creditos [data-fechar]");

  // 3. análise
  await page.click("#analisar");
  await page.waitForSelector("#resultado:not([hidden]) .classe-principal", { timeout: 60000 });
  out.saldo_apos_analise = await saldo(page);
  // o resultado aparece logo abaixo do cabeçalho fixo (nada escondido atrás dele)
  const medidas = () => {
    const topo = document.querySelector(".topo").getBoundingClientRect();
    const cartao = document.querySelector("#resultado .cartao").getBoundingClientRect();
    const barra = document.getElementById("barra-resultado"), b = barra ? barra.getBoundingClientRect() : null;
    return { folga: cartao.top - topo.bottom, barra: b ? { topo: b.top, base: b.bottom } : null, janela: innerHeight };
  };
  await page.waitForFunction(() => {
    const t = document.querySelector(".topo").getBoundingClientRect(), c = document.querySelector("#resultado .cartao").getBoundingClientRect();
    return Math.abs(c.top - t.bottom) < 60;
  }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(600);
  out.ux_resultado = await page.evaluate(medidas);
  out.atalhos = await page.locator("#atalhos [data-ir]").allTextContents();
  out.barra_botoes = (await page.locator("#barra-resultado button").allTextContents()).map(limpo);
  out.resultado_texto = await page.textContent("#resultado");
  out.registro_perfil = await page.evaluate(() => {
    const b = (JSON.parse(localStorage.getItem("geomaker_historico") || "[]")[0] || {}).registro || {};
    return { argila_a: b.argila_a, argila_b: b.argila_b, relacao_textural: b.relacao_textural, conjunto_tipo: b.conjunto_tipo };
  });
  out.mapa_resultado = await page.locator("#resultado svg.mapa path").count();
  out.ponto_no_mapa = await page.locator("#resultado svg.mapa .ponto").count();
  // consentimento para pesquisa: cartão discreto (não bloqueia o uso), escolha revogável no "Sobre"
  out.cartao_consentimento = await page.isVisible("#consentimento-cartao");
  await page.click('#consentimento-cartao [data-consentimento="resultados"]');
  out.cartao_some = !(await page.isVisible("#consentimento-cartao"));
  out.consentimento = await page.evaluate(() => JSON.parse(localStorage.getItem("geomaker_consentimento")).nivel);
  await page.locator("#resultado [data-cultura]").nth(2).click();
  out.mudar_cultura_nao_cobra = await saldo(page);
  // laboratório gravado com a análise; a mudança depois da análise vira nova versão, com a anterior no histórico
  await page.waitForFunction(() => !document.getElementById("lab-gravado").hidden, null, { timeout: 10000 });
  out.lab_aviso = limpo(await page.textContent("#lab-aviso"));
  out.lab_gravado = limpo(await page.textContent("#lab-gravado"));
  await page.fill("#lab-ph", "5,6");
  await page.$eval("#lab-ph", (el) => el.dispatchEvent(new Event("change", { bubbles: true })));
  await page.waitForFunction(() => /5,6/.test(document.getElementById("lab-gravado").textContent), null, { timeout: 10000 });
  out.lab_registro = await page.evaluate(() => GeoApp.banco.lerLaboratorio(GeoApp.estado.analiseId));
  // levantamento automático do território e das geociências (serviços simulados) e mapas no cartão do ONR
  await page.waitForSelector("#territorio .mapas-territorio img", { timeout: 60000 });
  await page.waitForFunction(() => {
    const b = document.getElementById("territorio-levantar");
    return b && /Consultar de novo/.test(b.textContent) && document.querySelectorAll("#territorio .mapas-territorio figure").length >= 8;
  }, null, { timeout: 90000 });
  out.territorio_texto = await page.textContent("#territorio");
  if (CAPTURAS) await page.locator("#territorio").screenshot({ path: path.join(CAPTURAS, "territorio.png") });
  out.territorio_mapas = await page.locator("#territorio .mapas-territorio figure").count();
  out.territorio_alertas = await page.locator("#territorio tr.camada-alerta").count();
  out.hosts_externos = Array.from(new Set(externas)).sort();
  // em tela estreita cada camada ocupa a largura toda (nome em cima, resultado embaixo), sem partir palavras
  out.territorio_celula = await page.evaluate(() => {
    const t = document.querySelector("#territorio table"), td = t.querySelector("tbody td");
    return { celula: td.getBoundingClientRect().width, tabela: t.getBoundingClientRect().width };
  });
  // atalho leva à seção, logo abaixo do cabeçalho; a barra de ações fica presa ao pé da tela
  await page.click('#atalhos [data-ir="sec-culturas"]');
  await page.waitForFunction(() => {
    const t = document.querySelector(".topo").getBoundingClientRect(), c = document.getElementById("sec-culturas").getBoundingClientRect();
    return c.top >= t.bottom - 1 && c.top - t.bottom < 40;
  }, null, { timeout: 10000 });
  await page.waitForTimeout(400);
  out.ux_secao = await page.evaluate(medidas);
  await page.click('#barra-resultado [data-acao="secoes"]');
  await page.waitForFunction(() => {
    const r = document.getElementById("atalhos").getBoundingClientRect(), t = document.querySelector(".topo").getBoundingClientRect();
    return r.top >= t.bottom - 1 && r.bottom <= innerHeight;
  }, null, { timeout: 10000 });
  out.secoes_volta_aos_atalhos = true;
  // condições meteorológicas: consulta automática "Na coleta"; a revisão em rascunho bloqueia o laudo até o engenheiro aprovar
  await page.waitForSelector("#meteo-aprovar", { timeout: 60000 });
  out.meteo_rascunho = limpo(await page.textContent("#meteo"));
  await page.click('#barra-resultado [data-acao="laudo"]');
  await page.waitForSelector('#meteo [role="alert"]', { timeout: 10000 });
  out.meteo_bloqueio = limpo(await page.textContent('#meteo [role="alert"]'));
  await page.click('#meteo [data-meteo-modo="agora"]');
  await page.waitForFunction(() => /Nada desta aba entra no laudo/.test(document.getElementById("meteo").textContent), null, { timeout: 60000 });
  out.meteo_agora = limpo(await page.textContent("#meteo"));
  await page.click('#meteo [data-meteo-modo="coleta"]');
  await page.click("#meteo-aprovar");
  out.meteo_aprovada = limpo(await page.textContent("#meteo"));
  out.laudo_pela_barra = await baixar(page, '#barra-resultado [data-acao="laudo"]', "laudo_barra.pdf");
  out.meteo_emitido = limpo(await page.textContent("#meteo"));
  out.meteo_guardado = await page.evaluate(() => {
    const m = JSON.parse(localStorage.getItem("geomaker_meteo") || "{}"), h = m[Object.keys(m).sort().pop()] || {};
    return { revisoes: (h.revisoes || []).length, aprovada: !!(h.revisoes && h.revisoes[0] && h.revisoes[0].aprovada_em),
      emitidos: (h.emitidos || []).length, origem_hora: h.coleta && h.coleta.origem_hora };
  });
  out.laudo = await baixar(page, "#laudo-pdf", "laudo.pdf");
  // banco local (1.5.0): revisões meteorológicas e consultas com a proveniência de cada download
  out.banco_meteo = await page.evaluate(() => Promise.all([GeoApp.banco.listarMeteo(), GeoApp.banco.listarConsultas()]).then(([m, c]) => ({
    meteo: m.length, aprovada: m.some((x) => (x.hist.revisoes || []).some((r) => r.aprovada_em)), emitidos: m.reduce((n, x) => n + (x.hist.emitidos || []).length, 0),
    consultas: c.length, modos: [...new Set(c.map((x) => x.modo))].sort(), pedidos: c.reduce((n, x) => n + (x.pedidos || []).length, 0),
    com_sha: c.every((x) => (x.pedidos || []).every((q) => q.erro || /^[0-9a-f]{64}$/.test(q.sha256))),
    com_resumo: c.every((x) => /^[0-9a-f]{64}$/.test(x.resumo || "")) && new Set(c.map((x) => x.resumo)).size === c.length,
    agora_confere: c.filter((x) => x.modo === "agora").every((x) => x.resumo === GeoMeteo.resumo(x.produtos)), versao: [...new Set(c.map((x) => x.app_versao))] })));

  // 4. a chave seguinte soma ao saldo
  await page.click("#abrir-creditos");
  out.chave_5_depois = await tentar(page, "5");
  await page.click("#creditos [data-fechar]");

  // 5. lote com planilha de metadados
  await page.click("#aba-lote");
  const fotos = fs.readdirSync(path.join(pasta, "lote")).sort().map((f) => path.join(pasta, "lote", f));
  await page.setInputFiles("#lote-fotos", fotos);
  await page.setInputFiles("#lote-meta", path.join(pasta, "metadados.csv"));
  await page.waitForFunction(() => /3 fotos/.test(document.getElementById("lote-processar").textContent));
  out.botao_lote = (await page.textContent("#lote-processar")).trim();
  await page.click("#lote-processar");
  await page.waitForSelector("#lote-resultado:not([hidden]) #lote-metricas", { timeout: 120000 });
  out.saldo_apos_lote = await saldo(page);
  out.lote_texto = await page.textContent("#lote-resultado");
  out.lote_pontos = await page.locator("#lote-resultado svg.mapa .ponto").count();
  out["lote.csv"] = await baixar(page, "#lote-csv", "lote.csv");
  out.levantamentos_amostra = await page.evaluate(() => GeoApp.banco.listarLevantamentos().then((l) => l.map((x) => ({
    tipo: x.tipo, analises: x.analises.length, data_referencia: x.data_referencia, origem_data: x.origem_data, versao: x.app_versao,
    altitude: x.tipo === "geociencias" ? x.resultado.altitude_m : x.resultado.terreno && x.resultado.terreno.altitude_m }))));
  out["lote.geojson"] = await baixar(page, "#lote-geojson", "lote.geojson");
  out["validacao.pdf"] = await baixar(page, "#lote-pdf", "validacao.pdf");

  // 5b. aba Estatística: banco, completar levantamentos do lote, laboratório importado, correlações e os outros cálculos
  await page.click("#aba-estatistica");
  await page.waitForFunction(() => /Análises no aparelho/.test(document.getElementById("est-resumo").textContent), null, { timeout: 10000 });
  out.est_resumo_antes = limpo(await page.innerText("#est-resumo"));
  await page.click("#est-completar");
  await page.waitForFunction(() => /Concluído|Parado|Não foi possível/.test(document.getElementById("est-progresso-texto").textContent), null, { timeout: 120000 });
  out.est_completar = limpo(await page.innerText("#est-progresso-texto"));
  await page.waitForFunction(() => document.getElementById("est-parar").hidden && /Todas as análises com coordenadas|Pendente/.test(document.getElementById("est-resumo").textContent) &&
    !/Pendente: 3 pontos/.test(document.getElementById("est-resumo").textContent), null, { timeout: 10000 }).catch(() => {});
  out.est_resumo = limpo(await page.innerText("#est-resumo"));
  await page.setInputFiles("#est-lab-arquivo", path.join(pasta, "laboratorio.csv"));
  await page.waitForSelector("#est-lab-gravar", { timeout: 10000 });
  out.est_lab_previa = limpo(await page.innerText("#est-lab-previa"));
  await page.click("#est-lab-gravar");
  await page.waitForFunction(() => /atualizad/.test(document.getElementById("est-lab-previa").textContent), null, { timeout: 10000 });
  out.est_lab_gravado = limpo(await page.innerText("#est-lab-previa"));
  out.est_opcoes_alvo = await page.$$eval("#est-pred-alvo option", (o) => o.map((x) => x.value));
  await page.selectOption("#est-cor-variavel", "lab_ph");
  await page.selectOption("#est-cor-metodo", "spearman");
  await page.click("#est-cor-calcular");
  out.est_correlacoes = limpo(await page.innerText("#est-cor-resultado"));
  for (const [bt, alvo] of [["#est-grupo-calcular", "#est-grupo-resultado"], ["#est-pca-calcular", "#est-pca-resultado"], ["#est-esp-calcular", "#est-esp-resultado"]]) {
    await page.click(bt);
    out[alvo.slice(1)] = limpo(await page.innerText(alvo));
  }
  await page.selectOption("#est-pred-alvo", "lab_ph");
  await page.click("#est-pred-calcular");
  await page.waitForFunction(() => !/Calculando/.test(document.getElementById("est-pred-resultado").textContent), null, { timeout: 60000 });
  out.est_preditores = limpo(await page.innerText("#est-pred-resultado"));
  out["tabela.csv"] = await baixar(page, "#est-exportar-tabela", "tabela.csv");
  out["dicionario.csv"] = await baixar(page, "#est-exportar-dicionario", "dicionario.csv");
  await page.waitForFunction(() => document.getElementById("est-calculos").textContent === "5", null, { timeout: 10000 });
  out.est_calculos = await page.evaluate(() => GeoApp.banco.listarEstatisticas().then((l) => l.map((x) => ({ tipo: x.tipo, n: x.n, sha: x.tabela_sha256 }))));
  out.largura_estatistica = await page.evaluate(() => document.documentElement.scrollWidth);
  await capturar(page, "estatistica");
  await page.click("#aba-amostra");
  // foto nova: o formulário de laboratório deixa de ser o da análise mostrada; mudar um campo não altera o registro dela
  await page.setInputFiles("#entrada-galeria", path.join(pasta, "amostra.png"));
  await page.waitForFunction(() => /análise anterior/.test(document.getElementById("lab-aviso").textContent), null, { timeout: 10000 });
  out.lab_aviso_foto_nova = limpo(await page.textContent("#lab-aviso"));
  await page.fill("#lab-ph", "");
  await page.$eval("#lab-ph", (el) => el.dispatchEvent(new Event("change", { bubbles: true })));
  await page.waitForTimeout(300);
  out.lab_registro_depois = await page.evaluate(() => GeoApp.banco.lerLaboratorio(GeoApp.estado.analiseId).then((r) => r.valores));

  // 5c. aba Crédito rural (1.7.0): dossiê de triagem no ponto P01-Bw, com as respostas gravadas das fontes online e a minuta.
  // O nome do arquivo da evidência não pode aparecer em lugar nenhum (tela, banco, exportações e minuta).
  const NOME_EVIDENCIA = "recibo_car_proprietario_teste";
  fs.writeFileSync(path.join(pasta, NOME_EVIDENCIA + ".pdf"), "%PDF-1.4\n% recibo de teste do e2e\n");
  const cr = (sel) => page.innerText(sel).then(limpo);
  const mudar = (sel) => page.$eval(sel, (el) => el.dispatchEvent(new Event("change", { bubbles: true })));
  // cada consulta online desativa o botão até terminar (a do SGS faz três pedidos, um depois do outro)
  const consultar = async (botao, alvo) => {
    await page.click(botao);
    await page.waitForFunction((b) => !document.querySelector(b).disabled, botao, { timeout: 90000 });
    return cr(alvo);
  };
  await page.click("#aba-credito");
  await page.waitForFunction(() => /GMS-DC-\d{8}-[0-9A-F]{6}/.test(document.getElementById("cr-codigo").textContent), null, { timeout: 10000 });
  const credito = { aviso: await cr("#cr-aviso"), codigo: await cr("#cr-codigo"), selo_novo: await cr("#cr-sujo"),
    perfis: await page.$$eval("#cr-perfil option", (o) => o.map((x) => x.value)), lista_inicial: await cr("#cr-lista") };
  // operação
  await page.fill("#cr-data", "2027-02-10");
  await mudar("#cr-data");
  await page.selectOption("#cr-recursos", "controlados");
  await page.selectOption("#cr-finalidade", "custeio");
  credito.selo_alterado = await cr("#cr-sujo");
  // ponto: a análise P01-Bw copia o levantamento gravado na análise; depois, o levantamento completo feito agora
  const opcao = await page.$$eval("#cr-analise option", (o) => (o.find((x) => /P01-Bw/.test(x.textContent)) || {}).value);
  await page.selectOption("#cr-analise", opcao);
  await page.waitForFunction(() => /copiado para o dossiê/.test(document.getElementById("cr-ponto-msg").textContent), null, { timeout: 10000 });
  credito.ponto_msg_gravado = await cr("#cr-ponto-msg");
  credito.ponto = await cr("#cr-ponto");
  credito.modulos_car = await cr("#cr-modulos-car");
  credito.ponto_msg_agora = await consultar("#cr-consultar-territorio", "#cr-ponto-msg");
  credito.car = await page.inputValue("#cr-car");
  // lista do MMA/INPE com o CAR do ponto: resposta 200 com corpo vazio, "não consta"
  credito.lista_mma = await consultar("#cr-lista-mma", "#cr-lista-mma-resultado");
  // evidência: só o tipo, o SHA-256, o tamanho e a data
  await page.selectOption("#cr-ev-tipo", "car_demonstrativo");
  await page.setInputFiles("#cr-ev-arquivo", path.join(pasta, NOME_EVIDENCIA + ".pdf"));
  await page.waitForFunction(() => /anexada/.test(document.getElementById("cr-ev-msg").textContent), null, { timeout: 10000 });
  credito.evidencia_msg = await cr("#cr-ev-msg");
  credito.evidencias = await cr("#cr-evidencias");
  // requisito do CAR: a triagem do app fica pendente até a pessoa registrar; evidência marcada, conferida e estado registrado
  await page.click('#cr-requisitos details[data-req-id="mcr_2_9_3"] summary');
  credito.requisito_car_triagem = await cr('#cr-requisitos details[data-req-id="mcr_2_9_3"] summary');
  await page.check('#cr-requisitos input[data-req="mcr_2_9_3"][data-ev]');
  await page.check('#cr-requisitos input[data-req="mcr_2_9_3"][data-campo="conferido"]');
  await page.selectOption('#cr-requisitos select[data-req="mcr_2_9_3"]', "ATENDIDO_DOCUMENTADO");
  credito.requisito_car = await cr('#cr-requisitos details[data-req-id="mcr_2_9_3"]');
  credito.requisito_car_aberto = await page.$eval('#cr-requisitos details[data-req-id="mcr_2_9_3"]', (d) => d.open);
  // requisito do edital sem cláusula: entra e fica pendente
  await page.click('details.lab:has(#cr-extra-titulo) summary');
  await page.fill("#cr-extra-titulo", "Declaração de aptidão do edital");
  await page.fill("#cr-extra-resumo", "Exigida pelo edital de teste.");
  await page.click("#cr-extra-adicionar");
  await page.waitForSelector('#cr-requisitos details[data-req-id="edital-1"]', { timeout: 10000 });
  credito.extras = await cr("#cr-extras");
  credito.requisito_edital = await cr('#cr-requisitos details[data-req-id="edital-1"] summary');
  // solo e ZARC: 50/30/20; água disponível pelo SoilGrids; janela da tábua do Ceará
  await page.fill("#cr-areia", "50");
  await page.fill("#cr-silte", "30");
  await page.fill("#cr-argila", "20");
  await page.click("#cr-solo-calcular");
  await page.waitForFunction(() => document.getElementById("cr-solo-resultado").textContent.trim(), null, { timeout: 10000 });
  credito.solo = await cr("#cr-solo-resultado");
  credito.solo_lab = await cr("#cr-solo-lab");
  credito.soilgrids = await consultar("#cr-soilgrids", "#cr-soilgrids-resultado");
  await page.focus("#cr-zarc-cultura");
  await page.waitForFunction(() => document.querySelectorAll("#cr-zarc-cultura option").length > 2, null, { timeout: 20000 });
  const cultura = await page.$$eval("#cr-zarc-cultura option", (o) => (o.find((x) => /^Feijão/.test(x.textContent)) || o.find((x) => x.value) || {}).value);
  await page.selectOption("#cr-zarc-cultura", cultura);
  await page.click("#cr-zarc-janela");
  await page.waitForFunction(() => document.getElementById("cr-zarc-resultado").textContent.trim() ||
    /alerta/.test(document.getElementById("cr-zarc-msg").innerHTML), null, { timeout: 20000 });
  credito.zarc = await cr("#cr-zarc-resultado");
  credito.zarc_msg = await cr("#cr-zarc-msg");
  // irrigação: ET0 da NASA POWER nos 12 meses (editáveis), Kc em seis meses; chuva e contribuição vazias viram 0 visível
  await page.fill("#cr-irr-area", "2");
  await consultar("#cr-irr-power", "#cr-power-resultado");
  credito.et0 = await page.$$eval('#cr-irr-meses input[data-campo="et0"]', (l) => l.map((i) => i.value));
  credito.power = await cr("#cr-power-resultado");
  for (let m = 7; m <= 12; m++) await page.fill(`#cr-irr-meses input[data-mes="${m}"][data-campo="kc"]`, "1,05");
  await page.click("#cr-irr-calcular");
  await page.waitForFunction(() => document.getElementById("cr-irr-resultado").textContent.trim(), null, { timeout: 10000 });
  credito.irrigacao = await cr("#cr-irr-resultado");
  credito.irrigacao_msg = await cr("#cr-irr-msg");
  credito.chuva_visivel = await page.$$eval('#cr-irr-meses input[data-campo="chuva"]', (l) => l.map((i) => i.value));
  // viabilidade: [-1000, 600, 600] a 10% por período; cenários sugeridos; taxas do BCB e produção do município
  await page.fill("#cr-vb-taxa", "10");
  await page.fill('#cr-vb-tabela input[data-t="0"][data-campo="investimento"]', "1000");
  await page.fill('#cr-vb-tabela input[data-t="1"][data-campo="receita"]', "600");
  await page.fill('#cr-vb-tabela input[data-t="2"][data-campo="receita"]', "600");
  await page.click("#cr-vb-calcular");
  await page.waitForFunction(() => document.getElementById("cr-vb-resultado").textContent.trim(), null, { timeout: 10000 });
  credito.viabilidade = await cr("#cr-vb-resultado");
  credito.custo_visivel = await page.$$eval('#cr-vb-tabela input[data-campo="custo"]', (l) => l.map((i) => i.value));
  credito.sgs = await consultar("#cr-sgs", "#cr-sgs-resultado");
  credito.pam = await consultar("#cr-pam", "#cr-pam-resultado");
  // revisão do perfil, salvar, exportar e minuta
  await page.check("#cr-revisado");
  credito.resultado_antes = await cr("#cr-resultado");
  await page.click("#cr-salvar");
  await page.waitForFunction(() => /salvo no aparelho/.test(document.getElementById("cr-salvo").textContent), null, { timeout: 10000 });
  credito.selo_salvo = await cr("#cr-sujo");
  credito.lista_salvos = await cr("#cr-lista");
  credito.exportado = await baixar(page, "#cr-exportar", "dossie.json");
  credito.minuta = await baixar(page, "#cr-minuta", "minuta.pdf");
  credito.tela = limpo(await page.innerText("#painel-credito"));
  credito.banco = await page.evaluate(() => GeoApp.banco.listarDossies());
  credito.levantamentos = await page.evaluate(() => GeoApp.banco.listarLevantamentos().then((l) => l.filter((x) => x.tipo === "territorio").length));
  credito.largura = await page.evaluate(() => document.documentElement.scrollWidth);
  // o que passa da largura da tela fora de uma área de rolagem que caiba nela (para achar a causa quando a largura falha)
  credito.transbordam = await page.evaluate(() => [...document.querySelectorAll("#painel-credito *")].filter((e) => {
    if (e.getBoundingClientRect().right <= innerWidth + 1) return false;
    const r = e.parentElement && e.parentElement.closest(".rolagem");
    return !(r && r.getBoundingClientRect().right <= innerWidth + 1);
  }).slice(0, 8).map((e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (e.className ? "." + String(e.className).replace(/ /g, ".") : "")));
  credito.nome_evidencia = NOME_EVIDENCIA;
  out.credito = credito;
  await capturar(page, "credito");
  await page.click("#aba-amostra");

  // 6. histórico (só as coletas individuais) com mapa e CSV
  await page.click("#abrir-historico");
  out.historico_itens = await page.locator("#lista-historico li").count();
  out.mapa_historico = await page.locator("#historico svg.mapa .ponto").count();
  out["historico.csv"] = await baixar(page, "#exportar-csv", "historico.csv");
  await page.click("#historico [data-fechar]");

  // 7. banco local de análises (amostra + lote), classificado, para o metatreino
  out.banco = await page.evaluate(() => GeoApp.banco.listar().then((l) => l.map((p) => ({
    origem: p.origem, classe: p.classificacao.classe, ordem: p.classificacao.ordem, bioma: p.classificacao.bioma,
    ref: p.rotulo.classe_ref, confirmado: p.rotulo.confirmado, n_carac: (p.caracteristicas || []).length,
    foto: !!p.foto_miniatura, aparelho: p.aparelho, prioridade: p.prioridade_lab.nivel, amostra: p.registro.amostra }))));
  await page.click("#abrir-sobre");
  await page.waitForFunction((n) => document.getElementById("resumo-banco").textContent.startsWith(n + " análise"), out.banco.length);
  out.resumo_banco = (await page.textContent("#resumo-banco")).trim();
  out.nivel_no_sobre = await page.inputValue("#nivel-consentimento");
  out["banco.jsonl"] = await baixar(page, "#exportar-banco", "banco.jsonl");
  out["auditoria.json"] = await baixar(page, "#exportar-auditoria", "auditoria.json");
  out["variaveis.csv"] = await baixar(page, "#exportar-variaveis", "variaveis.csv");
  await page.click("#sobre [data-fechar]");
  out.larguraDoc = await page.evaluate(() => document.documentElement.scrollWidth);
  out.larguraJanela = JANELA.width;

  // 8. persistência do saldo e do banco
  await page.reload();
  out.saldo_apos_recarregar = await saldo(page);
  out.banco_apos_recarregar = await page.evaluate(() => GeoApp.banco.listar().then((l) => l.length));
  out.banco_meteo_apos_recarregar = await page.evaluate(() => Promise.all([GeoApp.banco.listarMeteo(), GeoApp.banco.listarConsultas()])
    .then(([m, c]) => ({ meteo: m.length, consultas: c.length })));
  // o dossiê salvo volta depois de recarregar: aparece na lista e reabre com os mesmos registros
  await page.click("#aba-credito");
  await page.waitForSelector("#cr-lista [data-abrir]", { timeout: 10000 });
  await page.click("#cr-lista [data-abrir]");
  await page.waitForFunction(() => /Tudo salvo/.test(document.getElementById("cr-sujo").textContent), null, { timeout: 10000 });
  out.credito_reaberto = { codigo: limpo(await page.innerText("#cr-codigo")), selo: limpo(await page.innerText("#cr-sujo")),
    resultado: limpo(await page.innerText("#cr-resultado")), data: await page.inputValue("#cr-data"), car: await page.inputValue("#cr-car") };

  // 9. outro aparelho: lote maior que o saldo é bloqueado
  const p2 = await novaPagina(browser, erros);
  await p2.click("#abrir-creditos");
  await tentar(p2, "3");
  await p2.click("#creditos [data-fechar]");
  await p2.click("#aba-lote");
  const muitas = fs.readdirSync(path.join(pasta, "muitas")).sort().map((f) => path.join(pasta, "muitas", f));
  await p2.setInputFiles("#lote-fotos", muitas);
  await p2.click("#lote-processar");
  await p2.waitForSelector("#lote-erro:not([hidden])");
  out.insuficiente = { msg: (await p2.textContent("#lote-erro")).trim(), saldo: await saldo(p2) };

  // 10. aviso amigável: erro durante o uso (o app continua aberto) e falha de carga (o app não iniciou)
  const errosProvocados = [];
  const p3 = await novaPagina(browser, errosProvocados);
  out.aviso_no_inicio = await p3.isVisible("#aviso-erro");
  await p3.evaluate(() => { setTimeout(() => { throw new Error("falha simulada no teste"); }, 0); });
  await p3.waitForSelector("#aviso-erro:not([hidden])", { timeout: 10000 });
  out.aviso = { texto: limpo(await p3.textContent("#aviso-erro")), contato: await p3.getAttribute("#aviso-erro [data-avisar]", "href"),
    papel: await p3.getAttribute("#aviso-erro", "role") };
  await p3.click("#aviso-erro [data-dispensar]");
  out.aviso_fecha = !(await p3.isVisible("#aviso-erro"));
  out.app_segue_aberto = await p3.isVisible("#analisar");
  const ctx4 = await browser.newContext({ viewport: JANELA });
  await ctx4.route("**/app.js", (r) => r.abort());
  const p4 = await ctx4.newPage();
  await p4.goto(base + "index.html");
  await p4.waitForSelector("#aviso-erro:not([hidden])", { timeout: 10000 });
  out.aviso_sem_iniciar = { texto: limpo(await p4.textContent("#aviso-erro")), recarregar: await p4.isVisible("#aviso-erro [data-recarregar]"),
    contato: await p4.getAttribute("#aviso-erro [data-avisar]", "href") };

  // 11. modo seguro (usado pelo APK depois de uma queda do WebView): sem TensorFlow.js nem WebGL, e a análise funciona
  const errosSeguro = [];
  const p5 = await novaPagina(browser, errosSeguro);
  out.normal_tf = await page.evaluate(() => !!(window.tf && GeoApp.estado.tf));
  await p5.goto(base + "index.html?seguro=1&recuperado=1");
  await p5.waitForSelector("#aviso-erro:not([hidden])", { timeout: 10000 });
  out.seguro = { aviso: limpo(await p5.textContent("#aviso-erro")), tf_carregado: await p5.evaluate(() => !!window.tf) };
  await p5.click("#aviso-erro [data-dispensar]");
  await p5.click("#abrir-creditos");
  await tentar(p5, "3");
  await p5.click("#creditos [data-fechar]");
  await p5.setInputFiles("#entrada-galeria", path.join(pasta, "amostra.png"));
  await p5.waitForFunction(() => !document.getElementById("analisar").disabled);
  await p5.click("#analisar");
  await p5.waitForSelector("#resultado:not([hidden]) .classe-principal", { timeout: 60000 });
  out.seguro.classe = limpo(await p5.textContent("#resultado .classe-principal"));
  out.seguro.tf_usado = await p5.evaluate(() => !!GeoApp.estado.tf);
  await p5.click("#abrir-sobre");
  out.seguro.estado = limpo(await p5.textContent("#estado-tecnico"));
  out.seguro.erros = errosSeguro;
  out.classe_normal = limpo(await page.evaluate(() => GeoApp.estado.resultado ? GeoApp.estado.resultado.classes[0].nome : ""));

  out.erros = erros;
  process.stdout.write(JSON.stringify(out));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
