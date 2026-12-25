/* O cartão "Hortaliças" no Chromium de celular (360 px): a época antes do clima, a rega depois da aprovação, o mês escolhido, o atalho, o laudo
 * com as mesmas frases e a reabertura sem internet (docs/HORTALICAS_ESPEC.md, seção 6). Imprime um JSON conferido por test_apk.py.
 * Uso: node tests/horta_navegador.js http://127.0.0.1:porta/ pasta_de_entrada
 */
const { chromium } = require("playwright");
const { criar } = require("./cenario_navegador");

const [base, pasta] = process.argv.slice(2), erros = [], abrir = criar({ base, pasta, erros });

(async () => {
  const browser = await chromium.launch(), s = await abrir(browser), { page } = s, out = { erros };
  const ler = (funcao) => page.evaluate(funcao);
  // textContent traz também o texto dos quadros fechados
  const cartao = () => ler(() => document.getElementById("horta-resultado").textContent.replace(/\s+/g, " ").trim());
  const contas = () => ler(() => ({ pilula: document.querySelector("#contas-laudo .pill").textContent, texto: document.getElementById("contas-laudo").textContent.replace(/\s+/g, " ").trim() }));
  const contem = (frase) => page.waitForFunction((f) => (document.getElementById("horta-resultado") || { textContent: "" }).textContent.includes(f), frase);
  const botoes = () => ler(() => [...document.querySelectorAll("#horta-resultado [data-ir]")].map((b) => b.getAttribute("data-ir")));

  await s.entrar();
  await s.analisar("campo.jpg", { "id-amostra": "CRA-HORTA", "argila-b": "40" });
  await contem("Em dezembro, ");
  out.antes = { texto: await cartao(), botoes: await botoes(), contas: await contas() };

  await s.mapasProntos();
  await s.aprovar();
  await contem("L/m² por dia");
  out.depois = { texto: await cartao(), botoes: await botoes(), regiao_oculta: await ler(() => document.querySelector('[data-horta="regiao"]').closest("label").hidden) };
  await s.capturar("horta_claro", "#cartao-horta");
  out.depois.contas = await contas();
  await ler(() => { document.querySelector("#contas-laudo details").open = true; });
  out.contas_estouro = await ler(() => [...document.querySelectorAll("#sec-laudo *")].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline").map((el) => el.tagName));
  await s.capturar("contas_claro", "#sec-laudo");

  // com todos os quadros abertos, nada passa da largura da tela
  await ler(() => document.querySelectorAll("#horta-resultado details").forEach((d) => { d.open = true; }));
  out.estouro = await ler(() => [...document.querySelectorAll("#cartao-horta *")]
    .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline").map((el) => el.tagName + "." + el.className));
  out.largura = await ler(() => [document.documentElement.scrollWidth, Math.ceil(document.getElementById("cartao-horta").getBoundingClientRect().right)]);
  await s.capturar("horta_aberto", "#cartao-horta");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.selectOption('[data-horta="mes"]', "3");
  await contem("Em março, ");
  out.marco = await cartao();
  await ler(() => { const g = document.querySelector("#horta-resultado details"); g.open = true; g.querySelector("details").open = true; });
  await s.capturar("horta_escuro", "#cartao-horta");
  await page.emulateMedia({ colorScheme: "light" });

  await page.click('#atalhos [data-ir="cartao-horta"]');
  await s.esperar(() => { const r = document.getElementById("cartao-horta").getBoundingClientRect(); return r.top > -60 && r.top < 300; });
  await s.laudo("laudo_horta.pdf");

  await page.reload();
  await s.ctx.setOffline(true);
  await s.reabrir();
  await s.mapasProntos();
  await contem("L/m² por dia");
  out.reaberto = await cartao();
  out.mes_reaberto = await ler(() => document.querySelector('[data-horta="mes"]').value);

  // o laboratório digitado depois refaz os critérios do SiBCS e a contraprova da calagem (docs/CRITERIOS_ESPEC.md)
  const criterios = () => ler(() => {
    const t = (sel) => document.querySelector(sel).textContent.replace(/\s+/g, " ").trim();
    return { selo: t("#criterios-sibcs .pill"), texto: t("#criterios-sibcs"), classe: t("#sec-classificacao .classe-topo"), correcao: t("#correcao"), faixas: t("#composicao-faixas"), aviso: t("#lab-aviso") };
  });
  const digitar = (campos) => page.evaluate((c) => Object.entries(c).forEach(([id, v]) => {
    const el = document.getElementById(id);
    el.value = v;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }), campos);
  out.criterios = { antes: await criterios() };
  // de 0 a 20 cm: calagem e faixas; os critérios do B não mudam
  await digitar({ "lab-argila": "35", "lab-t": "9", "lab-m": "5", "lab-v": "45", "lab-ph": "5,6" });
  out.criterios.cima = await criterios();
  await digitar({ "b-t": "25", "b-v": "55", "b-m": "31" });
  out.criterios.depois = await criterios();
  // valor impossível: o aviso diz qual é, e ele não entra na conta
  await digitar({ "b-m": "310" });
  out.criterios.recusado = await criterios();
  await digitar({ "b-m": "31" });
  await ler(() => { document.querySelector("#criterios-sibcs details").open = true; });
  out.criterios.estouro = await ler(() => [...document.querySelectorAll("#sec-classificacao *, #sec-culturas *, #sec-composicao *")]
    .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline" && !el.closest(".rolagem")).map((el) => el.tagName + "." + el.className));
  await s.capturar("criterios_claro", "#sec-classificacao");
  await s.capturar("correcao_claro", "#sec-culturas");
  await s.capturar("composicao_claro", "#sec-composicao");
  await page.emulateMedia({ colorScheme: "dark" });
  await s.capturar("criterios_escuro", "#sec-classificacao");
  await s.capturar("composicao_escuro", "#sec-composicao");
  await ler(() => { document.getElementById("lab-aviso").closest("details").open = true; });
  await s.capturar("laboratorio_escuro", "details.lab:has(#lab-aviso)");
  await page.emulateMedia({ colorScheme: "light" });
  await s.capturar("laboratorio_claro", "details.lab:has(#lab-aviso)");

  // observação que a meteorologia não sustenta: o laudo não sai, e o aviso diz onde corrigir
  await ler(() => { const el = document.getElementById("obs"); el.value = "Tornado no talhão."; el.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.click('#barra-resultado [data-acao="laudo"]');
  await page.waitForSelector('#meteo [role="alert"]', { timeout: 10000 });
  out.sem_suporte = await s.texto('#meteo [role="alert"]');
  await browser.close();
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e.stack || String(e), erros.join("\n")); process.exit(1); });
