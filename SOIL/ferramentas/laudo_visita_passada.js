/* Laudo de uma visita passada com as fontes meteorológicas reais (critério de entrega de docs/METEOROLOGIA_ESPEC.md).
 *
 * Abre o app web (SOIL/web) num Chromium de celular, servido em https://appassets.androidplatform.net como no APK.
 * A ponte GeoAndroid.meteoBaixar é feita aqui pelo curl, com o User-Agent do app e só nos hosts de GeoMeteo.HOSTS,
 * que é o mesmo caminho da ponte nativa (Meteo.java). O levantamento do território também passa pelo curl.
 * O script analisa a foto (a hora da coleta vem do EXIF), espera a consulta "Na coleta", aprova a revisão como
 * o engenheiro faria e baixa o laudo em PDF. Fonte indisponível sai no laudo como limitação.
 *
 * Uso (na pasta SOIL):
 *   GEOMAKER_CHAVE=<chave de crédito> [GEOMAKER_TOKEN_INMET=<token do engenheiro>] \
 *     node ferramentas/laudo_visita_passada.js foto.jpg <lat> <lon> <pasta_de_saida> [código_da_amostra]
 * O token do INMET, se houver, fica só no armazenamento da página (como no aparelho) e nunca vai para o laudo.
 * Autor: Prof. Marcelo Claro.
 */
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { chromium } = require("playwright");

const [foto, lat, lon, saida, amostra] = process.argv.slice(2);
if (!foto || !lat || !lon || !saida) { console.error("uso: node ferramentas/laudo_visita_passada.js foto.jpg lat lon pasta [amostra]"); process.exit(2); }
const CHAVE = process.env.GEOMAKER_CHAVE;
if (!CHAVE) { console.error("Defina GEOMAKER_CHAVE com uma chave de crédito válida."); process.exit(2); }
const RAIZ = path.resolve(__dirname, "..");
const WEB = path.join(RAIZ, "web");
const AUTOR = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "autor.json"), "utf8"));
const TERRITORIO = JSON.parse(fs.readFileSync(path.join(RAIZ, "dados", "territorio.json"), "utf8"));
const METEO = require(path.join(WEB, "meteorologia.js")).HOSTS;
const UA = "GeoMakerSolo/" + AUTOR.versao + " (Android; +" + AUTOR.projeto + ")";
const APP = "https://appassets.androidplatform.net/";
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const registro = [];

/* GET pelo curl (respeita o proxy e o certificado do sistema), com faixa opcional; devolve status e bytes. */
function curl(url, faixa) {
  return new Promise((ok) => {
    const args = ["-sS", "--max-time", "90", "-A", UA, "-o", "-", "-w", "\n%{http_code}"];
    if (faixa) args.push("-H", "Range: " + faixa);
    args.push(url);
    execFile("curl", args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024 }, (erro, stdout) => {
      const fim = stdout ? stdout.lastIndexOf(10) : -1;
      const status = fim >= 0 ? Number(stdout.slice(fim + 1).toString()) : 0;
      const corpo = fim >= 0 ? stdout.slice(0, fim) : Buffer.alloc(0);
      const semToken = url.replace(/(\/token\/estacao\/[^/]+\/[^/]+\/[^/]+\/)[^/?#]+/, "$1{token}");
      // só o código de saída do curl: a mensagem traz a linha de comando, que pode conter o token
      const falha = erro && !status ? "curl saiu com código " + erro.code : null;
      registro.push({ url: semToken, faixa: faixa || null, status, bytes: corpo.length, erro: falha });
      ok({ status, corpo, erro: falha });
    });
  });
}

(async () => {
  fs.mkdirSync(saida, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, acceptDownloads: true,
    locale: "pt-BR", timezoneId: "America/Fortaleza", geolocation: undefined });
  // app dos assets locais; território pelo curl (no APK a WebView busca direto); o resto da internet fica bloqueado
  await ctx.route((u) => u.protocol === "https:", async (rota) => {
    const u = new URL(rota.request().url());
    if (u.origin + "/" === APP) {
      const arq = path.join(WEB, decodeURIComponent(u.pathname === "/" ? "/index.html" : u.pathname));
      if (!arq.startsWith(WEB) || !fs.existsSync(arq)) return rota.fulfill({ status: 404, body: "" });
      return rota.fulfill({ status: 200, body: fs.readFileSync(arq), contentType: TIPOS[path.extname(arq)] || "application/octet-stream" });
    }
    if (TERRITORIO.hosts.indexOf(u.hostname) >= 0 || METEO.indexOf(u.hostname) >= 0) {
      const r = await curl(u.href);
      return rota.fulfill({ status: r.status || 502, body: r.corpo, headers: { "Access-Control-Allow-Origin": "*" } });
    }
    return rota.fulfill({ status: 403, body: "" });
  });
  const page = await ctx.newPage();
  const erros = [];
  page.on("pageerror", (e) => erros.push(String(e)));
  await page.exposeFunction("__ponteMeteo", async (id, url, faixa) => {
    const ok = /^https:\/\/([^/?#]+)/.exec(url), host = ok ? ok[1].toLowerCase() : "";
    const r = METEO.indexOf(host) >= 0 ? await curl(url, faixa) : { status: 0, corpo: Buffer.alloc(0), erro: "endereço não permitido" };
    await page.evaluate(([i, s, b, e]) => window.GeoMeteo.retorno(i, s, b, e), [id, r.status, r.erro ? "" : r.corpo.toString("base64"), r.erro]);
  });
  const token = process.env.GEOMAKER_TOKEN_INMET || "";
  await page.addInitScript((tk) => {
    window.GeoAndroid = { meteoBaixar: function (id, url, faixa) { window.__ponteMeteo(id, url, faixa); } };
    try { if (tk) localStorage.setItem("geomaker_token_inmet", tk); } catch (e) { /* sem armazenamento */ }
  }, token);
  await page.goto(APP + "index.html");

  // crédito, foto (hora da coleta pelo EXIF), ponto e análise
  await page.click("#abrir-creditos");
  await page.fill("#chave", CHAVE);
  await page.click("#resgatar");
  await page.click("#creditos [data-fechar]");
  await page.setInputFiles("#entrada-galeria", foto);
  await page.waitForFunction(() => !document.getElementById("analisar").disabled && document.getElementById("hora-coleta").value);
  await page.fill("#id-amostra", amostra || "VISITA-01");
  await page.fill("#obs", "Visita de campo; amostra seca ao ar, horizonte A.");
  await page.fill("#lat", String(lat).replace(".", ","));
  await page.fill("#lon", String(lon).replace(".", ","));
  const hora = { campo: await page.inputValue("#hora-coleta"), origem: await page.textContent("#origem-hora") };
  await page.click("#analisar");
  await page.waitForSelector("#resultado:not([hidden]) .classe-principal", { timeout: 120000 });

  // consulta "Na coleta" (automática) e revisão em rascunho
  await page.waitForSelector("#meteo-aprovar, #meteo .alerta", { timeout: 240000 });
  await page.locator("#cartao-meteo").scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(saida, "meteo_rascunho.png"), fullPage: false });
  const rascunho = (await page.textContent("#meteo")).replace(/\s+/g, " ").trim();
  await page.click("#meteo-aprovar");
  await page.locator("#cartao-meteo").screenshot({ path: path.join(saida, "meteo_cartao_aprovado.png") });

  // "Agora": cena de hoje, para comparar (não entra no laudo)
  await page.click('#meteo [data-meteo-modo="agora"]');
  await page.waitForFunction(() => /Nada desta aba entra no laudo/.test(document.getElementById("meteo").textContent), null, { timeout: 240000 });
  const agora = (await page.textContent("#meteo")).replace(/\s+/g, " ").trim();
  await page.locator("#cartao-meteo").screenshot({ path: path.join(saida, "meteo_agora.png") });
  await page.click('#meteo [data-meteo-modo="coleta"]');

  // laudo
  await page.waitForFunction(() => !document.querySelector("#territorio [role=status]"), null, { timeout: 240000 }).catch(() => {});
  const [d] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.click("#laudo-pdf")]);
  const pdf = path.join(saida, d.suggestedFilename());
  await d.saveAs(pdf);
  const guardado = await page.evaluate(() => {
    const m = JSON.parse(localStorage.getItem("geomaker_meteo") || "{}"), h = m[Object.keys(m).sort().pop()];
    return h;
  });
  fs.writeFileSync(path.join(saida, "meteo_historico.json"), JSON.stringify(guardado, (k, v) => (k === "recorte" && v ? v.slice(0, 40) + "…" : v), 2));
  fs.writeFileSync(path.join(saida, "pedidos.json"), JSON.stringify(registro, null, 2));
  console.log(JSON.stringify({ pdf, hora, rascunho, agora, erros, pedidos: registro.length }, null, 2));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
