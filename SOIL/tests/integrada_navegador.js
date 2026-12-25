/* O cartão "Análise integrada do solo" no Chromium de celular (360 px): o que falta antes do clima, a classe e os cruzamentos depois da
 * aprovação, a água digitada que muda os sais, o atalho, o laudo com as mesmas frases e a reabertura (docs/CRUZAMENTOS_ESPEC.md, A1 a A4).
 * Imprime um JSON conferido por test_apk.py. Uso: node tests/integrada_navegador.js http://127.0.0.1:porta/ pasta_de_entrada
 */
const { chromium } = require("playwright");
const { criar } = require("./cenario_navegador");

const [base, pasta] = process.argv.slice(2), erros = [], abrir = criar({ base, pasta, erros });
const SAIS = "Cada 100 mm de uma água com CE de 1,2 dS/m";

(async () => {
  const browser = await chromium.launch(), s = await abrir(browser), { page } = s, out = { erros };
  const ler = (funcao) => page.evaluate(funcao);
  // textContent traz também o texto dos quadros fechados
  const cartao = () => ler(() => document.getElementById("integrada-resultado").textContent.replace(/\s+/g, " ").trim());
  const contem = (frase) => page.waitForFunction((f) => (document.getElementById("integrada-resultado") || { textContent: "" }).textContent.includes(f), frase);
  const itens = () => ler(() => [...document.querySelectorAll("#integrada-resultado details .pill")].map((p) => [p.previousElementSibling.textContent, p.textContent, p.closest("details").open]));
  const botoes = () => ler(() => [...document.querySelectorAll("#integrada-resultado [data-ir]")].map((b) => b.getAttribute("data-ir")));

  await s.entrar();
  await s.analisar("campo.jpg", { "id-amostra": "CRA-INTEGRADA", "lab-argila": "20", "lab-p": "6", "lab-k": "30" });
  await contem("Ainda não dá para dizer");
  out.antes = { texto: await cartao(), botoes: await botoes() };

  await s.mapasProntos();
  await s.aprovar();
  await contem("Aptidão agrícola: ");
  out.depois = { texto: await cartao(), itens: await itens(), falta: await botoes() };
  await s.capturar("integrada_claro", "#cartao-integrada");

  // com todos os quadros abertos, nada passa da largura da tela
  await ler(() => document.querySelectorAll("#integrada-resultado details").forEach((d) => { d.open = true; }));
  out.sobra = await ler(() => [...document.querySelectorAll("#integrada-resultado .rolagem")].map((el) => el.scrollWidth - el.clientWidth));
  // o pior caso da tabela dos graus: "moderado" em destaque nas três colunas ainda cabe em 360 px
  out.sobra_pior = await ler(() => {
    const t = document.getElementById("integrada-graus"), c = t.cloneNode(true), caixa = t.closest(".rolagem");
    c.querySelectorAll("td + td").forEach((d) => { d.className = "nao"; d.textContent = "moderado"; });
    t.replaceWith(c);
    const sobra = caixa.scrollWidth - caixa.clientWidth;
    c.replaceWith(t);
    return sobra;
  });
  out.estouro = await ler(() => [...document.querySelectorAll("#cartao-integrada *")]
    .filter((el) => !el.closest(".rolagem") && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline").map((el) => el.tagName + "." + el.className));
  out.largura = await ler(() => [document.documentElement.scrollWidth, Math.ceil(document.getElementById("cartao-integrada").getBoundingClientRect().right)]);
  await page.emulateMedia({ colorScheme: "dark" });
  await s.capturar("integrada_escuro", "#cartao-integrada");
  await page.emulateMedia({ colorScheme: "light" });

  // a condutividade digitada no cartão da água refaz o cruzamento dos sais
  await page.fill('[data-agua="ecw"]', "1,2");
  await page.locator('[data-agua="ecw"]').blur();
  await contem(SAIS);
  out.com_agua = { texto: await cartao(), itens: await itens() };
  await page.click('#atalhos [data-ir="cartao-integrada"]');
  await s.esperar(() => { const r = document.getElementById("cartao-integrada").getBoundingClientRect(); return r.top > -60 && r.top < 300; });
  await s.laudo("laudo_integrada.pdf");

  await page.reload();
  await s.ctx.setOffline(true);
  await s.reabrir();
  await s.mapasProntos();
  await contem(SAIS);
  out.reaberto = await cartao();
  await browser.close();
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e.stack || String(e), erros.join("\n")); process.exit(1); });
