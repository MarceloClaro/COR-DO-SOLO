/* O cartão "Imóvel e melhor uso da área" no Chromium de celular (360 px): espera do levantamento, mapa e glebas do polígono do CAR,
 * arquivo GeoJSON, atalho, laudo com a mesma divisão, reabertura sem internet, consulta nova sem o SICAR e mapas de versão anterior
 * (docs/IMOVEL_USO_ESPEC.md, A1 a A5; I22). Imprime um JSON conferido por tests/test_apk.py.
 * Uso: node tests/imovel_navegador.js http://127.0.0.1:porta/ pasta_de_entrada
 */
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { criar, espera } = require("./cenario_navegador");

const [base, pasta] = process.argv.slice(2), erros = [], abrir = criar({ base, pasta, erros });
// a resposta gravada do CAR veio sem a geometria: entra um polígono de cinco lados, de uns 150 ha, em volta do ponto do roteiro
const CAR = JSON.parse(fs.readFileSync(path.join(__dirname, "territorio", "respostas.json"), "utf8")).car;
CAR.features[0].geometry = { type: "Polygon", coordinates: [[[-0.007, -0.005], [0.004, -0.006], [0.007, 0.002], [0.001, 0.006], [-0.006, 0.004], [-0.007, -0.005]]
  .map(([x, y]) => [Number((-40.678 + x).toFixed(6)), Number((-5.178 + y).toFixed(6))])] };

(async () => {
  const browser = await chromium.launch(), s = await abrir(browser), { page } = s, out = { erros }, trava = espera();
  let sicar = "segura";
  s.servicos.controle.antes = async (u) => {
    if (u.hostname !== "geoserver.car.gov.br") return null;
    if (sicar === "fora") return { status: 502, body: "" };
    if (sicar === "segura") await trava.promessa;
    return { status: 200, body: JSON.stringify(CAR) };
  };
  const cartao = () => s.texto("#imovel-resultado");
  const dividido = async () => { await s.mapasProntos(); await s.esperar(() => document.getElementById("imovel-geojson")); };
  const quadros = (abrir) => page.evaluate((x) => { document.querySelectorAll("#imovel-resultado details").forEach((d) => { d.open = x; }); }, abrir);

  await s.entrar();
  await s.analisar("campo.jpg", { "id-amostra": "CRA-IMOVEL" });
  await s.esperar(() => document.querySelector('#imovel-resultado [role="status"]'));
  out.esperando = await cartao();
  trava.soltar();
  sicar = "responde";
  await dividido();
  out.cartao = { texto: await cartao(), mapa: await page.getAttribute("#imovel-resultado svg", "aria-label"), partes: await page.locator("#imovel-resultado svg rect").count(),
    legenda: await page.locator("#imovel-classes tbody tr").count(), abertos: await page.locator("#imovel-resultado details[open]").count() };
  await s.capturar("imovel_claro", "#cartao-imovel");

  // com os dois quadros abertos, nada passa da largura da tela
  await quadros(true);
  out.aberto = await cartao();
  out.sobra = await page.evaluate(() => [...document.querySelectorAll("#imovel-resultado .rolagem")].map((el) => el.scrollWidth - el.clientWidth));
  out.estouro = await page.evaluate(() => [...document.querySelectorAll("#cartao-imovel *")].filter((el) => !el.closest(".rolagem, svg") && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline")
    .map((el) => el.tagName + "." + el.className));
  out.largura = await page.evaluate(() => [document.documentElement.scrollWidth, Math.ceil(document.getElementById("cartao-imovel").getBoundingClientRect().right)]);
  await page.emulateMedia({ colorScheme: "dark" });
  await s.capturar("imovel_escuro", "#cartao-imovel");
  await page.emulateMedia({ colorScheme: "light" });
  await quadros(false);

  // A4: o arquivo do mapa; o atalho leva ao cartão; o laudo sai com a mesma divisão
  const [arquivo] = await Promise.all([page.waitForEvent("download"), page.click("#imovel-geojson")]);
  out.arquivo = arquivo.suggestedFilename();
  await arquivo.saveAs(path.join(pasta, "imovel.geojson"));
  await page.click('#atalhos [data-ir="cartao-imovel"]');
  await s.esperar(() => { const r = document.getElementById("cartao-imovel").getBoundingClientRect(); return r.top > -60 && r.top < 300; });
  await s.aprovar();
  await s.laudo("laudo_imovel.pdf");
  out.guardado = await page.evaluate(async () => {
    const m = (await GeoApp.banco.listarMapas())[0], t = await GeoApp.banco.tudo(), l = t.levantamentos.filter((x) => x.tipo === "territorio")[0];
    return { mapas: m.imovel.glebas.lista.length, levantamento: l.resultado.imovel.glebas.lista.length, grade: "grade" in m };
  });

  // recarregado e sem internet, o cartão volta igual, sem pedido à rede
  await page.reload();
  await s.ctx.setOffline(true);
  const pedidos = s.servicos.externas.length;
  await s.reabrir();
  await dividido();
  out.reaberto = { texto: await cartao(), pedidos: s.servicos.externas.length - pedidos };

  // A1: uma consulta nova sem resposta do SICAR não troca o polígono pela janela
  await s.ctx.setOffline(false);
  sicar = "fora";
  await page.click("#territorio-levantar");
  await s.esperar(() => document.querySelector('#imovel-resultado [role="status"]'));
  await dividido();
  out.sem_sicar = { texto: await cartao(), car: await page.evaluate(() => GeoApp.estado.territorio.lev.resultados.filter((x) => x.id === "car")[0].situacao) };

  // A5: mapas guardados por uma versão sem a divisão; o botão do cartão consulta de novo
  await page.evaluate(async () => { for (const m of await GeoApp.banco.listarMapas()) { delete m.imovel; await GeoApp.banco.salvarMapas(m); } });
  await page.reload();
  await s.reabrir();
  await s.esperar(() => document.getElementById("imovel-levantar"));
  out.antigo = await cartao();
  sicar = "responde";
  await page.click("#imovel-levantar");
  await s.esperar(() => document.querySelector('#imovel-resultado [role="status"]'));
  await dividido();
  out.refeito = await cartao();
  await browser.close();
  console.log(JSON.stringify(out));
})().catch((e) => { console.error(e.stack || String(e), erros.join("\n")); process.exit(1); });
