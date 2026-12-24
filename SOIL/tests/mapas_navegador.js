/* O app no campo, no Chromium de celular (360 px): o laudo espera os mapas, eles ficam no aparelho, a análise reabre sem internet
 * e o levantamento sai sozinho quando o sinal volta. Os cenários rodam ao mesmo tempo, cada um com seu armazenamento.
 * Imprime um JSON conferido por tests/test_apk.py (docs/AGUA_SOLO_ESPEC.md, seções 3 e 7).
 * Uso: node tests/mapas_navegador.js http://127.0.0.1:porta/ pasta_de_entrada
 */
const path = require("path");
const { chromium } = require("playwright");
const criarServicos = require("./servicos_simulados");

const [base, pasta] = process.argv.slice(2);
const AGORA = "2026-12-16T15:00:00Z", CRATEUS = ["-5,178", "-40,678"];   // coleta às 13:00 UTC, pela hora da foto
const CAPTURAS = process.env.GEOMAKER_CAPTURAS, LIMITE = Number(process.env.GEOMAKER_ESPERA) || 30000;
const limpo = (t) => (t || "").replace(/\s+/g, " ").trim();
const erros = [];
const wms = (u) => u.searchParams.get("REQUEST") === "GetMap";
const relevo = (u) => u.hostname === "s3.amazonaws.com" && !u.href.includes("noaa-goes19");

async function abrir(browser) {
  const servicos = criarServicos(pasta);
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, acceptDownloads: true, locale: "pt-BR", timezoneId: "America/Fortaleza" });
  await ctx.route((u) => u.protocol === "https:", servicos.responder);
  const page = await ctx.newPage(), dialogos = [];
  page.on("pageerror", (e) => erros.push("pageerror: " + e));
  page.on("dialog", (d) => { dialogos.push(d.message()); return d.accept(); });
  await page.clock.install({ time: new Date(AGORA) });
  const s = {
    ctx, page, servicos, dialogos,
    texto: (sel) => page.innerText(sel).then(limpo),
    figuras: () => page.locator("#territorio .mapas-territorio figure").count(),
    saldo: async () => Number(limpo(await page.textContent("#saldo-creditos"))),
    esperar: (f, arg) => page.waitForFunction(f, arg, { timeout: LIMITE }),
    capturar: (nome, sel) => (CAPTURAS ? page.locator(sel).screenshot({ path: path.join(CAPTURAS, nome + ".png") }) : null),
    entrar: async () => {
      await page.goto(base + "index.html");
      await page.click("#abrir-creditos");
      await page.fill("#chave", "3");
      await page.click("#resgatar");
      await page.click("#creditos [data-fechar]");
    },
    analisar: async (foto, campos) => {
      await page.setInputFiles("#entrada-galeria", path.join(pasta, foto));
      await s.esperar(() => !document.getElementById("analisar").disabled);
      for (const [id, v] of Object.entries(Object.assign({ lat: CRATEUS[0], lon: CRATEUS[1] }, campos))) await page.locator("#" + id).evaluate((el, x) => { el.value = x; }, v);
      await page.evaluate(() => { GeoApp.estado.analiseId = null; });
      await page.click("#analisar");
      await s.esperar(() => GeoApp.estado.analiseId && !document.getElementById("analisar").disabled);
    },
    mapasProntos: () => s.esperar(() => document.querySelectorAll("#territorio .mapas-territorio figure").length === 8 && document.getElementById("territorio-levantar")),
    aprovar: async () => {
      await page.waitForSelector("#meteo-aprovar", { timeout: 30000 });
      await page.click("#meteo-aprovar");
    },
    laudo: async (nome) => {
      const [d] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.click("#laudo-pdf")]);
      await d.saveAs(path.join(pasta, nome));
    },
  };
  return s;
}
function espera() { const e = {}; e.promessa = new Promise((ok) => { e.soltar = ok; }); return e; }

/* A análise de Crateús: espera, mapas guardados, consultas que falham, outra foto, exportação e reabertura sem internet. */
async function campoEReabertura(browser) {
  const s = await abrir(browser), { page, servicos } = s, campo = {}, reaberta = {};
  await s.entrar();
  const mapas = espera(), meteo = espera();
  servicos.controle.antes = (u) => (wms(u) || relevo(u) ? mapas.promessa.then(() => null) : u.hostname === "power.larc.nasa.gov" ? meteo.promessa.then(() => null) : null);
  await s.analisar("campo.jpg", { "id-amostra": "CRA-01", obs: "Barranco de estrada", "lab-ph": "5,4", prnt: "90" });
  await page.click('[data-cultura="Milho"]');
  campo.botao_antes = await s.texto("#laudo-pdf");
  // a meteorologia ainda está chegando: o botão diz o que falta; em rascunho, o bloqueio aparece sem esperar os mapas
  await page.click("#laudo-pdf");
  await s.esperar(() => /Aguardando/.test(document.getElementById("laudo-pdf").textContent));
  campo.espera_meteo = await s.texto("#laudo-pdf");
  meteo.soltar();
  await page.waitForSelector('#meteo [role="alert"]', { timeout: 30000 });
  campo.bloqueio = await s.texto('#meteo [role="alert"]');
  campo.livre_no_bloqueio = !(await page.isDisabled("#laudo-pdf"));
  await page.click("#meteo-aprovar");
  let baixados = 0;
  page.on("download", () => { baixados++; });
  const pronto = page.waitForEvent("download", { timeout: 30000 }), naBarra = '#barra-resultado [data-acao="laudo"]';
  await page.click(naBarra);
  await s.esperar((sel) => /Aguardando os mapas/.test(document.querySelector(sel).textContent), naBarra);
  await page.waitForTimeout(400);
  campo.espera = { texto: await s.texto(naBarra), baixados, desabilitados: await page.locator('[data-acao="laudo"]:disabled').count() };
  campo.barra_estourada = await page.evaluate(() => [...document.querySelectorAll("#barra-resultado button")].filter((b) => b.scrollWidth > b.clientWidth + 1).length);
  await s.capturar("espera_laudo", "#barra-resultado");
  mapas.soltar();
  await (await pronto).saveAs(path.join(pasta, "laudo_espera.pdf"));
  await s.esperar(() => !document.getElementById("laudo-pdf").disabled);
  campo.botao_depois = await s.texto("#laudo-pdf");
  await s.mapasProntos();
  await s.esperar(() => /guardados neste aparelho/.test(document.getElementById("territorio").textContent));
  campo.cartao = await s.texto("#territorio");

  // consulta que falha por inteiro: fica o levantamento anterior
  const consultarDeNovo = async (aviso) => {
    await page.click("#territorio-levantar");
    await s.esperar((a) => document.getElementById("territorio-levantar") && new RegExp(a).test(document.getElementById("territorio").textContent), aviso);
    return { figuras: await s.figuras(), cartao: await s.texto("#territorio") };
  };
  servicos.controle.antes = () => ({ status: 503, body: "" });
  campo.falhou = await consultarDeNovo("Nenhum serviço respondeu agora");
  await s.capturar("territorio_falhou", "#territorio");
  // consulta sem os quatro mapas WMS: eles continuam sendo os da consulta anterior
  servicos.controle.antes = (u) => (wms(u) ? { status: 503, body: "" } : null);
  await page.click("#territorio-levantar");
  await s.esperar(() => GeoApp.estado.territorio.situacao === "pronto" && Object.values(GeoApp.estado.territorio.imagens).some((im) => im.consulta_em));
  await s.mapasProntos();
  campo.parcial = { figuras: await s.figuras(), antigos: await page.evaluate(() => {
    const ims = GeoApp.estado.territorio.imagens;
    return Object.keys(ims).filter((k) => ims[k].consulta_em);
  }) };
  await s.laudo("laudo_parcial.pdf");
  servicos.controle.antes = null;

  // outra foto escolhida: a análise na tela continua sendo a da primeira
  const sha = await page.evaluate(() => GeoApp.estado.sha256);
  await page.setInputFiles("#entrada-galeria", path.join(pasta, "outra.jpg"));
  await s.esperar((x) => GeoApp.estado.sha256 && GeoApp.estado.sha256 !== x, sha);
  await page.fill("#lab-ph", "7");
  await page.locator("#lab-ph").blur();
  campo.sha_formulario = await page.evaluate(() => GeoApp.estado.sha256);
  await s.laudo("laudo_outra_foto.pdf");
  await page.click("#abrir-sobre");
  const [aud] = await Promise.all([page.waitForEvent("download"), page.click("#exportar-auditoria")]);
  await aud.saveAs(path.join(pasta, "auditoria.json"));

  // recarrega, fica sem internet e reabre pelo histórico
  await page.reload();
  await s.ctx.setOffline(true);
  const pedidos = servicos.externas.length, saldo = await s.saldo();
  await page.click("#abrir-historico");
  await page.waitForSelector("#historico [data-abrir]", { timeout: 10000 });
  reaberta.botoes = await page.locator("#historico [data-abrir]").count();
  await s.capturar("historico", "#historico");
  await page.click("#historico [data-abrir]");
  await s.mapasProntos();
  reaberta.dialogo_fechado = await page.evaluate(() => !document.getElementById("historico").open);
  reaberta.figuras = await s.figuras();
  reaberta.cartao = await s.texto("#territorio");
  reaberta.meteo = await s.texto("#meteo");
  reaberta.cultura = await page.getAttribute('[data-cultura][aria-pressed="true"]', "data-cultura");
  reaberta.campos = await page.evaluate(() => Object.fromEntries(["lab-ph", "prnt", "obs"].map((id) => [id, document.getElementById(id).value])));
  await s.capturar("territorio_salvo", "#territorio");
  await s.laudo("laudo_reaberto.pdf");
  reaberta.saldo = [saldo, await s.saldo()];
  reaberta.pedidos = servicos.externas.length - pedidos;
  reaberta.sem_internet = await consultarDeNovo("Sem internet agora");
  await s.analisar("campo.jpg", { "id-amostra": "CRA-02" });
  await s.mapasProntos();
  await s.esperar(() => GeoApp.banco.listarLevantamentos().then((l) => l.every((x) => x.analises.length === 2)));
  reaberta.nova = { figuras: await s.figuras(), analises: await page.evaluate(() => GeoApp.banco.listarLevantamentos().then((l) => l.map((x) => x.analises.length).slice(-2))) };
  // análise de outra versão do motor: não reabre
  await page.evaluate(() => GeoApp.banco.lerResultado(GeoApp.estado.analiseId).then((r) => GeoApp.banco.salvarResultado(Object.assign(r, { motor_versao: "1.2.0" }))));
  await page.click("#abrir-historico");
  await page.waitForSelector("#historico [data-abrir]", { timeout: 10000 });
  s.dialogos.length = 0;
  await page.locator("#historico [data-abrir]").first().click();
  await s.esperar(() => true);
  for (let i = 0; i < 50 && !s.dialogos.length; i++) await page.waitForTimeout(50);
  reaberta.motor_antigo = s.dialogos.join(" ");
  // apagar o histórico apaga também as análises guardadas por inteiro (com as fotos)
  await page.click("#limpar-historico");
  await s.esperar(() => !document.querySelector("#historico [data-abrir]"));
  reaberta.depois_de_apagar = [await page.locator("#historico [data-abrir]").count(), await page.evaluate(() => GeoApp.banco.idsResultados().then((l) => l.length))];
  await s.ctx.close();
  return { campo, reaberta };
}

/* Análise sem internet; o sinal volta com o resultado na tela. */
async function sinalQueVolta(browser) {
  const s = await abrir(browser), volta = {};
  await s.entrar();
  await s.ctx.setOffline(true);
  await s.analisar("campo.jpg", { "id-amostra": "CRA-03" });
  await s.esperar(() => /Sem internet/.test(document.getElementById("territorio").textContent));
  volta.cartao_antes = await s.texto("#territorio");
  await s.laudo("laudo_sem_internet.pdf");
  await s.ctx.setOffline(false);
  await s.mapasProntos();
  await s.page.waitForSelector("#meteo-aprovar", { timeout: 30000 });
  volta.figuras = await s.figuras();
  volta.meteo = await s.texto("#meteo");
  await s.ctx.close();
  return { volta };
}

/* Um serviço que nunca responde: a espera tem limite. */
async function limiteDaEspera(browser) {
  const s = await abrir(browser), { page } = s;
  await s.entrar();
  await page.evaluate(() => { GeoTerritorio.mapas = () => new Promise(() => {}); });
  await s.analisar("campo.jpg", { "id-amostra": "CRA-04" });
  await s.aprovar();
  await s.esperar(() => GeoApp.estado.territorio.lev && GeoApp.estado.territorio.imagens.magnetismo);
  const pronto = page.waitForEvent("download", { timeout: 30000 });
  await page.click("#laudo-pdf");
  await s.esperar(() => /Aguardando os mapas/.test(document.getElementById("laudo-pdf").textContent));
  await page.clock.fastForward(121000);
  await (await pronto).saveAs(path.join(pasta, "laudo_limite.pdf"));
  await s.ctx.close();
  return {};
}

/* Aparelho com o banco da 1.7.0 (v4) e dados. */
async function migracao(browser) {
  const s = await abrir(browser), { page } = s;
  await page.goto(base + "estilo.css");
  await page.evaluate(() => new Promise((ok, falha) => {
    const r = indexedDB.open("geomaker_solo", 4);
    r.onupgradeneeded = () => {
      const chaves = { analises: "criado_em", meteo: null, consultas: "analise", levantamentos: "ponto", laboratorio: null, estatisticas: null, dossies: "atualizado_em" };
      Object.keys(chaves).forEach((n) => { const l = r.result.createObjectStore(n, { keyPath: "id" }); if (chaves[n]) l.createIndex(chaves[n], chaves[n]); });
    };
    r.onerror = () => falha(r.error);
    r.onsuccess = () => {
      const t = r.result.transaction(["analises", "dossies"], "readwrite");
      t.objectStore("analises").put({ id: "v4-1", criado_em: "2026-12-01T10:00:00Z" });
      t.objectStore("dossies").put({ id: "d1", atualizado_em: "2026-12-01T10:00:00Z" });
      t.oncomplete = () => { r.result.close(); ok(); };
    };
  }));
  await page.goto(base + "index.html");
  const out = await page.evaluate(async () => {
    const analises = (await GeoApp.banco.listar()).map((x) => x.id), dossies = (await GeoApp.banco.listarDossies()).length;
    const db = await new Promise((ok) => { const r = indexedDB.open("geomaker_solo"); r.onsuccess = () => ok(r.result); });
    return { analises, dossies, versao: db.version, lojas: Array.from(db.objectStoreNames) };
  });
  await s.ctx.close();
  return { migracao: out };
}

(async () => {
  const browser = await chromium.launch();
  const partes = await Promise.all([campoEReabertura(browser), sinalQueVolta(browser), limiteDaEspera(browser), migracao(browser)]);
  await browser.close();
  console.log(JSON.stringify(Object.assign({ erros }, ...partes)));
})().catch((e) => { console.error(e.stack || String(e), erros.join("\n")); process.exit(1); });
