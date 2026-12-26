/* Condições meteorológicas na coleta (web/meteorologia.js), conforme docs/METEOROLOGIA_ESPEC.md.
 * Respostas reais das fontes ficam em tests/meteorologia (GOES, RSS e CAP do INMET, edições e recorte do mapa da ANA,
 * estações do INMET). A série horária de chuva é sintética, no formato da API do INMET, porque os dados das estações
 * exigem token pessoal. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { RAIZ } = require("./_iniciar");

const G = require(path.join(RAIZ, "web", "meteorologia.js"));
const FX = path.join(RAIZ, "tests", "meteorologia");
const txt = (n) => fs.readFileSync(path.join(FX, n), "utf8");
const bin = (n) => new Uint8Array(fs.readFileSync(path.join(FX, n)));
const json = (n) => JSON.parse(txt(n));

// visita de teste: Crateús (CE), 11/12/2026 14:00 em Fortaleza = 17:00 UTC; emissão no dia seguinte
const PONTO = { lat: -5.18, lon: -40.67 };
const VISITA = "2026-12-11T17:00:00Z";
const HOJE = "2026-12-12T20:00:22Z";  // a hora 20 ainda não tem lista no S3: vale a cena das 19:50
const COLETA = { lat: PONTO.lat, lon: PONTO.lon, precisao_m: 6, data_hora_utc: VISITA, fuso: "America/Fortaleza", deslocamento_min: -180 };
const IBGE_CRATEUS = "2304103";

/* ---------- série horária sintética no formato do INMET (CHUVA em mm, HR_MEDICAO em UTC) ---------- */
function serie(inicioISO, horas, chuva) {
  const out = [], t0 = Date.parse(inicioISO);
  for (let i = 0; i < horas; i++) {
    const t = new Date(t0 + i * 3600e3).toISOString().slice(0, 19) + "Z";
    const v = chuva(i, t);
    if (v === undefined) continue;  // hora ausente da resposta
    out.push({ CD_ESTACAO: "A342", DT_MEDICAO: t.slice(0, 10), HR_MEDICAO: t.slice(11, 13) + "00", CHUVA: v === null ? null : String(v) });
  }
  return out;
}

/* ---------- busca falsa: cada URL esperada devolve a resposta real (ou sintética) ---------- */
/* Serve um ZIP binário respeitando os pedidos de faixa (sufixo ou [a, b]), como o S3 e o portal do INMET. */
function servirFaixa(bytes, op) {
  let a = 0, b = bytes.length - 1;
  if (op.sufixo) a = Math.max(0, bytes.length - op.sufixo);
  if (op.faixa) { a = op.faixa[0]; b = Math.min(op.faixa[1], bytes.length - 1); }
  return Promise.resolve({ status: op.sufixo || op.faixa ? 206 : 200, bytes: bytes.slice(a, b + 1) });
}
function buscador(extra) {
  const pedidas = [], ops = [];
  const zip = bin("seca_outubro2026_recorte.zip");
  const tabela = Object.assign({
    "https://s3.amazonaws.com/noaa-goes19/?list-type=2&prefix=ABI-L2-CMIPF/2026/345/17/OR_ABI-L2-CMIPF-M6C13": txt("goes_2026_345_17.xml"),
    "https://s3.amazonaws.com/noaa-goes19/?list-type=2&prefix=ABI-L2-CMIPF/2026/345/16/OR_ABI-L2-CMIPF-M6C13": txt("goes_2026_345_16.xml"),
    "https://s3.amazonaws.com/noaa-goes19/?list-type=2&prefix=ABI-L2-CMIPF/2026/346/19/OR_ABI-L2-CMIPF-M6C13": txt("goes_2026_346_19.xml"),
    "https://apiprevmet3.inmet.gov.br/avisos/rss": txt("avisos_rss.xml"),
    "https://apiprevmet3.inmet.gov.br/avisos/rss/56677": txt("cap_56677.xml"),
    "https://apiprevmet3.inmet.gov.br/avisos/rss/56673": txt("cap_56673.xml"),
    "https://apitempo.inmet.gov.br/estacoes/T": txt("inmet_estacoes.json"),
    "https://apimsbr.ana.gov.br/rest/cms-msne/mapa-monitor?final=true&response_format=apil5&use_fk=true&include_all_obj_fk=true&limit=24&orderBy=id,desc": txt("ana_edicoes.json"),
  }, extra || {});
  const buscar = (url, op) => {
    op = op || {};
    pedidas.push(url);
    ops.push({ url, op });
    if (url.endsWith("/outubro2026.zip")) return servirFaixa(zip, op);
    if (tabela[url] instanceof Uint8Array) return servirFaixa(tabela[url], op);
    if (/\/avisos\/rss\/\d+$/.test(url) && !(url in tabela)) {
      // CAP de avisos de outras regiões: polígono no Sul, longe do ponto
      return Promise.resolve({ status: 200, texto: txt("cap_56673.xml") });
    }
    if (url.startsWith("https://satelite.cptec.inpe.br/") && !(url in tabela)) return Promise.resolve({ status: 200, bytes: new Uint8Array([0xff, 0xd8, 0xff]) });
    if (!(url in tabela)) return Promise.resolve({ status: 404, texto: "" });
    const v = tabela[url];
    if (v instanceof Error) return Promise.reject(v);
    if (v && typeof v === "object" && "status" in v) return Promise.resolve(v);
    return Promise.resolve({ status: 200, texto: v });
  };
  return { buscar, pedidas, ops };
}
const decodificarFalso = () => Promise.resolve({ largura: 2192, altura: 2320, recortar: (r) => "data:image/jpeg;base64,RECORTE" + r.x0 + "_" + r.y0 });
const inflar = (b) => Promise.resolve(new Uint8Array(zlib.inflateRawSync(Buffer.from(b))));
const URL_CHUVA = (token) => "https://apitempo.inmet.gov.br/token/estacao/2026-12-08/2026-12-11/A342/" + token;

function opcoes(extra) {
  return Object.assign({ agora: HOJE, decodificar: decodificarFalso, inflar: inflar, municipio: IBGE_CRATEUS }, extra || {});
}

/* =============================== 1. coleta =============================== */
test("coleta: congela ponto, precisão, hora UTC e fuso; recusa coordenada ou data inválida", () => {
  const c = G.coleta(COLETA);
  assert.ok(Object.isFrozen(c));
  assert.equal(c.data_hora_utc, VISITA);
  assert.equal(c.fuso, "America/Fortaleza");
  assert.throws(() => G.coleta(Object.assign({}, COLETA, { lat: -95 })));
  assert.throws(() => G.coleta(Object.assign({}, COLETA, { lon: 200 })));
  assert.throws(() => G.coleta(Object.assign({}, COLETA, { data_hora_utc: "ontem" })));
});

test("coleta: guarda de onde veio a hora (EXIF da foto, arquivo, informada ou análise)", () => {
  assert.equal(G.coleta(COLETA).origem_hora, null);
  assert.equal(G.coleta(Object.assign({}, COLETA, { origem_hora: "exif" })).origem_hora, "exif");
  assert.throws(() => G.coleta(Object.assign({}, COLETA, { origem_hora: "palpite" })));
});

/* JPEG mínimo com EXIF montado à mão. Entradas [tag, tipo, valor]: 2 texto, 3 e 4 inteiros, 5 fração [num, den]. */
function jpegComExif(ifd0, exif, le) {
  const b = new DataView(new ArrayBuffer(1024)), sub = 8 + 2 + 12 * (ifd0.length + 1) + 4;
  let livre = sub + 2 + 12 * exif.length + 4;
  const u16 = (o, v) => b.setUint16(12 + o, v, le), u32 = (o, v) => b.setUint32(12 + o, v, le);
  const bloco = (o, entradas) => {
    u16(o, entradas.length);
    entradas.forEach(([tag, tipo, v], k) => {
      const e = o + 2 + 12 * k;
      u16(e, tag); u16(e + 2, tipo); u32(e + 4, tipo === 2 ? v.length + 1 : 1);
      if (tipo === 2) {
        const onde = v.length + 1 > 4 ? livre : e + 8;
        if (onde === livre) { u32(e + 8, livre); livre += v.length + 1; }
        [...v].forEach((c, i) => b.setUint8(12 + onde + i, c.charCodeAt(0)));
      } else if (tipo === 5) { u32(e + 8, livre); u32(livre, v[0]); u32(livre + 4, v[1]); livre += 8; }
      else (tipo === 3 ? u16 : u32)(e + 8, v);
    });
  };
  b.setUint16(0, 0xffd8); b.setUint16(2, 0xffe1);
  [..."Exif"].forEach((c, i) => b.setUint8(6 + i, c.charCodeAt(0)));
  b.setUint16(12, le ? 0x4949 : 0x4d4d); u16(2, 42); u32(4, 8);
  bloco(8, [...ifd0, [0x8769, 4, sub]]);
  bloco(sub, exif);
  b.setUint16(4, 8 + livre);
  return new Uint8Array(b.buffer, 0, 12 + livre);
}

test("câmera na foto: EXIF com texto, inteiro e fração, nas duas ordens de bytes; sem EXIF dá null", () => {
  const ifd0 = [[0x010f, 2, "samsung"], [0x0110, 2, "S21"]];
  const exif = [[0x829a, 5, [1, 250]], [0x829d, 5, [18, 10]], [0x8827, 3, 50], [0x9003, 2, "2026:12:11 14:00:00"], [0x9209, 3, 16], [0xa403, 3, 1], [0xa20e, 5, [7, 0]]];
  for (const le of [true, false]) {
    const foto = jpegComExif(ifd0, exif, le), t = G.tagsExif(foto);
    assert.deepEqual([t[0x010f], t[0x0110], t[0x829a], t[0x829d], t[0x8827], t[0x9209], t[0xa403]], ["samsung", "S21", 1 / 250, 1.8, 50, 16, 1]);
    assert.equal(t[0xa20e], undefined, "fração com divisor zero não vira número");
    assert.equal(G.dataDaFoto(foto).local, "2026-12-11T14:00:00");
    assert.equal(G.tagsExif(foto.slice(0, 40)), null, "EXIF cortado");
  }
  assert.equal(G.tagsExif(bin("foto_sem_exif.jpg")), null);
});

test("data da foto: EXIF DateTimeOriginal com e sem fuso, nas duas ordens de bytes; sem EXIF dá null", () => {
  // fotos geradas com o Pillow (tests/meteorologia/foto_*.jpg) e conferidas com ele
  assert.deepEqual(G.dataDaFoto(bin("foto_exif_ii_fuso.jpg")), { local: "2026-12-11T14:00:00", deslocamento_min: -180, utc: "2026-12-11T17:00:00Z" });
  assert.deepEqual(G.dataDaFoto(bin("foto_exif_mm_sem_fuso.jpg")), { local: "2026-12-11T13:59:52", deslocamento_min: null, utc: null });
  assert.equal(G.dataDaFoto(bin("foto_sem_exif.jpg")), null);
  assert.equal(G.dataDaFoto(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 4])), null, "EXIF truncado não derruba a leitura");
  assert.equal(G.dataDaFoto(new Uint8Array([1, 2, 3])), null);
});

test("hora local da coleta é mostrada com o fuso e o UTC", () => {
  assert.equal(G.horaLocal(VISITA, -180), "11/12/2026 14:00 (UTC−03:00)");
  assert.equal(G.horaUTC(VISITA), "11/12/2026 17:00 UTC");
});

/* =============================== 3.1 satélite =============================== */
test("lista do GOES: início e fim de cada cena saem do nome do arquivo", () => {
  const cenas = G.lerListaGOES(txt("goes_2026_345_16.xml"));
  assert.equal(cenas.length, 6);
  const u = cenas[cenas.length - 1];
  assert.equal(u.satelite, "GOES-19");
  assert.equal(u.inicio, "2026-12-11T16:50:20.7Z");
  assert.equal(u.fim, "2026-12-11T16:59:52.7Z");
  assert.match(u.chave, /^ABI-L2-CMIPF\/2026\/345\/16\/OR_ABI-L2-CMIPF-M6C13_G19_s20263451650207_/);
});

test("cena da coleta: a que terminou mais perto da visita sem ultrapassá-la", () => {
  const cenas = G.lerListaGOES(txt("goes_2026_345_16.xml")).concat(G.lerListaGOES(txt("goes_2026_345_17.xml")));
  const s = G.selecionarCena(cenas, VISITA);
  assert.equal(s.cena.inicio, "2026-12-11T16:50:20.7Z", "a cena das 17:00 termina às 17:09 e não vale");
  assert.equal(s.delta_min, 0.1);
  // um segundo antes do fim da cena das 16:50: ela ainda não terminou, vale a das 16:40
  const s2 = G.selecionarCena(cenas, "2026-12-11T16:59:52Z");
  assert.equal(s2.cena.inicio, "2026-12-11T16:40:20.9Z");
  assert.equal(G.selecionarCena(cenas, "2026-12-11T15:00:00Z"), null, "nenhuma cena terminada antes da visita");
});

test("URL do CPTEC: horário nominal da cena (início arredondado a 10 min), em UTC", () => {
  const c = { inicio: "2026-12-11T16:50:20.7Z" };
  assert.equal(G.urlCPTEC(c), "https://satelite.cptec.inpe.br/repositoriogoes/goes19/goes19_web/ams_ret_ch13_baixa/2026/12/S11161213_202612111650.jpg");
});

test("georreferência do CPTEC conferida em capitais do litoral", () => {
  const p = (la, lo) => { const r = G.pixelCPTEC(la, lo); return [Math.round(r.x), Math.round(r.y), r.dentro]; };
  assert.deepEqual(p(-3.72, -38.54), [1859, 1003, true]);   // Fortaleza
  assert.deepEqual(p(-8.05, -34.88), [1945, 1105, true]);   // Recife
  assert.deepEqual(p(-12.97, -38.50), [1860, 1220, true]);  // Salvador
  assert.equal(G.pixelCPTEC(40, -40).dentro, false, "acima de 35° N fica fora da imagem");
  assert.equal(G.pixelCPTEC(-10, -10).dentro, false, "a leste de 25° W fica fora da imagem");
});

/* =============================== 3.2 chuva =============================== */
test("estação: a mais próxima entre as que operavam no instante da visita", () => {
  const est = json("inmet_estacoes.json");
  const e = G.estacaoMaisProxima(est, PONTO.lat, PONTO.lon, VISITA);
  assert.equal(e.codigo, "A342");
  assert.equal(e.nome, "CRATEUS");
  assert.equal(e.distancia_km, 0.8);
  // A491 começou a operar em 08/12/2026 21:00 (−03:00): numa visita de 01/12 ela não conta
  const sem342 = est.filter((x) => x.CD_ESTACAO !== "A342");
  assert.equal(G.estacaoMaisProxima(sem342, PONTO.lat, PONTO.lon, VISITA).codigo, "A491");
  assert.equal(G.estacaoMaisProxima(sem342, PONTO.lat, PONTO.lon, "2026-12-01T12:00:00Z").codigo, "A361");
});

test("janelas de 24 h e 72 h terminam na última hora cheia até a visita", () => {
  const j = G.janelasChuva("2026-12-11T17:20:00Z");
  assert.equal(j.h24.inicio, "2026-12-10T17:00:00Z");
  assert.equal(j.h24.fim, "2026-12-11T17:00:00Z");
  assert.equal(j.h24.horas.length, 24);
  assert.equal(j.h24.horas[0], "2026-12-10T18:00:00Z", "a primeira leitura é a da hora que termina às 18:00");
  assert.equal(j.h72.horas.length, 72);
  assert.equal(j.h72.inicio, "2026-12-08T17:00:00Z");
});

test("aceite 2: zero em todas as horas permite afirmar 0 mm", () => {
  const j = G.janelasChuva(VISITA);
  const leit = serie("2026-12-08T12:00:00Z", 90, () => 0);
  const a = G.acumular(leit, j.h24);
  assert.equal(a.completa, true);
  assert.equal(a.soma_mm, 0);
  assert.equal(a.texto, "0 mm");
  assert.equal(G.acumular(leit, j.h72).texto, "0 mm");
});

test("aceite 2: leitura faltando mostra a lacuna e não afirma o acumulado integral", () => {
  const j = G.janelasChuva(VISITA);
  const leit = serie("2026-12-08T12:00:00Z", 90, (i, t) => {
    if (t === "2026-12-11T03:00:00Z") return undefined;  // hora ausente
    if (t === "2026-12-11T04:00:00Z") return null;       // leitura nula
    if (t === "2026-12-11T05:00:00Z") return 2.4;
    return 0;
  });
  const a = G.acumular(leit, j.h24);
  assert.equal(a.completa, false);
  assert.equal(a.esperadas, 24);
  assert.equal(a.recebidas, 22);
  assert.deepEqual(a.lacunas, ["2026-12-11T03:00:00Z", "2026-12-11T04:00:00Z"]);
  assert.equal(a.soma_mm, 2.4);
  assert.equal(a.texto, "pelo menos 2,4 mm (parcial: 22 de 24 h)");
  assert.notEqual(a.texto, "2,4 mm");
});

test("leitura negativa ou não numérica vira lacuna e é registrada como inválida", () => {
  const j = G.janelasChuva(VISITA);
  const leit = serie("2026-12-08T12:00:00Z", 90, (i, t) => (t === "2026-12-11T10:00:00Z" ? -1 : t === "2026-12-11T11:00:00Z" ? "abc" : 0));
  const a = G.acumular(leit, j.h24);
  assert.equal(a.completa, false);
  assert.deepEqual(a.invalidas, ["2026-12-11T10:00:00Z", "2026-12-11T11:00:00Z"]);
});

/* =============================== 3.3 avisos =============================== */
test("RSS e CAP do INMET: emissão, validade, evento, polígono e municípios", () => {
  const itens = G.lerRSS(txt("avisos_rss.xml"));
  assert.equal(itens.length, 10);
  assert.ok(itens.some((i) => i.id === "56677" && i.evento === "Baixa Umidade"));
  const i = itens.find((x) => x.id === "56677");
  assert.equal(i.inicio, "2026-12-11T13:00:00Z", "o RSS dá a hora de Brasília sem fuso: 10:00 −03:00");
  const cap = G.lerCAP(txt("cap_56677.xml"));
  assert.equal(cap.identificador, "urn:oid:2.49.0.0.76.0.2026.28864.3");
  assert.equal(cap.emitido, "2026-12-10T03:00:00Z");
  assert.equal(cap.inicio, "2026-12-11T13:00:00Z");
  assert.equal(cap.fim, "2026-12-12T02:00:00Z");
  assert.equal(cap.evento, "Baixa Umidade");
  assert.ok(cap.poligonos.length >= 1);
  assert.ok(cap.municipios.includes(IBGE_CRATEUS));
});

test("aviso aplicável: emitido até a visita, válido na visita e cobrindo o ponto", () => {
  const cap = G.lerCAP(txt("cap_56677.xml"));
  assert.equal(G.avisoAplicavel(cap, PONTO, VISITA), true);
  assert.equal(G.avisoAplicavel(cap, PONTO, "2026-12-11T12:00:00Z"), false, "antes do início");
  assert.equal(G.avisoAplicavel(cap, PONTO, "2026-12-12T03:00:00Z"), false, "depois do fim");
  assert.equal(G.avisoAplicavel(cap, { lat: -29.7, lon: -53.8 }, VISITA), false, "fora do polígono e do município");
  assert.equal(G.avisoAplicavel(G.lerCAP(txt("cap_56673.xml")), PONTO, VISITA), false, "aviso de outra região");
  const emitidoDepois = Object.assign({}, cap, { emitido: "2026-12-11T18:00:00Z" });
  assert.equal(G.avisoAplicavel(emitidoDepois, PONTO, VISITA), false, "emitido depois da visita");
});

test("aceite 3: consulta de avisos que falhou dá consulta indisponível, nunca ausência", async () => {
  const { buscar } = buscador({ "https://apiprevmet3.inmet.gov.br/avisos/rss": new Error("rede") });
  const r = await G.consultarAvisos(G.coleta(COLETA), opcoes({ buscar }));
  assert.equal(r.estado, "indisponivel");
  assert.equal(r.aplicaveis.length, 0);
  assert.equal(G.textoAvisos(r), "Consulta indisponível: os avisos do INMET não puderam ser consultados.");
});

test("aceite 3: ausência de aviso só com consulta bem-sucedida e histórico que cobre a visita", async () => {
  const { buscar } = buscador();
  // na visita de teste há um aviso aplicável (Baixa Umidade)
  const r = await G.consultarAvisos(G.coleta(COLETA), opcoes({ buscar }));
  assert.equal(r.estado, "ok");
  assert.equal(r.cobertura.verificavel, true);
  assert.deepEqual(r.aplicaveis.map((a) => a.evento), ["Baixa Umidade"]);
  assert.equal(r.aplicaveis[0].url, "https://apiprevmet3.inmet.gov.br/avisos/rss/56677");
  // mesmo feed, ponto sem aviso: ausência afirmada
  const sul = G.coleta(Object.assign({}, COLETA, { lat: -2.9, lon: -41.8 }));
  const r2 = await G.consultarAvisos(sul, opcoes({ buscar, municipio: null }));
  assert.equal(r2.estado, "ok");
  assert.equal(r2.aplicaveis.length, 0);
  assert.equal(G.textoAvisos(r2), "Nenhum aviso do INMET válido no horário da coleta cobria o ponto.");
  // visita antiga demais para o feed (o mais antigo começa em 02/12): histórico não verificável
  const antiga = G.coleta(Object.assign({}, COLETA, { data_hora_utc: "2026-12-05T17:00:00Z" }));
  const r3 = await G.consultarAvisos(antiga, opcoes({ buscar }));
  assert.equal(r3.estado, "historico_nao_verificavel");
  assert.equal(r3.cobertura.verificavel, false);
  assert.match(G.textoAvisos(r3), /^Histórico não verificável/);
});

/* =============================== 3.4 seca =============================== */
test("edição vigente: a mais recente publicada até a visita", () => {
  const eds = json("ana_edicoes.json").data.list;
  assert.equal(G.edicaoVigente(eds, VISITA).nome, "Outubro de 2026");
  // em 10/11 a edição de outubro (publicada em 16/11) ainda não existia
  assert.equal(G.edicaoVigente(eds, "2026-11-10T12:00:00Z").nome, "Setembro de 2026");
  assert.equal(G.edicaoVigente(eds, "2026-09-01T12:00:00Z"), null);
});

test("ZIP lido por partes: só o índice e as entradas da camada de seca são baixados", async () => {
  const { buscar, pedidas } = buscador();
  const url = "https://ana-monitor-secas-files.s3.sa-east-1.amazonaws.com/uploads/mapas/outubro2026.zip";
  const ent = await G.lerEntradasZip(url, ["outubro26.shp", "outubro26.dbf"], { buscar, inflar });
  assert.ok(ent["outubro26.shp"].length > 1000);
  assert.ok(ent["outubro26.dbf"].length > 100);
  assert.equal(pedidas.length, 3, "índice + 2 entradas");
});

test("classe de seca no ponto confere com o shapely no recorte real da ANA", async () => {
  const z = bin("seca_outubro2026_recorte.zip");
  const esp = json("seca_esperado.json").pontos;
  const { buscar } = buscador();
  const ent = await G.lerEntradasZip("https://x/outubro2026.zip", ["outubro26.shp", "outubro26.dbf"], { buscar, inflar });
  assert.ok(z.length > 0);
  const feicoes = G.lerShapefile(ent["outubro26.shp"], ent["outubro26.dbf"]);
  assert.deepEqual(feicoes.map((f) => f.atributos.uf_codigo).sort(), ["s0", "s1", "s2", "s3", "si"]);
  const rot = { s0: "S0", s1: "S1", s2: "S2", s3: "S3", s4: "S4", si: "SSR" };
  for (const [nome, p] of Object.entries(esp)) {
    assert.equal(G.classeSeca(feicoes, p.lat, p.lon), p.classe ? rot[p.classe] : null, nome);
  }
  assert.equal(G.rotuloSeca("S1"), "S1 – seca moderada");
  assert.equal(G.rotuloSeca("SSR"), "sem seca relativa");
});

/* =============================== orquestração =============================== */
test("aceite 1: coleta ontem, emissão hoje: o laudo usa a cena da visita e 'Agora' a de hoje", async () => {
  const { buscar } = buscador();
  const c = G.coleta(COLETA);
  const naColeta = await G.consultarSatelite(c, opcoes({ buscar, modo: "coleta" }));
  assert.equal(naColeta.estado, "ok");
  assert.equal(naColeta.cena.inicio, "2026-12-11T16:50:20.7Z");
  assert.equal(naColeta.delta_min, 0.1);
  assert.equal(naColeta.imagem.url, "https://satelite.cptec.inpe.br/repositoriogoes/goes19/goes19_web/ams_ret_ch13_baixa/2026/12/S11161213_202612111650.jpg");
  assert.equal(naColeta.imagem.conferida, true);
  assert.equal(naColeta.imagem.perfil, "cptec_ams_ret_2192x2320");
  assert.match(naColeta.imagem.recorte, /^data:image\/jpeg;base64,/);
  assert.match(G.textoSatelite(naColeta), /terminou 0,1 min antes da coleta/);

  const agora = await G.consultarSatelite(c, opcoes({ buscar, modo: "agora" }));
  assert.equal(agora.estado, "ok");
  assert.equal(agora.cena.inicio, "2026-12-12T19:50:20.8Z");
  assert.equal(agora.idade_min, 0.5);
  assert.notEqual(agora.cena.chave, naColeta.cena.chave);
});

const CPTEC_DIR = "https://satelite.cptec.inpe.br/repositoriogoes/goes19/goes19_web/ams_ret_ch13_baixa/2026/12/";
test("'Agora': imagem da cena mais nova ainda não publicada no CPTEC usa a anterior; 'Na coleta' não troca de cena", async () => {
  const { buscar, pedidas } = buscador({
    [CPTEC_DIR + "S11161213_202612121950.jpg"]: { status: 404, texto: "" },
    [CPTEC_DIR + "S11161213_202612111650.jpg"]: { status: 404, texto: "" },
  });
  const c = G.coleta(COLETA);
  const agora = await G.consultarSatelite(c, opcoes({ buscar, modo: "agora" }));
  assert.equal(agora.estado, "ok");
  assert.equal(agora.cena.inicio, "2026-12-12T19:40:20.8Z");
  assert.equal(agora.idade_min, 10.5);
  assert.equal(agora.imagem.url, CPTEC_DIR + "S11161213_202612121940.jpg");
  assert.ok(pedidas.indexOf(CPTEC_DIR + "S11161213_202612121950.jpg") >= 0);
  assert.match(agora.nota, /19:50:20 UTC ainda não foi publicada pelo CPTEC/);
  assert.ok(agora.fontes.indexOf(CPTEC_DIR + "S11161213_202612121950.jpg") < 0);

  const naColeta = await G.consultarSatelite(c, opcoes({ buscar, modo: "coleta" }));
  assert.equal(naColeta.estado, "nao_conferida");
  assert.equal(naColeta.cena.inicio, "2026-12-11T16:50:20.7Z");
  assert.match(naColeta.motivo, /HTTP 404/);
});

test("falha de rede na ponte nativa: repete uma vez e, se persistir, diz só que a rede não respondeu", async () => {
  const chamadas = [];
  let falhar = 1;
  global.window = { GeoAndroid: { meteoBaixar(id, url, faixa) {
    chamadas.push([url, faixa]);
    setImmediate(() => {
      if (falhar-- > 0) G.retorno(id, 0, "", "Unable to resolve host \"apitempo.inmet.gov.br\": No address associated with hostname");
      else G.retorno(id, 200, Buffer.from("[]").toString("base64"), null);
    });
  } } };
  try {
    const r = await G.buscarPadrao("https://apitempo.inmet.gov.br/estacoes/T", { espera_ms: 1 });
    assert.equal(r.status, 200);
    assert.equal(r.texto, "[]");
    assert.equal(chamadas.length, 2);

    falhar = 9;
    chamadas.length = 0;
    await assert.rejects(G.buscarPadrao("https://apitempo.inmet.gov.br/estacoes/T", { espera_ms: 1 }), (e) => {
      assert.equal(e.message, "sem resposta pela rede");
      return true;
    });
    assert.equal(chamadas.length, 2);
    await assert.rejects(G.buscarPadrao("https://exemplo.com/x", { espera_ms: 1 }), /endereço não permitido/);
    assert.equal(chamadas.length, 2);
  } finally {
    delete global.window;
  }
});

test("A67: servidor sobrecarregado na meteorologia: um segundo pedido; a recusa que ficar leva o código", async () => {
  const antes = global.fetch, caiu = () => new TypeError("Failed to fetch");
  async function pedir(respostas) {
    let n = 0;
    global.fetch = () => {
      const r = respostas[n++], corpo = Buffer.from("resposta " + n);
      return typeof r === "number" ? Promise.resolve({ status: r, arrayBuffer: () => Promise.resolve(corpo) }) : Promise.reject(r);
    };
    const r = await G.buscarPadrao("https://apitempo.inmet.gov.br/estacoes/T", { espera_ms: 1 });
    return [r.status, r.texto, n];
  }
  try {
    for (const codigo of [502, 503, 504]) assert.deepEqual(await pedir([codigo, 200]), [200, "resposta 2", 2]);
    assert.deepEqual(await pedir([503, 504, 200]), [504, "resposta 2", 2]);
    assert.deepEqual(await pedir([503, caiu(), 200]), [503, "resposta 1", 2], "o segundo pedido não chegou: fica a recusa do primeiro");
    assert.deepEqual(await pedir([caiu(), 503, 200]), [503, "resposta 2", 2]);
    for (const codigo of [400, 404, 429, 500]) assert.deepEqual(await pedir([codigo, 200]), [codigo, "resposta 1", 1]);
  } finally { global.fetch = antes; }
});

test("imagem do CPTEC com outro tamanho: cena registrada, ponto não marcado", async () => {
  const { buscar } = buscador();
  const dec = () => Promise.resolve({ largura: 1000, altura: 1000, recortar: () => "x" });
  const r = await G.consultarSatelite(G.coleta(COLETA), opcoes({ buscar, modo: "coleta", decodificar: dec }));
  assert.equal(r.estado, "nao_conferida");
  assert.equal(r.cena.inicio, "2026-12-11T16:50:20.7Z");
  assert.equal(r.imagem.recorte, null);
});

test("chuva sem token: consulta indisponível com o motivo, sem chamar a API de dados", async () => {
  const { buscar, pedidas } = buscador();
  const r = await G.consultarChuva(G.coleta(COLETA), opcoes({ buscar }));
  assert.equal(r.estado, "indisponivel");
  assert.match(r.motivo, /token/);
  assert.match(r.motivo, /arquivo de dados históricos/);
  assert.equal(r.estacao.codigo, "A342", "a estação é identificada mesmo sem token");
  assert.ok(!pedidas.some((u) => u.includes("/token/")));
});

test("chuva com token: acumulados e fonte sem o token gravado", async () => {
  const leit = serie("2026-12-08T00:00:00Z", 96, () => 0);
  const { buscar } = buscador({ [URL_CHUVA("TKN123")]: JSON.stringify(leit) });
  const r = await G.consultarChuva(G.coleta(COLETA), opcoes({ buscar, token_inmet: "TKN123" }));
  assert.equal(r.estado, "ok");
  assert.equal(r.h24.texto, "0 mm");
  assert.equal(r.h72.texto, "0 mm");
  assert.ok(r.fontes.every((f) => !f.includes("TKN123")), "o token nunca vai para o laudo");
  // INMET responde 204 (token recusado ou sem dados)
  const b2 = buscador({ [URL_CHUVA("RUIM")]: { status: 204, texto: "" } });
  const r2 = await G.consultarChuva(G.coleta(COLETA), opcoes({ buscar: b2.buscar, token_inmet: "RUIM" }));
  assert.equal(r2.estado, "indisponivel");
});

const HIST = (ano) => "https://portal.inmet.gov.br/uploads/dadoshistoricos/" + ano + ".zip";
const ESPC = json("chuva_sem_token_esperado.json");     // somas calculadas em Python a partir das fontes reais
const COLETA_NOV = Object.assign({}, COLETA, { data_hora_utc: ESPC.chuva_visita });  // 17/11/2026 15:00 UTC, dia seguinte a 11,4 mm
function buscadorSemToken(extra) {
  return buscador(Object.assign({
    [HIST(2026)]: bin("inmet_historico_2026_recorte.zip"),
    [ESPC.power_url]: txt("power_2026-11-27_30.json"),
    [ESPC.power3_url]: txt("power_2026-11-14_17.json"),
    [ESPC.power2_url]: txt("power_2026-12-08_11.json"),
  }, extra || {}));
}

test("chuva sem token: medição horária da mesma estação no arquivo de dados históricos do INMET, lido por partes", async () => {
  const { buscar, pedidas, ops } = buscadorSemToken();
  const r = await G.consultarChuva(G.coleta(COLETA_NOV), opcoes({ buscar, modo: "coleta" }));
  assert.equal(r.estado, "ok", r.motivo);
  assert.equal(r.origem, "inmet_historico");
  assert.equal(r.tipo, "medicao");
  assert.equal(r.estacao.codigo, "A342");
  for (const k of ["h24", "h72"]) {
    assert.equal(r[k].soma_mm, ESPC["chuva_" + k].soma_mm, k);
    assert.equal(r[k].recebidas, ESPC["chuva_" + k].recebidas, k);
    assert.equal(r[k].inicio, ESPC["chuva_" + k].inicio, k);
    assert.equal(r[k].fim, ESPC["chuva_" + k].fim, k);
  }
  assert.deepEqual(r.arquivos, [{ url: HIST(2026), entrada: ESPC.entrada, ate: "2026-11-30" }]);
  assert.ok(r.fontes.includes(HIST(2026) + "#" + ESPC.entrada));
  // nada da API com token; o ZIP (90 MB no portal) é lido só por faixas: fim, índice (> 64 KB) e a entrada da estação
  assert.ok(!pedidas.some((u) => u.includes("/token/")));
  const doZip = ops.filter((x) => x.url === HIST(2026));
  assert.ok(doZip.length >= 3 && doZip.every((x) => x.op.faixa || x.op.sufixo), "só pedidos de faixa");
  assert.match(G.textoChuva(r), /arquivo de dados históricos do INMET/);
  assert.match(G.textoChuva(r), /11,6 mm/);
});

test("arquivo histórico que ainda não chega à visita: indisponível, com a data até onde vai, sem baixar o CSV", async () => {
  const { buscar, ops } = buscadorSemToken();
  const r = await G.consultarChuva(G.coleta(COLETA), opcoes({ buscar, modo: "coleta" }));
  assert.equal(r.estado, "indisponivel");
  assert.match(r.motivo, /token pessoal/);
  assert.match(r.motivo, /vai até 30\/11\/2026/);
  assert.match(r.motivo, /72 h anteriores ainda não estão nele/);
  // o nome da entrada já diz até onde o arquivo vai: só o fim do ZIP e o índice são lidos, o CSV da estação não
  assert.equal(ops.filter((x) => x.url === HIST(2026)).length, 2);
  assert.ok(r.fontes.includes(HIST(2026) + "#" + ESPC.entrada));
  assert.equal(r.estacao.codigo, "A342");
});

test("token recusado: a chuva vem do arquivo histórico e a recusa fica registrada, sem o token", async () => {
  const { buscar } = buscadorSemToken({ "https://apitempo.inmet.gov.br/token/estacao/2026-11-14/2026-11-17/A342/TKN": { status: 204, texto: "" } });
  const r = await G.consultarChuva(G.coleta(COLETA_NOV), opcoes({ buscar, modo: "coleta", token_inmet: "TKN" }));
  assert.equal(r.estado, "ok");
  assert.equal(r.origem, "inmet_historico");
  assert.equal(r.h24.soma_mm, ESPC.chuva_h24.soma_mm);
  assert.match(r.nota, /HTTP 204/);
  assert.ok(!JSON.stringify(r).includes("TKN"));
});

test("virada do ano: pede os arquivos dos dois anos; o ano sem arquivo vira lacuna, nunca 0 mm", async () => {
  const { buscar, pedidas } = buscadorSemToken();
  const r = await G.consultarChuva(G.coleta(Object.assign({}, COLETA, { data_hora_utc: "2026-01-01T02:00:00Z" })), opcoes({ buscar, modo: "coleta" }));
  assert.ok(pedidas.includes(HIST(2025)) && pedidas.includes(HIST(2026)));
  assert.equal(r.estado, "ok");
  assert.equal(r.h72.recebidas, 0);
  assert.equal(r.h72.lacunas.length, 72);
  assert.match(r.h72.texto, /sem leituras/);
  assert.match(r.nota, /2025[^;]*HTTP 404/);
});

test("NASA POWER: estimativa de modelo separada da medição, com o rótulo da hora passado ao fim da hora", async () => {
  const { buscar } = buscadorSemToken();
  const r = await G.consultarChuvaModelo(G.coleta(COLETA_NOV), opcoes({ buscar, modo: "coleta" }));
  assert.equal(r.estado, "ok", r.motivo);
  assert.equal(r.tipo, "modelo");
  assert.deepEqual(r.fontes, [ESPC.power3_url]);
  assert.equal(r.unidade_fonte, "mm/hour");
  assert.deepEqual([r.ponto_fonte.lat, r.ponto_fonte.lon], [-5.18, -40.67]);
  for (const k of ["h24", "h72"]) {
    assert.equal(r[k].soma_mm, ESPC["power3_" + k].soma_mm, k);
    assert.equal(r[k].recebidas, ESPC["power3_" + k].recebidas, k);
    assert.equal(r[k].fim, ESPC["power3_" + k].fim, k);
  }
  const t = G.textoChuvaModelo(r);
  assert.match(t, /não é medição/);
  assert.match(t, /0,5° × 0,625°/);
  assert.match(t, /2,7 mm/);
});

test("NASA POWER sem as últimas horas publicadas: lacuna com o atraso da fonte, nunca 0 mm", async () => {
  const { buscar } = buscadorSemToken();
  const r = await G.consultarChuvaModelo(G.coleta(COLETA), opcoes({ buscar, modo: "coleta" }));
  assert.equal(r.estado, "ok");
  assert.equal(r.h24.recebidas, ESPC.power2_h24.recebidas);
  assert.equal(r.h24.completa, false);
  const t = G.textoChuvaModelo(r);
  assert.match(t, /pelo menos 0,3 mm/);
  assert.match(t, /atraso/);
  assert.ok(G.limitacoes({ modo: "coleta", chuva_modelo: r }).some((l) => /estimada/i.test(l) && /incompleta/.test(l)));
  const fora = await G.consultarChuvaModelo(G.coleta(COLETA_NOV), opcoes({ buscar: buscador().buscar, modo: "coleta" }));
  assert.equal(fora.estado, "indisponivel");
  assert.ok(G.limitacoes({ modo: "coleta", chuva_modelo: fora }).some((l) => /estimada/i.test(l) && /indisponível/.test(l)));
});

test("consultar 'Na coleta' traz a chuva medida e a estimada; a auditoria confere as duas", async () => {
  const { buscar } = buscadorSemToken();
  const c = G.coleta(COLETA_NOV);
  const p = await G.consultar(c, opcoes({ buscar, modo: "coleta" }));
  assert.equal(p.chuva.origem, "inmet_historico");
  assert.equal(p.chuva_modelo.tipo, "modelo");
  const aud = G.auditar(c, p), de = (prod) => aud.filter((a) => a.produto === prod);
  ["localizacao", "cronologia", "unidade", "cobertura", "procedencia"].forEach((v) =>
    assert.ok(de("chuva_modelo").some((a) => a.verificacao === v && a.resultado === "ok"), v + ": " + JSON.stringify(de("chuva_modelo"))));
  const errada = JSON.parse(JSON.stringify(p));
  errada.chuva_modelo.unidade_fonte = "kg m-2 s-1";
  assert.ok(G.auditar(c, errada).some((a) => a.produto === "chuva_modelo" && a.verificacao === "unidade" && a.resultado === "bloqueio"));
  const longe = JSON.parse(JSON.stringify(p));
  longe.chuva_modelo.ponto_fonte = { lat: -3.7, lon: -38.5 };
  assert.ok(G.auditar(c, longe).some((a) => a.produto === "chuva_modelo" && a.verificacao === "localizacao" && a.resultado === "bloqueio"));
  // a estimativa não sustenta afirmação de chuva no talhão: só a medição da estação
  const v = G.validarTexto("Choveu 3 mm nas 24 h anteriores.", Object.assign({}, p, { chuva: { estado: "indisponivel" } }));
  assert.ok(v.some((x) => x.resultado === "bloqueio"));
  // 'Agora' não consulta a estimativa (é para planejar; a NASA POWER chega com 2 a 3 dias)
  const ag = await G.consultar(c, opcoes({ buscar, modo: "agora" }));
  assert.equal(ag.chuva_modelo, undefined);
});

test("seca na coleta: edição vigente, classe regional e texto da UF", async () => {
  const { buscar } = buscador();
  const r = await G.consultarSeca(G.coleta(COLETA), opcoes({ buscar }));
  assert.equal(r.estado, "ok");
  assert.equal(r.classe, "S1");
  assert.equal(r.edicao.nome, "Outubro de 2026");
  assert.equal(r.edicao.publicada_em, "2026-11-16T18:57:03-03:00");
  assert.equal(r.edicao.shapefile, "https://ana-monitor-secas-files.s3.sa-east-1.amazonaws.com/uploads/mapas/outubro2026.zip");
  assert.match(r.texto_uf, /Cear/);
  assert.match(G.textoSeca(r), /condição regional/);
});

/* =============================== 5. auditoria =============================== */
async function produtosDaVisita(extra) {
  const leit = serie("2026-12-08T00:00:00Z", 96, () => 0);
  const { buscar } = buscador(Object.assign({ [URL_CHUVA("TKN")]: JSON.stringify(leit) }, extra || {}));
  return G.consultar(G.coleta(COLETA), opcoes({ buscar, modo: "coleta", token_inmet: "TKN" }));
}

test("auditoria: produtos da visita passam em localização, cronologia, unidade, cobertura e procedência", async () => {
  const p = await produtosDaVisita();
  const a = G.auditar(G.coleta(COLETA), p);
  const tipos = new Set(a.map((x) => x.verificacao));
  ["localizacao", "cronologia", "unidade", "cobertura", "procedencia"].forEach((t) => assert.ok(tipos.has(t), t));
  assert.deepEqual(a.filter((x) => x.resultado === "bloqueio"), []);
});

test("auditoria bloqueia cena posterior à visita, aviso emitido depois e edição de seca futura", async () => {
  const p = JSON.parse(JSON.stringify(await produtosDaVisita()));
  p.satelite.cena.fim = "2026-12-11T17:09:52.5Z";
  p.avisos.aplicaveis[0].emitido = "2026-12-11T18:00:00Z";
  p.seca.edicao.publicada_em = "2026-12-16T12:00:00-03:00";
  const a = G.auditar(G.coleta(COLETA), p).filter((x) => x.resultado === "bloqueio");
  assert.deepEqual(a.map((x) => x.produto).sort(), ["avisos", "satelite", "seca"]);
  assert.ok(a.every((x) => x.verificacao === "cronologia"));
});

test("auditoria bloqueia ponto trocado, unidade errada e produto sem fonte", async () => {
  const p = JSON.parse(JSON.stringify(await produtosDaVisita()));
  p.ponto = { lat: -5.3, lon: -40.67 };
  p.chuva.unidade = "pol";
  p.seca.fontes = [];
  const a = G.auditar(G.coleta(COLETA), p).filter((x) => x.resultado === "bloqueio");
  const v = a.map((x) => x.verificacao);
  assert.ok(v.includes("localizacao"));
  assert.ok(v.includes("unidade"));
  assert.ok(v.includes("procedencia"));
});

test("auditoria: estação distante e série incompleta são alertas, não bloqueios", async () => {
  const p = JSON.parse(JSON.stringify(await produtosDaVisita()));
  p.chuva.estacao.distancia_km = 72.4;
  p.chuva.h24.completa = false;
  const a = G.auditar(G.coleta(COLETA), p);
  assert.ok(a.some((x) => x.resultado === "alerta" && /72,4 km/.test(x.mensagem)));
  assert.ok(a.some((x) => x.resultado === "alerta" && /incompleta/.test(x.mensagem)));
  assert.deepEqual(a.filter((x) => x.resultado === "bloqueio"), []);
});

/* =============================== 6. validação das conclusões =============================== */
test("aceite 4: nuvens frias na imagem e texto que afirma tornado no talhão: bloqueio até a correção", async () => {
  const p = await produtosDaVisita();
  const v = G.validarTexto("Nuvens frias na imagem; houve tornado no talhão durante a coleta.", p);
  const b = v.filter((x) => x.resultado === "bloqueio");
  assert.equal(b.length, 1);
  assert.equal(b[0].afirmacao, "tornado");
  assert.match(b[0].motivo, /nenhum aviso oficial aplicável cita tornado/);
  // texto corrigido: sem a afirmação, nada bloqueia
  assert.deepEqual(G.validarTexto("Nuvens frias na imagem de satélite no horário da coleta.", p).filter((x) => x.resultado === "bloqueio"), []);
  // com um aviso oficial aplicável que cita tornado, a afirmação tem suporte
  const p2 = JSON.parse(JSON.stringify(p));
  p2.avisos.aplicaveis.push(Object.assign(G.lerCAP(txt("cap_sintetico_tornado.xml")), { url: "x" }));
  assert.deepEqual(G.validarTexto("houve tornado no talhão", p2).filter((x) => x.resultado === "bloqueio"), []);
});

test("validação: chuva, seca e avisos conferidos com a evidência", async () => {
  const p = await produtosDaVisita();
  const bloq = (t, prod) => G.validarTexto(t, prod || p).filter((x) => x.resultado === "bloqueio").map((x) => x.afirmacao);
  assert.deepEqual(bloq("Não choveu nas 72 h anteriores."), []);
  assert.deepEqual(bloq("Choveu 12 mm nas últimas 24 h."), ["chuva"]);
  assert.deepEqual(bloq("Temporal forte na véspera."), ["temporal"]);
  assert.deepEqual(bloq("Área em seca moderada."), []);
  assert.deepEqual(bloq("Área em seca extrema."), ["seca"]);
  assert.deepEqual(bloq("Granizo durante a coleta."), ["granizo"]);
  assert.deepEqual(bloq("Sem aviso meteorológico no dia."), ["sem aviso"], "havia o aviso de baixa umidade");
  // série incompleta: "sem chuva" não tem suporte
  const p2 = JSON.parse(JSON.stringify(p));
  p2.chuva.h72.completa = false;
  assert.deepEqual(bloq("Não choveu nas 72 h anteriores.", p2), ["sem chuva"]);
  // fonte indisponível: a afirmação perde o suporte
  const p3 = JSON.parse(JSON.stringify(p));
  p3.seca = { estado: "indisponivel", motivo: "rede", fontes: [] };
  assert.deepEqual(bloq("Área em seca moderada.", p3), ["seca"]);
});

test("validação: termos de solo e de método não viram afirmação meteorológica", () => {
  // sem consulta nenhuma: só afirmações meteorológicas podem bloquear
  const afirmacoes = (t) => G.validarTexto(t, {}).map((x) => x.afirmacao);
  assert.deepEqual(afirmacoes("Amostra seca ao ar e peneirada. Cor seca medida à sombra."), []);
  assert.deepEqual(afirmacoes("Ponto S1 junto à cerca; ponto S2 no baixio; s3 na meia-encosta."), []);
  assert.deepEqual(afirmacoes("Variação temporal da cor não avaliada; série temporal de NDVI à parte."), []);
  assert.deepEqual(afirmacoes("Terra seca na superfície, úmida a 20 cm."), []);
  // as afirmações meteorológicas continuam conferidas
  assert.deepEqual(afirmacoes("Região em seca; classe S2 no Monitor."), ["seca", "seca"]);
  assert.deepEqual(afirmacoes("Houve um temporal na véspera."), ["temporal"]);
  assert.deepEqual(afirmacoes("Período de seca prolongado."), ["seca"]);
  assert.deepEqual(afirmacoes("Estiagem na região."), ["seca"]);
});

/* =============================== 4. revisões e 7. emissão =============================== */
test("aceite 5: coleta offline, consulta posterior e reabertura do laudo emitido", async () => {
  const c = G.coleta(COLETA);
  const original = JSON.stringify(c);
  // coleta offline: só o registro da coleta, sem revisões
  let hist = G.historico(c);
  assert.equal(hist.revisoes.length, 0);
  assert.deepEqual(G.podeEmitir(hist, "").ok, true, "sem consulta, o laudo pedológico segue");
  // consulta posterior (com internet): revisão 1 em rascunho
  const p1 = await produtosDaVisita();
  hist = G.registrarConsulta(hist, p1, "2026-12-12T20:00:00Z");
  assert.equal(hist.revisoes.length, 1);
  assert.equal(G.podeEmitir(hist, "").ok, false, "rascunho precisa da aprovação do engenheiro");
  // a tela só oferece "Aprovar e gerar o laudo" quando nada mais impede a emissão
  assert.equal(G.podeEmitir(hist, "").falta_aprovar, true);
  assert.equal(G.podeEmitir(hist, "Tornado no talhão.").falta_aprovar, false);
  hist = G.aprovar(hist, 1, "2026-12-12T20:05:00Z");
  const em = G.podeEmitir(hist, "");
  assert.ok(em.ok === true && em.falta_aprovar === false);
  const emitido = { revisao: em.revisao.numero, resumo: em.revisao.resumo };
  // nova consulta com evidência diferente cria a revisão 2; a 1 continua igual
  const p2 = JSON.parse(JSON.stringify(p1));
  p2.seca.classe = "S2";
  hist = G.registrarConsulta(hist, p2, "2026-12-13T09:00:00Z");
  assert.equal(hist.revisoes.length, 2);
  assert.equal(hist.revisoes[1].aprovada_em, null);
  // consulta repetida com a mesma evidência não cria revisão
  hist = G.registrarConsulta(hist, p2, "2026-12-13T09:10:00Z");
  assert.equal(hist.revisoes.length, 2);
  // reabertura: mesma revisão, cena, valores e fontes do documento emitido
  const salvo = JSON.parse(JSON.stringify(hist));  // como sai do armazenamento local
  const r = G.revisaoEmitida(salvo, emitido);
  assert.equal(r.numero, 1);
  assert.equal(r.resumo, emitido.resumo);
  assert.equal(r.produtos.satelite.cena.chave, p1.satelite.cena.chave);
  assert.equal(r.produtos.seca.classe, "S1");
  assert.deepEqual(r.produtos.chuva.fontes, p1.chuva.fontes);
  assert.equal(JSON.stringify(salvo.coleta), original, "a coleta original continua recuperável");
  // adulteração da revisão emitida é detectada pelo resumo
  salvo.revisoes[0].produtos.seca.classe = "S3";
  assert.throws(() => G.revisaoEmitida(salvo, emitido), /resumo/);
});

test("revisão aprovada é imutável e a emissão bloqueia afirmações sem suporte", async () => {
  const c = G.coleta(COLETA);
  let hist = G.registrarConsulta(G.historico(c), await produtosDaVisita(), "2026-12-12T20:00:00Z");
  hist = G.aprovar(hist, 1, "2026-12-12T20:05:00Z");
  assert.ok(Object.isFrozen(hist.revisoes[0].produtos));
  const e = G.podeEmitir(hist, "Tornado no talhão.");
  assert.equal(e.ok, false);
  assert.ok(e.motivos.some((m) => /tornado/.test(m)));
  // a auditoria com bloqueio também impede a emissão
  const p = JSON.parse(JSON.stringify(await produtosDaVisita()));
  p.satelite.cena.fim = "2026-12-11T17:09:52.5Z";
  let h2 = G.registrarConsulta(G.historico(c), p, "2026-12-12T20:00:00Z");
  assert.equal(G.podeEmitir(h2, "").falta_aprovar, false, "com bloqueio na auditoria, aprovar não resolve");
  h2 = G.aprovar(h2, 1, "2026-12-12T20:01:00Z");
  assert.equal(G.podeEmitir(h2, "").ok, false);
});

test("fonte indisponível não impede a emissão: o laudo segue com a limitação explícita", async () => {
  const c = G.coleta(COLETA);
  const { buscar } = buscador({ "https://apiprevmet3.inmet.gov.br/avisos/rss": new Error("rede") });
  const p = await G.consultar(c, opcoes({ buscar, modo: "coleta" }));  // sem token: chuva também indisponível
  assert.equal(p.avisos.estado, "indisponivel");
  assert.equal(p.chuva.estado, "indisponivel");
  let hist = G.aprovar(G.registrarConsulta(G.historico(c), p, "2026-12-12T20:00:00Z"), 1, "2026-12-12T20:01:00Z");
  const e = G.podeEmitir(hist, "Solo seco na superfície.");
  assert.equal(e.ok, true);
  const lim = G.limitacoes(p);
  assert.ok(lim.some((l) => /chuva/i.test(l) && /token/.test(l)));
  assert.ok(lim.some((l) => /avisos/i.test(l) && /indisponível/.test(l)));
});

test("consultar em 'Agora' traz previsão do município; 'Na coleta' nunca usa previsão", async () => {
  const prev = { "2304103": { "12/12/2026": { manha: { resumo: "Muitas nuvens", temp_max: 39, temp_min: 23 } } } };
  const { buscar, pedidas } = buscador({ "https://apiprevmet3.inmet.gov.br/previsao/2304103": JSON.stringify(prev) });
  const ag = await G.consultar(G.coleta(COLETA), opcoes({ buscar, modo: "agora" }));
  assert.equal(ag.previsao.estado, "ok");
  assert.equal(ag.previsao.consultada_em, HOJE);
  assert.match(ag.previsao.observacao, /não informa a hora de emissão/);
  const n0 = pedidas.filter((u) => u.includes("/previsao/")).length;
  const nc = await G.consultar(G.coleta(COLETA), opcoes({ buscar, modo: "coleta" }));
  assert.equal(nc.previsao, undefined);
  assert.equal(pedidas.filter((u) => u.includes("/previsao/")).length, n0);
});

/* =============================== laudo: seção "Condições meteorológicas na coleta" =============================== */
const { iniciar, imagemFicha } = require("./_iniciar");
const JPEG_REAL = "data:image/jpeg;base64," + Buffer.from(bin("foto_sem_exif.jpg")).toString("base64");
const decodificarReal = () => Promise.resolve({ largura: 2192, altura: 2320, recortar: () => JPEG_REAL });

function contextoLaudo(meteo) {
  const { D, motor, pesquisa: P } = iniciar();
  const im = imagemFicha(D, "2.5YR 3/6", 120, 90, 3);
  const op = { larg: im.larg, alt: im.alt, canais: 4, lat: PONTO.lat, lon: PONTO.lon, umidade: "umido", textura: "argilosa", simulacoes: 50 };
  const res = motor.analisarPixels(im.rgb, op);
  return { res, amostra: "CRA-01", data: HOJE, sha256: "ab12cd34".repeat(8), app: D.autor, prnt: 80, observacao: "Nuvens frias a oeste no horário da coleta.",
    sensibilidade: P.sensibilidade(im.rgb, op, res.classes[0].codigo), meteo };
}
/* Textos do PDF por página (WinAnsi), na ordem em que foram escritos. */
function textosPDF(bytes) {
  const s = new TextDecoder("windows-1252").decode(bytes), out = [];
  s.replace(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g, (_, c) => {
    out.push((c.match(/\((?:[^()\\]|\\.)*\) Tj/g) || []).map((t) => t.slice(1, -4).replace(/\\([()\\])/g, "$1")));
    return "";
  });
  return out;
}
async function meteoAprovada(op) {
  const leit = serie("2026-12-08T00:00:00Z", 96, (i) => (i === 80 ? 1.2 : 0));
  const { buscar } = buscador({ [URL_CHUVA("TKN")]: JSON.stringify(leit) });
  const c = G.coleta(Object.assign({}, COLETA, { origem_hora: "exif" }));
  const p = await G.consultar(c, opcoes(Object.assign({ buscar, modo: "coleta", token_inmet: "TKN", decodificar: decodificarReal }, op || {})));
  const h = G.aprovar(G.registrarConsulta(G.historico(c), p, HOJE), 1, "2026-12-12T20:05:00Z");
  return { coleta: h.coleta, revisao: G.revisao(h, 1) };
}

test("laudo: seção meteorológica rastreável ao lugar, ao período e à fonte, com a revisão aprovada", async () => {
  const { relatorio: R } = iniciar();
  const meteo = await meteoAprovada();
  const t = textosPDF(R.laudoPDF(contextoLaudo(meteo)));
  const todos = [].concat(...t), junto = todos.join(""), semEspaco = junto.replace(/\s+/g, "");
  // as células quebram as linhas: as frases são comparadas sem os espaços
  const tem = (frase, msg) => assert.ok(semEspaco.includes(frase.replace(/\s+/g, "")), msg || frase);
  // dentro da caracterização do local, antes dos resultados
  const iLocal = todos.indexOf("CARACTERIZAÇÃO DO LOCAL"), iMeteo = todos.indexOf("Condições meteorológicas na coleta"), iRes = todos.indexOf("RESULTADOS");
  assert.ok(iLocal >= 0 && iMeteo > iLocal && iRes > iMeteo, `${iLocal} < ${iMeteo} < ${iRes}`);
  // instante e origem da hora da coleta, revisão e resumo
  assert.match(junto, /17:00 UTC/);
  assert.match(junto, /Data e hora da coleta/);
  tem("EXIF da fotografia");
  assert.match(junto, /revisão 1/);
  assert.ok(semEspaco.includes(meteo.revisao.resumo), "resumo SHA-256 da revisão no laudo");
  // satélite: figura com a cena, a URL do CPTEC e o perfil de georreferência
  assert.ok(todos.some((x) => /^Figura \d+ – .*GOES-19/.test(x)), "figura do GOES-19");
  assert.ok(semEspaco.includes(meteo.revisao.produtos.satelite.cena.chave), "chave da cena no S3");
  assert.ok(semEspaco.includes(meteo.revisao.produtos.satelite.imagem.url), "imagem do CPTEC");
  tem("0,1 min antes da coleta");
  // chuva com estação e janelas; avisos com identificador e URL; seca com edição
  assert.match(junto, /A342/);
  tem("1,2 mm");
  assert.ok(semEspaco.includes("urn:oid:2.49.0.0.76.0.2026.28864.3"));
  assert.ok(semEspaco.includes("https://apiprevmet3.inmet.gov.br/avisos/rss/56677"));
  tem("Baixa Umidade");
  tem("S1 – seca moderada");
  assert.match(junto, /regional/);
  // auditoria e interpretação
  assert.match(junto, /Auditoria/);
  tem("não sustenta, sozinha, afirmação de tempo severo");
  // o token do engenheiro nunca sai no laudo
  assert.ok(!junto.includes("TKN") && !junto.includes("{token}"), "sem token");
  // referências das fontes meteorológicas (NBR 6023)
  ["NOAA. ", "INPE. ", "INMET. ", "AGÊNCIA NACIONAL DE ÁGUAS E SANEAMENTO BÁSICO. "].forEach((r) => assert.ok(todos.some((x) => x.startsWith(r)), r));
  assert.ok(!/undefined|NaN|null|\?\?/.test(junto), "nada por preencher");
});

test("laudo: fonte indisponível sai como limitação explícita; sem consulta, o laudo diz que não houve", async () => {
  const { relatorio: R } = iniciar();
  const meteo = await meteoAprovada({ token_inmet: "" });
  const junto = [].concat(...textosPDF(R.laudoPDF(contextoLaudo(meteo)))).join("");
  assert.match(junto, /Limitações/);
  assert.ok(junto.replace(/\s+/g, "").includes("nenhumacumuladoéafirmado"));
  const sem = [].concat(...textosPDF(R.laudoPDF(contextoLaudo(null)))).join("");
  assert.match(sem, /Condições meteorológicas na coleta/);
  assert.ok(sem.replace(/\s+/g, "").includes("nãoforamconsultadas"));
  // texto para WhatsApp também leva a revisão e as fontes
  const tx = R.laudoTexto(contextoLaudo(meteo));
  assert.match(tx, /\*Condições meteorológicas na coleta\* \(revisão 1/);
  assert.match(tx, /S1 – seca moderada/);
  assert.ok(!tx.includes("TKN"));
});

test("laudo: chuva medida (arquivo histórico) e chuva estimada (NASA POWER) em linhas separadas, com as referências", async () => {
  const { relatorio: R } = iniciar();
  const { buscar } = buscadorSemToken();
  const c = G.coleta(Object.assign({}, COLETA_NOV, { origem_hora: "exif" }));
  const p = await G.consultar(c, opcoes({ buscar, modo: "coleta", decodificar: decodificarReal }));
  const h = G.aprovar(G.registrarConsulta(G.historico(c), p, HOJE), 1, "2026-12-12T20:05:00Z");
  const meteo = { coleta: h.coleta, revisao: G.revisao(h, 1) };
  const todos = [].concat(...textosPDF(R.laudoPDF(contextoLaudo(meteo)))), junto = todos.join(""), sem = junto.replace(/\s+/g, "");
  const tem = (f) => assert.ok(sem.includes(f.replace(/\s+/g, "")), f);
  tem("arquivo de dados históricos do INMET");
  tem(ESPC.entrada);
  tem("11,6 mm");
  tem("Chuva estimada");
  tem("não é medição");
  tem("2,7 mm");
  tem(ESPC.power3_url);
  assert.ok(todos.some((x) => x.startsWith("NASA. ")), "referência da NASA POWER");
  assert.ok(!/undefined|NaN|null|\?\?/.test(junto), "nada por preencher");
  const tx = R.laudoTexto(contextoLaudo(meteo));
  assert.match(tx, /Chuva estimada/);
  // revisão aprovada na 1.4.0 (sem a estimativa nem a série de água no solo): o laudo segue válido e a referência da NASA não entra
  const antiga = JSON.parse(JSON.stringify(await meteoAprovada({ token_inmet: "" })));   // a revisão aprovada é congelada: copia
  ["chuva_modelo", "agua_solo"].forEach((k) => { delete antiga.revisao.produtos[k]; });
  antiga.revisao.auditoria = antiga.revisao.auditoria.filter((a) => a.produto !== "chuva_modelo" && a.produto !== "agua_solo");
  const semModelo = [].concat(...textosPDF(R.laudoPDF(contextoLaudo(antiga)))), juntoAntiga = semModelo.join("");
  assert.ok(!semModelo.some((x) => x.startsWith("NASA. ")));
  assert.ok(!/Chuva estimada|undefined|NaN/.test(juntoAntiga));
});

test("banco: cada download fica registrado com URL (token mascarado), faixa, status, tamanho e SHA-256 do corpo", async () => {
  const crypto = require("crypto");
  const { buscar } = buscadorSemToken({ "https://apitempo.inmet.gov.br/token/estacao/2026-11-14/2026-11-17/A342/TKN": { status: 204, texto: "" } });
  const registro = [];
  const c = G.coleta(COLETA_NOV);
  const p = await G.consultar(c, opcoes({ buscar, modo: "coleta", token_inmet: "TKN", registro }));
  assert.equal(p.chuva.origem, "inmet_historico");
  assert.ok(registro.length >= 10, "um registro por download: " + registro.length);
  assert.ok(!JSON.stringify(registro).includes("TKN"), "token mascarado");
  assert.ok(registro.some((x) => x.url === "https://apitempo.inmet.gov.br/token/estacao/2026-11-14/2026-11-17/A342/{token}" && x.status === 204));
  // o corpo de cada resposta é identificado pelo SHA-256 (o mesmo do Node), com o tamanho e a faixa pedida
  const est = registro.find((x) => x.url === "https://apitempo.inmet.gov.br/estacoes/T");
  assert.equal(est.sha256, crypto.createHash("sha256").update(txt("inmet_estacoes.json")).digest("hex"));
  assert.equal(est.bytes, Buffer.byteLength(txt("inmet_estacoes.json")));
  const zip = registro.filter((x) => x.url === HIST(2026));
  assert.ok(zip.length >= 3 && zip.every((x) => x.faixa && /^bytes=\d*-\d*$/.test(x.faixa) && /^[0-9a-f]{64}$/.test(x.sha256)));
  assert.ok(registro.every((x) => /^\d{4}-\d{2}-\d{2}T/.test(x.em)));
  // o registro não entra no resumo das evidências (não muda a revisão)
  assert.equal(p.registro, undefined);
});

test("banco: variáveis da revisão para estatística; acumulado parcial fica vazio, nunca 0 nem limite inferior", async () => {
  const { buscar } = buscadorSemToken();
  const c = G.coleta(COLETA_NOV);
  const h = G.registrarConsulta(G.historico(c), await G.consultar(c, opcoes({ buscar, modo: "coleta" })), HOJE);
  const v = G.variaveis(h.coleta, G.revisao(h, 1));
  assert.equal(v.coleta_utc, ESPC.chuva_visita);
  assert.equal(v.latitude, -5.18);
  assert.equal(v.meteo_revisao, 1);
  assert.equal(v.meteo_aprovada, false);
  assert.match(v.meteo_resumo, /^[0-9a-f]{64}$/);
  assert.equal(v.chuva_origem, "inmet_historico");
  assert.equal(v.chuva_estacao, "A342");
  assert.equal(v.chuva_24h_mm, ESPC.chuva_h24.soma_mm);
  assert.equal(v.chuva_72h_mm, ESPC.chuva_h72.soma_mm);
  assert.equal(v.chuva_modelo_24h_mm, ESPC.power3_h24.soma_mm);
  assert.equal(v.chuva_modelo_72h_mm, ESPC.power3_h72.soma_mm);
  assert.equal(v.seca_classe, "S1", "edição de outubro, publicada em 16/11, vale para 17/11");
  assert.equal(typeof v.avisos_n === "number" || v.avisos_n === null, true);
  // série incompleta: sem valor (a estimativa de dezembro tem 7 de 24 h)
  const c2 = G.coleta(COLETA);
  const h2 = G.registrarConsulta(G.historico(c2), await G.consultar(c2, opcoes({ buscar, modo: "coleta" })), HOJE);
  const v2 = G.variaveis(h2.coleta, G.revisao(h2, 1));
  assert.equal(v2.chuva_modelo_24h_mm, null);
  assert.equal(v2.chuva_modelo_24h_horas, ESPC.power2_h24.recebidas);
  assert.equal(v2.chuva_24h_mm, null, "chuva medida indisponível");
  assert.equal(v2.seca_classe, "S1");
  assert.equal(v2.sat_delta_min, 0.1);
  // linha de CSV com as colunas fixas, vazio para ausente
  const linhas = G.variaveisCSV([v, v2]).trim().split("\n");
  assert.equal(linhas.length, 3);
  assert.deepEqual(linhas[0].split(","), G.CAMPOS_VARIAVEIS);
  assert.ok(!/undefined|null|NaN/.test(linhas.join("\n")));
});

/* =============================== água no solo (1.8.0, docs/AGUA_SOLO_ESPEC.md, parte B) =============================== */
const GA = require(path.join(RAIZ, "web", "agua.js"));
const FXA = path.join(RAIZ, "tests", "agua");
const T_AGUA = "2026-12-16T13:00:00Z", AGORA_AGUA = "2026-12-18T12:00:00Z";
const COLETA_AGUA = { lat: -5.178, lon: -40.678, precisao_m: 5, data_hora_utc: T_AGUA, fuso: "America/Fortaleza", deslocamento_min: -180 };
const TXT_DIARIO = fs.readFileSync(path.join(FXA, "power_diario_2026-08-18_12-15.json"), "utf8");
const TXT_MENSAL = fs.readFileSync(path.join(FXA, "power_mensal_2001_2025.json"), "utf8");
// endereços literais da seção 4 da especificação (P1)
const URL_DIARIO = "https://power.larc.nasa.gov/api/temporal/daily/point?parameters=PRECTOTCORR,T2M_MAX,T2M_MIN,T2MDEW,RH2M,WS2M," +
  "ALLSKY_SFC_SW_DWN,PS,GWETTOP,GWETROOT,GWETPROF,EVLAND&community=AG&longitude=-40.6780&latitude=-5.1780" +
  "&start=20260818&end=20261215&format=JSON&time-standard=LST";
const URL_MENSAL_DECOD = "https://power.larc.nasa.gov/api/temporal/monthly/point?parameters=T2M_MAX_AVG,T2M_MIN_AVG,T2MDEW,WS2M," +
  "ALLSKY_SFC_SW_DWN,PS,PRECTOTCORR&community=AG&longitude=-40.678000&latitude=-5.178000&start=2001&end=2025&format=JSON";
const URL_MENSAL = GA.urlNormais(COLETA_AGUA.lat, COLETA_AGUA.lon, T_AGUA);
function buscadorAgua(extra) {
  return buscador(Object.assign({ [URL_DIARIO]: TXT_DIARIO, [URL_MENSAL]: TXT_MENSAL }, extra || {}));
}
const copiaJ = (x) => JSON.parse(JSON.stringify(x));

test("água no solo (P1, P4, A10): 'Na coleta' pede à NASA POWER a série diária de 120 dias e as normais de 25 anos", async () => {
  const { buscar, pedidas } = buscadorAgua();
  const p = await G.consultar(G.coleta(COLETA_AGUA), opcoes({ buscar, modo: "coleta", agora: AGORA_AGUA }));
  assert.ok(pedidas.includes(URL_DIARIO), "série diária: " + pedidas.filter((u) => u.includes("/daily/")).join(" "));
  const mensal = pedidas.filter((u) => u.includes("/temporal/monthly/"));
  assert.deepEqual(mensal.map(decodeURIComponent), [URL_MENSAL_DECOD]);
  const a = p.agua_solo;
  assert.equal(a.estado, "ok");
  assert.equal(a.modo, "coleta");
  assert.equal(a.T, T_AGUA);
  assert.deepEqual(a.fontes, [URL_DIARIO, mensal[0]]);
  assert.equal(a.diario.url, URL_DIARIO);
  assert.equal(a.normais.url, mensal[0]);
  assert.equal(a.diario.datas.length, 120);
  assert.deepEqual([a.diario.inicio, a.diario.fim, a.diario.time_standard], ["2026-08-18", "2026-12-15", "LST"]);
  assert.deepEqual([a.normais.ano_inicio, a.normais.ano_fim, a.normais.meses.length], [2001, 2025, 12]);
  assert.equal(Object.keys(a.normais.chuva_anos).length, 25);
  // a mesma leitura do módulo da água (P4): a consulta não recalcula nem preenche nada
  assert.deepEqual(a.diario.valores, GA.lerPowerDiario(TXT_DIARIO).valores);
  assert.equal(a.diario.valores.ALLSKY_SFC_SW_DWN.filter((v) => v === null).length, 3);
  assert.equal(G.textoAguaSolo(a), "Série diária da NASA POWER de 18/08/2026 a 15/12/2026 (120 dias) e normais mensais de 2001 a 2025, na célula que contém o ponto.");
  assert.equal(G.textoAguaSolo({ estado: "indisponivel", motivo: "sem internet" }), "Série diária da NASA POWER: consulta indisponível (sem internet).");
  // o produto entra no resumo SHA-256 da revisão: mudar um valor muda o resumo
  const outro = copiaJ(p);
  outro.agua_solo.diario.valores.PRECTOTCORR[0] += 0.01;
  assert.notEqual(G.resumo(outro), G.resumo(p));
});

test("água no solo (P1, P2, P4): 'Agora' usa o instante da consulta; falha da POWER dá produto indisponível com o motivo", async () => {
  const { buscar, pedidas } = buscadorAgua();
  const ag = await G.consultar(G.coleta(COLETA_AGUA), opcoes({ buscar, modo: "agora", agora: AGORA_AGUA }));
  assert.equal(ag.agua_solo.modo, "agora");
  assert.equal(ag.agua_solo.T, AGORA_AGUA);
  // 18/12 às 9h17 no dia solar local: a série termina em 17/12 e começa 119 dias antes
  assert.ok(pedidas.some((u) => u.includes("/temporal/daily/") && u.includes("&start=20260820&end=20261217&")), pedidas.join(" "));
  assert.equal(ag.agua_solo.estado, "indisponivel");   // a fixture não cobre essa janela: o servidor falso responde 404
  assert.match(ag.agua_solo.motivo, /NASA POWER/);
  assert.match(ag.agua_solo.motivo, /404/);
  // resposta que não é a da POWER: a leitura recusa e a consulta registra o motivo e os endereços pedidos
  const mal = buscadorAgua({ [URL_DIARIO]: JSON.stringify({ properties: { parameter: { PRECTOTCORR: {} } } }) });
  const p = await G.consultar(G.coleta(COLETA_AGUA), opcoes({ buscar: mal.buscar, modo: "coleta", agora: AGORA_AGUA }));
  assert.equal(p.agua_solo.estado, "indisponivel");
  assert.match(p.agua_solo.motivo, /parâmetro ausente na resposta da POWER: T2M_MAX/);
  assert.deepEqual(p.agua_solo.fontes, [URL_DIARIO, URL_MENSAL]);
  assert.equal(p.agua_solo.diario, undefined);
});

test("água no solo (P5, P7, A14): a auditoria confere o produto nas cinco verificações; as limitações dizem a célula e a baixa latência", async () => {
  const { buscar } = buscadorAgua();
  const c = G.coleta(COLETA_AGUA);
  const p = await G.consultar(c, opcoes({ buscar, modo: "coleta", agora: AGORA_AGUA }));
  const de = G.auditar(c, p).filter((a) => a.produto === "agua_solo");
  assert.deepEqual(de, GA.conferirProduto(p.agua_solo, c));   // a regra é a do módulo da água, sem cópia
  ["localizacao", "cronologia", "unidade", "cobertura", "procedencia"].forEach((v) => assert.ok(de.some((a) => a.verificacao === v), v));
  assert.deepEqual(de.filter((a) => a.resultado === "bloqueio"), []);
  assert.ok(de.some((a) => a.verificacao === "cobertura" && a.resultado === "alerta" && /^Radiação solar \(ALLSKY_SFC_SW_DWN\) sem valor em 3 dias/.test(a.mensagem)));
  assert.deepEqual(GA.PARAMETROS.filter((k) => !GA.NOMES_PARAMETROS[k]), []);
  assert.ok(de.some((a) => a.resultado === "alerta" && a.mensagem === GA.AVISO_GEOSIT));
  // uma alteração no produto vira bloqueio, e a revisão não pode ser emitida
  const longe = copiaJ(p);
  longe.agua_solo.diario.ponto_fonte = { lat: -3.7, lon: -38.5, alt: 20 };
  assert.ok(G.auditar(c, longe).some((a) => a.produto === "agua_solo" && a.verificacao === "localizacao" && a.resultado === "bloqueio"));
  const utc = copiaJ(p);
  utc.agua_solo.diario.time_standard = "UTC";
  assert.ok(G.auditar(c, utc).some((a) => a.produto === "agua_solo" && a.verificacao === "unidade" && a.resultado === "bloqueio"));
  const h = G.aprovar(G.registrarConsulta(G.historico(c), utc, AGORA_AGUA), 1, AGORA_AGUA);
  assert.equal(G.podeEmitir(h, "").ok, false);
  // P7: nome do produto e limitações
  assert.equal(G.NOMES.agua_solo, "Água no solo (NASA POWER)");
  assert.equal(G.NOMES.agua_solo, GA.NOME);
  const lim = G.limitacoes(p);
  assert.ok(lim.some((l) => /^Água no solo \(NASA POWER\)/.test(l) && l.includes("0,5° × 0,625°") && /talhão/.test(l)), lim.join(" | "));
  const geosit = GA.AVISO_GEOSIT.charAt(0).toLowerCase() + GA.AVISO_GEOSIT.slice(1);   // depois dos dois-pontos, minúscula
  assert.ok(lim.some((l) => /^Água no solo \(NASA POWER\)/.test(l) && l.includes(": " + geosit)), lim.join(" | "));
});

test("água no solo (P6, A15): produto indisponível ou revisão antiga sem ele não bloqueiam a emissão; o cálculo diz o que fazer", async () => {
  const { buscar } = buscador();   // sem as respostas da POWER
  const c = G.coleta(COLETA_AGUA);
  const p = await G.consultar(c, opcoes({ buscar, modo: "coleta", agora: AGORA_AGUA }));
  assert.equal(p.agua_solo.estado, "indisponivel");
  const aud = G.auditar(c, p).filter((a) => a.produto === "agua_solo");
  assert.deepEqual(aud.map((a) => [a.verificacao, a.resultado]), [["procedencia", "alerta"]]);
  assert.match(aud[0].mensagem, /^Água no solo \(NASA POWER\): fonte indisponível \(consulta à NASA POWER falhou/);
  assert.ok(G.limitacoes(p).some((l) => /^Água no solo \(NASA POWER\): consulta indisponível/.test(l) && /balanço/.test(l)));
  assert.equal(G.podeEmitir(G.aprovar(G.registrarConsulta(G.historico(c), p, AGORA_AGUA), 1, AGORA_AGUA), "").ok, true);
  // revisão aprovada antes da 1.8.0, sem o produto
  const antiga = copiaJ(p);
  delete antiga.agua_solo;
  assert.deepEqual(G.auditar(c, antiga).filter((a) => a.produto === "agua_solo"), []);
  assert.deepEqual(G.limitacoes(antiga).filter((l) => /Água no solo/.test(l)), []);
  assert.equal(G.podeEmitir(G.aprovar(G.registrarConsulta(G.historico(c), antiga, AGORA_AGUA), 1, AGORA_AGUA), "").ok, true);
  // o cálculo da água mostra a mensagem de P6
  const { D } = iniciar();
  const r = GA.avaliar({ produto: null, revisao_aprovada: true, coleta: c, cultura: "Milho", granulometria: { areia: 400, silte: 400, argila: 200 } },
    { agua: D.agua, solos: D.classes, culturas: D.culturas, bases: D.bases_agro, ajuste: D.ajuste_et0 });
  assert.equal(r.situacao, "sem_produto");
  assert.equal(r.motivo, "A revisão aprovada não traz a série de água no solo; faça nova consulta \"Na coleta\" e aprove-a.");
});
