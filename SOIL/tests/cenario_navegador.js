/* Uma análise no Chromium de celular (360 px), com os serviços simulados, para os roteiros *_navegador.js.
 * O ponto é Crateús, a coleta é às 13:00 UTC de 16/12/2026, pela hora da foto, e o relógio da página começa duas horas depois.
 * Uso: const { criar, espera } = require("./cenario_navegador"); const abrir = criar({ base, pasta, erros }); const s = await abrir(browser);
 */
const path = require("path");
const criarServicos = require("./servicos_simulados");

const AGORA = "2026-12-16T15:00:00Z", CRATEUS = ["-5,178", "-40,678"];
const CAPTURAS = process.env.GEOMAKER_CAPTURAS, LIMITE = Number(process.env.GEOMAKER_ESPERA) || 30000;
const limpo = (t) => (t || "").replace(/\s+/g, " ").trim();

/* Uma promessa que o roteiro solta quando quiser. */
function espera() { const e = {}; e.promessa = new Promise((ok) => { e.soltar = ok; }); return e; }

function criar({ base, pasta, erros }) {
  return async function abrir(browser) {
    const servicos = criarServicos(pasta);
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, acceptDownloads: true, locale: "pt-BR", timezoneId: "America/Fortaleza" });
    await ctx.route((u) => u.protocol === "https:", servicos.responder);
    const page = await ctx.newPage(), dialogos = [];
    page.setDefaultTimeout(LIMITE);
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
      reabrir: async () => {
        await page.click("#abrir-historico");
        await page.waitForSelector("#historico [data-abrir]", { timeout: 10000 });
        await page.locator("#historico [data-abrir]").first().click();
        await s.esperar(() => !document.getElementById("historico").open && !document.getElementById("resultado").hidden);
      },
    };
    return s;
  };
}

module.exports = { criar, espera, limpo };
