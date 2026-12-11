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
  out.laudo = await baixar(page, "#laudo-pdf", "laudo.pdf");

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
  await page.click("#sobre [data-fechar]");
  out.larguraDoc = await page.evaluate(() => document.documentElement.scrollWidth);
  out.larguraJanela = JANELA.width;

  // 8. persistência do saldo e do banco
  await page.reload();
  out.saldo_apos_recarregar = await saldo(page);
  out.banco_apos_recarregar = await page.evaluate(() => GeoApp.banco.listar().then((l) => l.length));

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

  out.erros = erros;
  process.stdout.write(JSON.stringify(out));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
