/* Telas do aplicativo no navegador do computador, com um lote de fotos, para o vídeo e o GIF do README (gerar_demo.py).
 *
 *   GEOMAKER_CHAVE=<chave de crédito válida> node telas_navegador.js pasta_do_lote pasta_das_capturas
 *
 * A pasta do lote tem fotos/ e metadados.csv, com classe_ref para a validação. A pasta web/ é servida no endereço público do
 * aplicativo, sem tocar na internet: a análise e a validação rodam no próprio navegador.
 * Grava nav_inicio.png, nav_lote.png, nav_acerto.png, nav_matriz.png e nav.json (onde está cada linha, em px da captura).
 * As telas do celular são de telas_demo.js.
 * Autor: Prof. Marcelo Claro.
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const [lote, saida] = process.argv.slice(2), CHAVE = process.env.GEOMAKER_CHAVE;
if (!lote || !saida || !CHAVE) { console.error("uso: GEOMAKER_CHAVE=<chave> node telas_navegador.js pasta_do_lote pasta_das_capturas"); process.exit(2); }
const WEB = path.resolve(__dirname, "..", "..", "web");
const APP = "https://marceloclaro.github.io/COR-DO-SOLO/app/";
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const JANELA = { width: 832, height: 468 };  // estreita, para o texto continuar legível no vídeo

(async () => {
  fs.mkdirSync(saida, { recursive: true });
  const navegador = await chromium.launch();
  try {
    const ctx = await navegador.newContext({ viewport: JANELA, deviceScaleFactor: 2, colorScheme: "light", locale: "pt-BR", timezoneId: "America/Fortaleza" });
    await ctx.route((u) => u.protocol === "https:", (rota) => {
      const url = rota.request().url();
      if (!url.startsWith(APP)) return rota.abort();
      const arq = path.join(WEB, decodeURIComponent(new URL(url).pathname.slice(new URL(APP).pathname.length)) || "index.html");
      if (!arq.startsWith(WEB) || !fs.existsSync(arq)) return rota.fulfill({ status: 404, body: "" });
      return rota.fulfill({ status: 200, body: fs.readFileSync(arq), contentType: TIPOS[path.extname(arq)] || "application/octet-stream" });
    });
    const page = await ctx.newPage(), erros = [], linhas = {};
    page.on("pageerror", (e) => erros.push(String(e)));
    const tela = async (nome, alvo) => {  // com o alvo logo abaixo do cabeçalho fixo
      if (alvo) await page.locator(alvo).first().evaluate((el) => scrollTo(0, el.getBoundingClientRect().top + scrollY - document.querySelector(".topo").getBoundingClientRect().height - 14));
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(saida, "nav_" + nome + ".png") });
      linhas[nome] = await page.evaluate(() => [...document.querySelectorAll("h2, h3, tr, button, main p")].map((el) => {
        const r = el.getBoundingClientRect(), k = devicePixelRatio;
        return [r.x * k, r.y * k, r.width * k, r.height * k].map(Math.round).concat(el.innerText.replace(/\s+/g, " ").trim().slice(0, 60));
      }).filter((c) => c[2] && c[3] && c[1] > 0 && c[1] + c[3] < innerHeight * devicePixelRatio));
    };
    await page.goto(APP);
    await page.click("#abrir-creditos");
    await page.fill("#chave", CHAVE);
    await page.click("#resgatar");
    await page.waitForSelector("#msg-chave.ok");
    await page.click("#creditos [data-fechar]");
    await page.waitForTimeout(4500);  // avisos passageiros já sumiram
    await tela("inicio");

    await page.click("#aba-lote");
    await page.setInputFiles("#lote-fotos", fs.readdirSync(path.join(lote, "fotos")).sort().map((n) => path.join(lote, "fotos", n)));
    await page.setInputFiles("#lote-meta", path.join(lote, "metadados.csv"));
    await tela("lote", "#painel-lote .cartao");
    await page.click("#lote-processar");
    await page.waitForSelector("#lote-resultado:not([hidden])", { timeout: 180000 });
    await page.waitForTimeout(1500);
    await tela("acerto", '#lote-metricas .cartao:has-text("Validação da classificação")');
    await tela("matriz", '#lote-metricas h3:has-text("Matriz de confusão")');
    if (erros.length) throw new Error("erros na página: " + erros.join("; "));
    fs.writeFileSync(path.join(saida, "nav.json"), JSON.stringify(linhas));
  } finally {
    await navegador.close();
  }
  console.log("capturas em", saida);
})().catch((e) => { console.error(e); process.exit(1); });
