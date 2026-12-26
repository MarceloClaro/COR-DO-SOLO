/* Serviços públicos simulados nos testes do app no navegador: respostas gravadas e imagens sintéticas (mapa.png e tile.png, que
 * tests/test_apk.py grava na pasta de entrada). Nenhum teste depende da internet.
 * Uso: const servicos = require("./servicos_simulados")(pasta); context.route((u) => u.protocol === "https:", servicos.responder)
 */
const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..");
const ler = (...partes) => JSON.parse(fs.readFileSync(path.join(RAIZ, ...partes), "utf8"));
const TERRITORIO = ler("dados", "territorio.json");
const METEO = require(path.join(RAIZ, "web", "meteorologia.js")).HOSTS;
const ORNL = require("./js/_ornl");
const RESPOSTAS = ler("tests", "territorio", "respostas.json");
// geociências (1.6.0): respostas gravadas da ANA, da NOAA e do ORNL (MODIS por banda) no ponto p1
const GEO = ler("tests", "geociencias", "respostas.json");
const GEOCFG = ler("dados", "geociencias.json");
const BANDAS = Object.fromEntries(Object.entries(GEOCFG.espectral.bandas).map(([k, v]) => [v, k]));
// fontes online do dossiê (1.7.0): respostas gravadas das APIs oficiais (tests/agro/online/capturas.json diz de onde vieram)
const ONLINE = path.join(RAIZ, "tests", "agro", "online");
const CAR_NA_LISTA = "AC-1200013-216D04BF92C04FBEAA086058D52739C6";   // o CAR gravado que consta da lista do MMA
// água no solo (1.8.0): série diária e normais da NASA POWER gravadas em Crateús; valem só para este ponto e esta janela
const AGUA = path.join(RAIZ, "tests", "agua");
const PONTO_AGUA = { lat: -5.178, lon: -40.678, start: "20260818", end: "20261215" };
const ABERTO = { "Access-Control-Allow-Origin": "*" };

module.exports = function servicos(pasta) {
  const externas = [];
  // controle.antes(url): o teste segura uma resposta (promessa) ou a troca por outra ({ status, body });
  // controle.com_defeito: composições do MODIS que o serviço não consegue ler
  const controle = { antes: null, com_defeito: [] };

  async function responder(rota) {
    const url = rota.request().url(), u = new URL(url);
    externas.push(u.hostname);
    const troca = controle.antes ? await controle.antes(u) : null;
    if (troca) return rota.fulfill(Object.assign({ headers: ABERTO }, troca));
    const enviar = (corpo, tipo) => rota.fulfill({ status: 200, contentType: tipo || "application/json", body: corpo, headers: ABERTO });
    const corpo = (obj) => enviar(JSON.stringify(obj));
    const png = (arq) => enviar(fs.readFileSync(arq), "image/png");
    const mapa = () => png(path.join(pasta, "mapa.png"));
    // fontes online do dossiê e da água, antes do ramo meteorológico: a POWER e o INPE também estão em GeoMeteo.HOSTS, e o
    // SoilGrids do território usa o mesmo endereço (com outras propriedades)
    const gravada = (arq, tipo) => enviar(fs.readFileSync(path.join(ONLINE, arq)), tipo);
    if (u.hostname === "power.larc.nasa.gov") {
      const q = u.searchParams, aqui = Number(q.get("latitude")) === PONTO_AGUA.lat && Number(q.get("longitude")) === PONTO_AGUA.lon;
      if (u.pathname === "/api/temporal/daily/point" && aqui && q.get("start") === PONTO_AGUA.start && q.get("end") === PONTO_AGUA.end) {
        return enviar(fs.readFileSync(path.join(AGUA, "power_diario_2026-08-18_12-15.json")));
      }
      if (u.pathname === "/api/temporal/monthly/point") {
        return aqui ? enviar(fs.readFileSync(path.join(AGUA, "power_mensal_2001_2025.json"))) : gravada("power_mensal_2001_2025.json");
      }
    }
    if (u.hostname === "terrabrasilis.dpi.inpe.br" && u.pathname.endsWith("/mcr/download_txt.php")) {
      return gravada(u.searchParams.get("car_imovel") === CAR_NA_LISTA ? "lista_mma_consta.txt" : "lista_mma_crateus.txt", "application/octet-stream");
    }
    if (u.hostname === "rest.isric.org" && u.searchParams.getAll("property").includes("wv0033")) return gravada("soilgrids_agua.json");
    if (u.hostname === "servicodados.ibge.gov.br" && u.pathname.includes("/agregados/5457/")) return gravada("pam_crateus.json");
    const sgs = /\/bcdata\.sgs\.(\d+)\/dados$/.exec(u.pathname);
    if (u.hostname === "api.bcb.gov.br" && sgs && fs.existsSync(path.join(ONLINE, "sgs_" + sgs[1] + ".json"))) return gravada("sgs_" + sgs[1] + ".json");
    // fontes meteorológicas sem dados (sem cena, sem estação, feed de avisos vazio, sem edição do Monitor):
    // o laudo precisa sair com as limitações escritas
    if (url.indexOf("/noaa-goes19/") >= 0 || (METEO.indexOf(u.hostname) >= 0 && u.hostname !== "s3.amazonaws.com")) {
      const vazio = url.indexOf("/noaa-goes19/") >= 0 ? "<ListBucketResult></ListBucketResult>" : u.pathname.endsWith("/avisos/rss") ? "<rss><channel></channel></rss>" :
        u.hostname === "apimsbr.ana.gov.br" ? '{"data":{"list":[]}}' : u.pathname.indexOf("/previsao/") >= 0 ? "{}" : "[]";
      return rota.fulfill({ status: 200, body: vazio, headers: ABERTO });
    }
    if (u.hostname === "s3.amazonaws.com") return png(path.join(pasta, "tile.png"));
    if (url.startsWith(GEOCFG.bacia.divisoes.url + "/")) return corpo(GEO.divisoes.p1);
    if (url.startsWith(GEOCFG.bacia.ottobacia.url + "/")) return corpo(GEO.ottobacia.p1);
    if (url.startsWith(GEOCFG.bacia.trechos.url + "/")) return corpo(GEO.trechos.p1);
    if (url.startsWith(GEOCFG.magnetismo.url + "/identify")) return corpo(GEO.magnetismo.p1);
    if (url.startsWith(GEOCFG.magnetismo.url + "/export")) return mapa();
    if (url.startsWith(GEOCFG.magnetismo.url + "/legend")) return corpo({ layers: [GEO.legenda_magnetica] });
    // o MYD13Q1 serve o território (só o NDVI) e as geociências (todas as bandas): a resposta vai pela banda e pela janela pedidas
    if (url.startsWith(GEOCFG.espectral.url)) {
      const banda = u.searchParams.get("band");
      const r = ORNL.resposta(url, banda ? GEO.modis[BANDAS[banda]] : ORNL.todas(GEO.modis), controle.com_defeito);
      return rota.fulfill({ status: r.status, contentType: "application/json", body: JSON.stringify(r.corpo), headers: ABERTO });
    }
    if (u.searchParams.get("REQUEST") === "GetLegendGraphic") return png(path.join(RAIZ, "tests", "territorio", "legenda_pedologia.png"));
    if (u.searchParams.get("REQUEST") === "GetMap") return mapa();
    const fonte = TERRITORIO.fontes.find((f) => url.startsWith(f.url) &&
      (f.tipo !== "wfs" || (u.searchParams.get("typeName") || "").startsWith(f.camada_wfs.replace("{uf}", ""))));
    if (fonte) return corpo(RESPOSTAS[fonte.id]);
    return rota.fulfill({ status: 404, body: "" });
  }
  return { responder, externas, controle };
};
