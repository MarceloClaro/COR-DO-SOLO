/* Captura as telas usadas por ferramentas/gerar_demo.py (GIF e MP4 de demonstração do README).
 *
 *   GEOMAKER_CHAVE=<chave de crédito válida> node ferramentas/capturar_telas.js \
 *     --web http://127.0.0.1:8765/ --streamlit http://127.0.0.1:8501/ \
 *     --foto ../imagens/solo3.jpg --lote pasta_do_lote --saida pasta_das_capturas
 *
 * --web       app offline servido por HTTP (por exemplo: python -m http.server -d web 8765)
 * --streamlit app Streamlit rodando (streamlit run app_streamlit.py); sem ele, só as telas do celular
 * --foto      foto da amostra (a mesma nos dois apps)
 * --lote      pasta com as fotos do lote e metadados.csv (com classe_ref), para a tela de validação
 *
 * Grava web_pagina.png (página inteira, cabeçalho estático, sem a barra fixa), web_barra.png (barra
 * fixa do resultado), web_creditos.png (diálogo de créditos logo depois de liberar a chave; o campo
 * da chave fica vazio), web_escuro.png, web_historico.png, st_topo.png, st_resumo.png, st_mapa.png,
 * st_validacao.png e posicoes.json (px CSS: topo, horizonte, resultado e, em "secoes", o y e a
 * altura de cada cartão: foto, local, condições e as seções do resultado). Requer Playwright.
 * Para o vídeo da banca (ferramentas/video), grava também web_inicio.png (app recém-aberto),
 * st_classificacao.png (aba Classificação), st_lote.png (tabela do lote) e st_validacao2.png
 * (matriz de confusão do lote).
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const arg = (nome, padrao) => {
  const i = process.argv.indexOf("--" + nome);
  return i > 0 ? process.argv[i + 1] : padrao;
};
const WEB = arg("web"), ST = arg("streamlit"), FOTO = path.resolve(arg("foto", "")), LOTE = arg("lote");
const SAIDA = path.resolve(arg("saida", "telas"));
const AMOSTRA = { id: "Exemplo Crateús", lat: "-5,18", lon: "-40,68" };
const CHAVE = process.env.GEOMAKER_CHAVE;
fs.mkdirSync(SAIDA, { recursive: true });
const destino = (n) => path.join(SAIDA, n);

/* ------------------------------------------------------------- celular --- */
async function celular(browser, esquema, aoLiberar) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true,
    hasTouch: true, colorScheme: esquema, locale: "pt-BR" });
  await ctx.route((u) => u.protocol === "https:", (r) => r.abort());  // app offline: nada sai do aparelho
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("erro na página:", e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(WEB + "index.html");
  await page.setInputFiles("#entrada-galeria", FOTO);
  await page.waitForFunction(() => !document.getElementById("analisar").disabled);
  await page.fill("#id-amostra", AMOSTRA.id);
  await page.fill("#lat", AMOSTRA.lat);
  await page.fill("#lon", AMOSTRA.lon);
  await page.click('[data-textura="media"]');
  await page.click('[data-horizonte="B"]');
  await page.click("#analisar");
  if (await page.evaluate(() => document.getElementById("creditos").open)) {
    if (!CHAVE) throw new Error("Defina GEOMAKER_CHAVE com uma chave de crédito válida.");
    await page.fill("#chave", CHAVE);
    await page.click("#resgatar");
    await page.waitForSelector("#msg-chave.ok");
    if (aoLiberar) await aoLiberar(page);
    await page.click("#creditos [data-fechar]");
    await page.click("#analisar");
  }
  await page.waitForSelector("#resultado:not([hidden]) .classe-principal", { timeout: 90000 });
  await page.waitForTimeout(1200);
  return { ctx, page };
}

async function rolarAoResultado(page) {
  await page.evaluate(() => {
    const topo = document.querySelector(".topo").getBoundingClientRect().height;
    const r = document.getElementById("resultado").getBoundingClientRect().top + scrollY;
    scrollTo(0, r - topo - 6);
  });
  await page.waitForTimeout(500);
}

async function telaInicial(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true,
    hasTouch: true, colorScheme: "light", locale: "pt-BR" });
  await ctx.route((u) => u.protocol === "https:", (r) => r.abort());
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("erro na página:", e.message));
  await page.goto(WEB + "index.html");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: destino("web_inicio.png") });
  await ctx.close();
}

async function telasCelular(browser) {
  await telaInicial(browser);
  const { ctx, page } = await celular(browser, "light", async (p) => {
    await p.waitForTimeout(400);
    await p.screenshot({ path: destino("web_creditos.png") });
  });
  const pos = await page.evaluate(() => {
    const y = (el) => Math.round(el.getBoundingClientRect().top + scrollY);
    return { topo: Math.round(document.querySelector(".topo").getBoundingClientRect().height),
      horizonte: y(document.getElementById("grupo-horizonte")),
      resultado: y(document.getElementById("resultado")) };
  });
  // barra fixa do resultado, como aparece no pé da tela
  await rolarAoResultado(page);
  await page.locator("#barra-resultado").screenshot({ path: destino("web_barra.png") });
  // página inteira com o cabeçalho estático e sem a barra (o gerador recoloca os dois por cima)
  const estilo = await page.addStyleTag({ content: ".topo{position:static!important}#barra-resultado{visibility:hidden!important}" });
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(300);
  // cartões medidos no mesmo leiaute da captura da página inteira (para recortes e rolagens exatos)
  pos.secoes = await page.evaluate(() => {
    const cartao = (sel) => { const el = document.querySelector(sel); return el && (el.closest("section") || el); };
    const alvos = { foto: "#t-foto", local: "#t-local", condicoes: "#t-cond", resultado: "#resultado .classe-principal",
      classificacao: "#sec-classificacao", indices: "#sec-indices", sensibilidade: "#sec-sensibilidade", mapa: "#sec-mapa",
      onr: "#cartao-onr", composicao: "#sec-composicao", culturas: "#sec-culturas", laudo: "#sec-laudo" };
    const out = {};
    for (const [nome, sel] of Object.entries(alvos)) {
      const el = cartao(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      out[nome] = { y: Math.round(r.top + scrollY), h: Math.round(r.height) };
    }
    return out;
  });
  await page.screenshot({ path: destino("web_pagina.png"), fullPage: true });
  await estilo.evaluate((s) => s.remove());
  // histórico
  await page.click("#abrir-historico");
  await page.waitForTimeout(900);
  await page.screenshot({ path: destino("web_historico.png") });
  fs.writeFileSync(destino("posicoes.json"), JSON.stringify(pos, null, 1));
  await ctx.close();

  const escuro = await celular(browser, "dark");
  await rolarAoResultado(escuro.page);
  await escuro.page.screenshot({ path: destino("web_escuro.png") });
  await escuro.ctx.close();
  return pos;
}

/* ----------------------------------------------------------- Streamlit --- */
async function esperarStreamlit(page) {
  await page.waitForFunction(() => !document.querySelector('[data-testid="stStatusWidget"]'), null, { timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(1500);
}
async function radio(page, grupo, rotulo) {
  await page.locator(`[data-testid="stSidebar"] [role="radiogroup"][aria-label="${grupo}"] label`, { hasText: rotulo }).first().click();
  await esperarStreamlit(page);
}
async function aoTopoDe(page, seletor, folga = 64) {
  await page.locator(seletor).first().evaluate((el, folga) => {
    el.scrollIntoView({ block: "start" });
    let c = el.parentElement;  // o Streamlit rola um contêiner, não a janela
    while (c && !(c.scrollHeight > c.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(c).overflowY))) c = c.parentElement;
    (c || document.scrollingElement).scrollBy(0, -folga);
  }, folga);
  await page.waitForTimeout(700);
}

async function telasStreamlit(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, colorScheme: "light", locale: "pt-BR" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error("erro no Streamlit:", e.message));
  try {
    await streamlitFluxo(page);
  } catch (e) {
    await page.screenshot({ path: destino("erro_streamlit.png") }).catch(() => {});
    throw e;
  } finally {
    await ctx.close();
  }
}

async function streamlitFluxo(page) {
  await page.goto(ST);
  await page.waitForSelector('[data-testid="stSidebar"] input[type="file"]', { state: "attached", timeout: 120000 });
  // botões de quem administra o servidor (Deploy, menu): o público do app publicado não os vê assim
  await page.addStyleTag({ content: '[data-testid="stToolbar"],[data-testid="stAppDeployButton"],[data-testid="stMainMenu"]{display:none!important}' });
  await esperarStreamlit(page);
  await page.setInputFiles('[data-testid="stSidebar"] input[type="file"]', FOTO);
  await esperarStreamlit(page);
  await radio(page, "Textura ao tato", "Média");
  await radio(page, "Horizonte coletado", "B (subsuperfície)");
  const nome = page.locator('[data-testid="stSidebar"] input[aria-label="Identificação da amostra"]');
  await nome.fill(AMOSTRA.id);
  await nome.press("Enter");
  await esperarStreamlit(page);
  await page.locator('[data-testid="stSidebar"] button', { hasText: "Analisar solo" }).click();
  await page.waitForSelector('[role="tab"]', { timeout: 120000 });
  await esperarStreamlit(page);

  await aoTopoDe(page, "h1", 90);
  await page.screenshot({ path: destino("st_topo.png") });
  await aoTopoDe(page, '[role="tablist"]');
  await page.screenshot({ path: destino("st_resumo.png") });
  await page.locator('[role="tab"]', { hasText: "Mapa" }).click();
  await esperarStreamlit(page);
  await aoTopoDe(page, '[role="tablist"]');
  await page.screenshot({ path: destino("st_mapa.png") });
  await page.locator('[role="tab"]', { hasText: "Classificação" }).click();
  await esperarStreamlit(page);
  await aoTopoDe(page, '[role="tablist"]');
  await page.screenshot({ path: destino("st_classificacao.png") });

  if (LOTE) {
    await radio(page, "Modo", "Lote e validação");
    const fotos = fs.readdirSync(LOTE).filter((n) => /\.(png|jpe?g)$/i.test(n)).map((n) => path.join(LOTE, n));
    const entradas = page.locator('[data-testid="stSidebar"] input[type="file"]');
    await entradas.nth(0).setInputFiles(fotos);
    await esperarStreamlit(page);
    await entradas.nth(1).setInputFiles(path.join(LOTE, "metadados.csv"));
    await esperarStreamlit(page);
    await page.locator('[data-testid="stSidebar"] button', { hasText: "Processar lote" }).click();
    await page.getByText("Validação da classificação").waitFor({ timeout: 180000 });
    await esperarStreamlit(page);
    await aoTopoDe(page, 'h3:has-text("Validação da classificação")');
    await page.screenshot({ path: destino("st_validacao.png") });
    await aoTopoDe(page, '[data-testid="stPlotlyChart"]', 150);  // matriz de confusão
    await page.screenshot({ path: destino("st_validacao2.png") });
    await aoTopoDe(page, '[data-testid="stDataFrame"]', 120);  // tabela do lote
    await page.screenshot({ path: destino("st_lote.png") });
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    if (WEB) console.log("celular:", JSON.stringify(await telasCelular(browser)));
    if (ST) { await telasStreamlit(browser); console.log("Streamlit: ok"); }
  } finally {
    await browser.close();
  }
  console.log("capturas em", SAIDA);
})().catch((e) => { console.error(e); process.exit(1); });
