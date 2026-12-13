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
const externas = [];

/* Os serviços públicos do levantamento respondem com as respostas gravadas do ponto de teste e com
 * imagens sintéticas (tests/test_apk.py grava mapa.png e tile.png): o teste não depende da internet. */
async function servicosFalsos(rota) {
  const url = rota.request().url(), u = new URL(url);
  externas.push(u.hostname);
  const json = (id) => rota.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(RESPOSTAS[id]),
    headers: { "Access-Control-Allow-Origin": "*" } });
  const png = (arq) => rota.fulfill({ status: 200, contentType: "image/png", body: fs.readFileSync(arq), headers: { "Access-Control-Allow-Origin": "*" } });
  // fontes meteorológicas sem dados (sem cena, sem estação, feed de avisos vazio, sem edição do Monitor):
  // o laudo precisa sair com as limitações escritas
  if (url.indexOf("/noaa-goes19/") >= 0 || (METEO.indexOf(u.hostname) >= 0 && u.hostname !== "s3.amazonaws.com")) {
    const corpo = url.indexOf("/noaa-goes19/") >= 0 ? "<ListBucketResult></ListBucketResult>" : u.pathname.endsWith("/avisos/rss") ? "<rss><channel></channel></rss>" :
      u.hostname === "apimsbr.ana.gov.br" ? '{"data":{"list":[]}}' : u.pathname.indexOf("/previsao/") >= 0 ? "{}" : "[]";
    return rota.fulfill({ status: 200, body: corpo, headers: { "Access-Control-Allow-Origin": "*" } });
  }
  if (u.hostname === "s3.amazonaws.com") return png(path.join(pasta, "tile.png"));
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
  // levantamento automático do território (serviços simulados) e mapas no cartão do ONR
  await page.waitForSelector("#territorio .mapas-territorio img", { timeout: 60000 });
  await page.waitForFunction(() => document.querySelectorAll("#territorio .mapas-territorio figure").length >= 6, null, { timeout: 60000 });
  out.territorio_texto = await page.textContent("#territorio");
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
  out["lote.geojson"] = await baixar(page, "#lote-geojson", "lote.geojson");
  out["validacao.pdf"] = await baixar(page, "#lote-pdf", "validacao.pdf");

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
