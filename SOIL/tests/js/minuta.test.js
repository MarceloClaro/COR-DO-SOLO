/* Minuta em PDF do dossiê de triagem para crédito rural (web/minuta.js).
 * Especificação: docs/AGROTERRITORIAL_ESPEC.md, seção 11.5. Usa o território real de Crateús (tests/territorio) e as respostas
 * online gravadas em 18/12/2026 (tests/agro/online). */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, WEB, RAIZ } = require("./_iniciar");

const { territorio: T, D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const G = require(path.join(WEB, "dossie.js"));
const Mi = require(path.join(WEB, "minuta.js"));
const REG = D.agro, BASES = D.bases_agro;
const ONLINE = path.join(RAIZ, "tests", "agro", "online");
const CAP = JSON.parse(fs.readFileSync(path.join(ONLINE, "capturas.json"), "utf8"));
const ZARC = JSON.parse(fs.readFileSync(path.join(WEB, "zarc_ce.json"), "utf8"));
const RESP = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
const APROVADO = /aprovad[oa]/i;
const AGORA = "2026-12-13T10:00:00Z", HOJE = "2026-12-18", DATA = "2026-12-18T15:00:00Z";
const CAR_CRATEUS = "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2";
const SHA1 = "0123456789abcdef".repeat(4), SHA2 = "fedcba9876543210".repeat(4), SHA3 = "5a".repeat(32);
const CM = 72 / 2.54;
const PRIMARIAS = ["IDENTIFICAÇÃO DO DOSSIÊ", "SITUAÇÃO DA TRIAGEM", "CAR DO PONTO E VERIFICAÇÃO DE SUPRESSÃO", "MATRIZ DE REQUISITOS",
  "SOLO E ZARC", "DEMANDA DE IRRIGAÇÃO", "VIABILIDADE E CENÁRIOS", "FONTES CONSULTADAS", "PARECER TÉCNICO", "SEÇÕES NÃO ELABORADAS"];
const SINAIS = "sinais convencionais utilizados: ... dado numérico não disponível; .. não se aplica dado numérico.";

/* ------------------------------------------------------------------ leitura do PDF -- */
function paginas(bytes) {
  const s = new TextDecoder("windows-1252").decode(bytes), out = [];
  s.replace(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g, (_, c) => { out.push(c); return ""; });
  return out;
}
const textos = (pagina) => (pagina.match(/\((?:[^()\\]|\\.)*\) Tj/g) || []).map((t) => t.slice(1, -4).replace(/\\([()\\])/g, "$1"));
const numeroDaPagina = (pagina) => { const m = /1 0 0 1 [\d.]+ 777\.\d+ Tm \/F1 10 Tf \((\d+)\) Tj/.exec(pagina); return m ? Number(m[1]) : null; };
function ler(ctx) {
  const bytes = Mi.minutaPDF(ctx), ps = paginas(bytes), t = ps.map(textos), todos = [].concat(...t);
  return { bytes, ps, t, todos, corpo: todos.join(" ") };
}

/* --------------------------------------------------------------------- o dossiê -- */
function levantar(respostas, quando) {
  return T.montar(-5.26, -40.78, Object.keys(respostas).map((id) => T.interpretar(id, respostas[id])), quando || "2026-12-11T12:00:00Z");
}
const arcgis = (atributos) => ({ features: atributos.map((a) => ({ attributes: a })) });
const LEV = levantar({ car: RESP.car, ucs: arcgis([]), ti_funai: RESP.ti_funai, quilombolas: arcgis([]), embargos: RESP.embargos,
  florestas_publicas: RESP.florestas_publicas, municipio: RESP.municipio });
const bruto = (nome) => fs.readFileSync(path.join(ONLINE, nome), "utf8");
const json = (nome) => JSON.parse(bruto(nome));
function consulta(d, id, arquivo, resultado) { return G.fonte(d, id, CAP[arquivo].url, CAP[arquivo].gravado_em, resultado, AGORA); }
function fonteZarc(id) {
  const f = ZARC.fontes[id];
  return { titulo: f.titulo, orgao: f.orgao, url: f.url, conferido_em: f.baixado_em };
}

/* Dossiê completo do Pronaf no ponto de Crateús: tudo registrado e conferido, calculadoras e consultas online. */
function completo(opcoes) {
  opcoes = opcoes || {};
  let d = G.novo(opcoes.perfil || "pronaf_2026_2027", AGORA, "1a2b3c", REG);
  d = G.operacao(d, { data: "2027-02-10", recursos: "controlados", finalidade: "custeio" }, AGORA, REG);
  d = G.ponto(d, "a1b2c3d4e5f6a1b2c3d4e5f6", LEV, AGORA);
  const car = A.evidencia("car_demonstrativo", SHA1, 182044, AGORA, REG), caf = A.evidencia("caf", SHA2, 90211, AGORA, REG);
  d = G.anexar(d, car, AGORA).dossie;
  d = G.anexar(d, caf, AGORA).dossie;
  A.avaliarDossie(d, REG, HOJE).linhas.forEach((l) => {
    d = G.registrar(d, l.id, { estado: "ATENDIDO_DOCUMENTADO", evidencias: [l.id === "pronaf_caf" ? caf.id : car.id], conferido: true }, AGORA);
  });
  if (opcoes.revisado !== false) d = G.revisarPerfil(d, true, AGORA);
  if (opcoes.parecer) d = G.anexar(d, A.evidencia("parecer_assinado", SHA3, 50311, AGORA, REG), AGORA).dossie;
  const solo = { areia: 50, silte: 30, argila: 20, metodo: "pipeta", tolerancia: 1, profundidade_cm: [0, 20] };
  const janela = A.zarcJanela(ZARC, { geocodigo: "2304103", cultura: "12013560093041", solo: 2 });
  d = G.calculo(d, "solo", { entrada: solo, resultado: A.zarcSolo(50, 30, 20, solo),
    janela: { cultura: "12013560093041", solo: 2, resultado: janela, fonte: fonteZarc(janela.fonte) } }, AGORA);
  const clima = A.climaPower(json("power_mensal_2001_2025.json")), et0 = A.et0Mensal(clima, A.ajusteInmet(clima.lat, clima.lon, D.ajuste_et0));
  const meses = et0.meses.filter((m) => m.mes !== 7).map((m) => ({ mes: m.mes, et0_mm: Math.round(m.et0_mm * 10) / 10, kc: 1,
    chuva_efetiva_mm: 0, contribuicao_solo_mm: 0 }));
  const irr = { area_ha: 2, eficiencia: 0.85, meses: meses, excluidos: [7] };
  d = G.calculo(d, "irrigacao", { entrada: irr, resultado: A.irrigacaoMensal(2, 0.85, meses) }, AGORA);
  const projeto = { taxa: 0.1, periodos: [
    { receita: 0, custo: 0, investimento: 1000, liberacao: 1000, servico_divida: 0 },
    { receita: 1000, custo: 400, investimento: 0, liberacao: 0, servico_divida: 300 },
    { receita: 1000, custo: 400, investimento: 0, liberacao: 0, servico_divida: 300 }] };
  const cen = [{ id: "preco", nome: "Preço 20% menor", preco: -0.2, producao: 0, custo: 0, atraso: 0 },
    { id: "producao", nome: "Produção 30% menor", preco: 0, producao: -0.3, custo: 0, atraso: 0 },
    { id: "custo", nome: "Custo 15% maior", preco: 0, producao: 0, custo: 0.15, atraso: 0 },
    { id: "atraso", nome: "Receita com um período de atraso", preco: 0, producao: 0, custo: 0, atraso: 1 }];
  d = G.calculo(d, "viabilidade", { entrada: Object.assign({ cenarios: cen }, projeto),
    resultado: { viabilidade: A.viabilidade(projeto), cenarios: A.cenarios(projeto, cen) } }, AGORA);
  d = consulta(d, "lista_mma", "lista_mma_crateus.txt", A.lerListaMma(bruto("lista_mma_crateus.txt"), CAR_CRATEUS));
  d = consulta(d, "power", "power_mensal_2001_2025.json", clima);
  d = consulta(d, "soilgrids", "soilgrids_agua.json", A.aguaSoilgrids(json("soilgrids_agua.json"), 20));
  d = consulta(d, "pam", "pam_crateus.json", A.lerPam(json("pam_crateus.json")));
  d = consulta(d, "sgs_432", "sgs_432.json", A.lerSgs(json("sgs_432.json"), HOJE));
  d = consulta(d, "sgs_433", "sgs_433.json", { situacao: "falha", motivo: "HTTP 503" });
  d = consulta(d, "sgs_13522", "sgs_13522.json", A.lerSgs(json("sgs_13522.json"), HOJE));
  d = consulta(d, "sgs_20770", "sgs_20770.json", A.lerSgs(json("sgs_20770.json"), HOJE));
  return d;
}
function contexto(d) {
  return { dossie: d, avaliacao: A.avaliarDossie(d, REG, HOJE), registro: REG, bases: BASES, ajuste: D.ajuste_et0, app: D.autor, data: DATA };
}
const vazio = () => G.novo("mcr_2_9", AGORA, "00ff00", REG);

/* ------------------------------------------------------------------------- testes -- */
test("11.5 MINUTA em negrito no alto e ao centro de todas as páginas, e no quadro da folha de rosto", () => {
  [completo(), vazio()].forEach((d) => {
    const r = ler(contexto(d));
    assert.ok(r.ps.length >= (d.calculos.solo ? 10 : 6), "páginas: " + r.ps.length);
    r.ps.forEach((p, i) => {
      const m = /1 0 0 1 ([\d.]+) (777\.\d+) Tm \/F2 10 Tf \(MINUTA\) Tj/.exec(p);
      assert.ok(m, "MINUTA no alto da página " + (i + 1));
      const meio = Number(m[1]) + 38.88 / 2;   // "MINUTA" em Helvetica-Bold 10 tem 38,88 pt
      assert.ok(Math.abs(meio - (3 * CM + (595.28 - 5 * CM) / 2)) < 0.6, "ao centro da mancha: " + meio);
    });
    assert.ok(r.t[0].filter((x) => x === "MINUTA").length >= 2, "o quadro da folha de rosto e o alto da página");
  });
});

test("11.5 folha de rosto: título, perfil, código, responsável técnico em branco, aplicativo, município e ano", () => {
  const d = completo(), r = ler(contexto(d)), rosto = r.t[0].join("\n");
  const perfil = REG.perfis.find((p) => p.id === "pronaf_2026_2027").nome;
  assert.match(rosto, /^GEOMAKER\n/);
  assert.ok(rosto.includes("DOSSIÊ DE TRIAGEM PARA CRÉDITO RURAL:\n" + perfil), "título e perfil");
  assert.ok(rosto.includes("Código do dossiê: " + G.codigo(d)));
  assert.match(rosto, /Responsável técnico:/);
  assert.match(rosto, /Prof\. Marcelo Claro/);
  assert.match(rosto, /ORCID: https:\/\/orcid\.org\/0000-0001-8996-2887/);
  assert.match(rosto, /GeoMaker Solo/);
  assert.match(rosto, /Crateús – CE\n2026\n/);
  // o vazio não tem ponto: sem município, só o ano
  assert.match(ler(contexto(vazio())).t[0].join("\n"), /\n2026\nMINUTA$/);
});

test("11.5 fontes consultadas: o pixel sem valor conta como resposta, e só a falha sai como sem resposta", () => {
  const lev = T.montar(-5.26, -40.78, [T.interpretar("municipio", RESP.municipio), T.falha("ndvi", "HTTP 502"),
    T.interpretar("npp", { subset: [{ calendar_date: "2025-01-01", data: [32762] }] })], "2026-12-11T12:00:00Z");
  const corpo = ler(contexto(G.ponto(vazio(), "a1b2c3d4e5f6a1b2c3d4e5f6", lev, AGORA))).corpo;
  assert.match(corpo, /\(NDVI, MODIS 250 m\) \(sem resposta\)/);
  assert.match(corpo, /líquida \(MODIS 500 m\) \(sem valor no ponto\)/);
  assert.match(corpo, /2 de 3 camadas com resposta/);
});

test("11.5 a camada que ficou da consulta anterior sai com a data dela (A66)", () => {
  const nova = T.montar(-5.26, -40.78, [T.interpretar("municipio", RESP.municipio), T.falha("car", "HTTP 502"), T.falha("ucs", "HTTP 502")], "2026-12-17T10:00:00Z");
  const { corpo } = ler(contexto(G.ponto(vazio(), "a1b2c3d4e5f6a1b2c3d4e5f6", T.completarCamadas(nova, LEV), AGORA)));
  assert.match(corpo, /O levantamento do território de 11\/12\/2026 12:00 UTC encontrou um cadastro do CAR no ponto/);
  assert.match(corpo, /levantamento do território de 11\/12\/2026 12:00 UTC \(SICAR\)/);
  assert.equal((corpo.match(/\(consulta de 11\/12\/2026 12:00 UTC\)/g) || []).length, 2, "o CAR e as unidades de conservação");
  assert.match(corpo, /17\/12\/2026 10:00 UTC; 3 de 3 camadas com resposta/);
});

test("11.5 resumo, sumário com as páginas certas, seções na ordem e numeração só nas páginas textuais", () => {
  const r = ler(contexto(completo())), t = r.t;
  assert.equal(t[1][0], "RESUMO");
  assert.match(t[1].join(" "), /apto para encaminhamento à revisão/);
  assert.match(t[1].join(" "), /Palavras-chave: [^.]*crédito rural[^.]*\./);
  assert.equal(t[2][0], "SUMÁRIO");
  assert.deepEqual(r.ps.slice(0, 3).map(numeroDaPagina), [null, null, null]);
  r.ps.slice(3).forEach((p, i) => assert.equal(numeroDaPagina(p), i + 4));
  assert.deepEqual(t[3].slice(0, 2), ["1", "IDENTIFICAÇÃO DO DOSSIÊ"]);
  const textuais = [].concat(...t.slice(3));
  let pos = -1;
  PRIMARIAS.concat(["REFERÊNCIAS"]).forEach((s, k) => {
    const i = textuais.indexOf(s, pos + 1);
    assert.ok(i > pos, "na ordem: " + s);
    if (k < PRIMARIAS.length) assert.equal(textuais[i - 1], String(k + 1), "numerada: " + s);
    pos = i;
    const j = t[2].indexOf(s), pagina = Number(t[2][j + 1]);
    assert.ok(j > 0 && pagina >= 4, "no sumário: " + s);
    assert.ok(t[pagina - 1].includes(s), s + " na página " + pagina);
  });
  // cabeçalho com o código e autoria no pé, depois da folha de rosto
  const codigo = G.codigo(completo());
  t.slice(1).forEach((x, i) => {
    assert.ok(x.includes("Dossiê " + codigo), "cabeçalho na página " + (i + 2));
    assert.ok(x.some((l) => /^Prof\. Marcelo Claro · ORCID 0000-0001-8996-2887 · GeoMaker Solo/.test(l)), "pé na página " + (i + 2));
  });
});

test("11.5 margens de 3 e 2 cm, fonte 12 e tamanho menor uniforme (NBR 10719)", () => {
  const s = Buffer.from(Mi.minutaPDF(contexto(completo()))).toString("latin1");
  const xs = [], ys = [];
  s.replace(/1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm/g, (_, x, y) => { xs.push(Number(x)); ys.push(Number(y)); return ""; });
  assert.ok(xs.length > 300);
  assert.ok(Math.min(...xs) >= 3 * CM - 0.01, "margem esquerda de 3 cm: " + Math.min(...xs));
  assert.ok(Math.max(...xs) <= 595.28 - 2 * CM + 0.01, "nada começa além da margem direita");
  assert.ok(Math.max(...ys) <= 841.89 - 2 * CM + 0.01, "nada acima de 2 cm da borda superior");
  const tamanhos = {};
  s.replace(/\/F[1245] ([\d.]+) Tf/g, (_, t) => { tamanhos[t] = (tamanhos[t] || 0) + 1; return ""; });
  assert.ok(tamanhos["12"] > 50 && tamanhos["10"] > 50, JSON.stringify(tamanhos));
  assert.deepEqual(Object.keys(tamanhos).sort(), ["10", "12"], "só 12 e 10: " + JSON.stringify(tamanhos));
  assert.match(s, /\/Title <FEFF/);
  assert.match(s, /\/Author <FEFF0050/, "autor nos metadados");
});

test("11.5 dossiê vazio: sinais do IBGE, calculadoras não elaboradas, parecer em branco e nada por preencher", () => {
  const r = ler(contexto(vazio())), corpo = r.corpo;
  assert.ok(!/undefined|NaN|null|\[object|Infinity/.test(corpo), "nada por preencher");
  assert.ok(corpo.includes(SINAIS), "nota dos sinais convencionais");
  assert.ok(r.todos.includes("..."), "dado não disponível");
  assert.match(corpo, /dossiê em preparação/);
  assert.match(corpo, /Nenhum levantamento do território/);
  const i10 = r.todos.lastIndexOf("SEÇÕES NÃO ELABORADAS"), iRef = r.todos.indexOf("REFERÊNCIAS", i10);
  const s10 = r.todos.slice(i10, iRef).join(" ");
  ["perímetro, área e sobreposições do imóvel", "CAR × SIGEF", "aptidão agrícola", "MCR 2-9-11 a 13", "renda e capacidade de pagamento",
    "garantias", "matrícula", "outorga de água", "instituição financeira", "calculadora de solo e ZARC", "calculadora de demanda de irrigação",
    "calculadora de viabilidade e cenários"].forEach((s) => assert.ok(s10.includes(s), "não elaborada: " + s));
  const i9 = r.todos.lastIndexOf("PARECER TÉCNICO"), s9 = r.todos.slice(i9, i10).join(" ");
  ["Profissional habilitado", "Registro no conselho", "Assinatura", "Local e data"].forEach((s) => assert.ok(s9.includes(s), "parecer: " + s));
  assert.match(s9, /O aplicativo não preenche esta seção/);
  // as três calculadoras aparecem como não preenchidas nas seções 5 a 7
  const nao = r.todos.filter((x) => /^Calculadora não preenchida no dossiê/.test(x));
  assert.equal(nao.length, 3);
});

test("11.5 dossiê completo: evidências com o SHA-256 inteiro, CAR, cálculos e fontes consultadas", () => {
  const d = completo(), ctx = contexto(d), r = ler(ctx), corpo = r.corpo;
  assert.ok(!/undefined|NaN|null|\[object|Infinity/.test(corpo), "nada por preencher");
  [SHA1, SHA2].forEach((h) => assert.ok(r.todos.includes(h), "SHA-256 inteiro: " + h));
  assert.ok(corpo.includes("ev-0123456789ab") && corpo.includes("ev-fedcba987654"));
  assert.match(corpo, /182\.044 bytes/);
  // seção 1: operação e contexto do município
  assert.match(corpo, /Recursos controlados \(MCR 6-1-2\)/);
  assert.match(corpo, /Custeio/);
  assert.match(corpo, /10\/02\/2027/);
  assert.match(corpo, /Crateús – CE \(código IBGE 2304103\)/);
  assert.match(corpo, /módulo fiscal de 80 ha/);
  assert.match(corpo, /Semiárido: sim/);
  // seção 3: o CAR do ponto, a classe do imóvel, o marco e a lista do MMA
  assert.ok(corpo.includes(CAR_CRATEUS));
  assert.match(corpo, /163,8851 ha/);
  assert.match(corpo, /pequena propriedade \(até 4 módulos fiscais\)/);
  assert.match(corpo, /03\/01\/2028/, "início da verificação para até 4 módulos fiscais");
  assert.match(corpo, /não consta/);
  // seção 4: matriz com triagem e registro
  assert.match(corpo, /MCR 2-9-2 e 2-9-3/);
  assert.match(corpo, /atendido \(documentado\)/);
  // seção 5: solo, tipo 2, AD e janela do ZARC
  assert.match(corpo, /Tipo 2/);
  assert.ok(corpo.includes(A.zarcAD(50, 30, 20).classe), "classe de AD");
  assert.match(corpo, /Feijão Caupi/);
  assert.match(corpo, /SoilGrids/);
  // seção 6: irrigação, com julho fora do cálculo
  const irr = A.irrigacaoMensal(2, 0.85, d.calculos.irrigacao.entrada.meses);
  assert.ok(corpo.includes(Mi.numero(irr.total_m3, 1) + " m³"), "volume total");
  assert.match(corpo, /julho/);
  assert.match(corpo, /FAO-56|Allen et al\./);
  // seção 7: VPL, TIR, cenários, SGS e PAM
  assert.match(corpo, /41,32/);
  assert.match(corpo, /13,07/);
  assert.match(corpo, /Produção 30% menor/);
  assert.match(corpo, /Meta Selic definida pelo Copom/);
  assert.match(corpo, /Feijão/);
  // seção 8: cada consulta, inclusive a que falhou
  const i8 = r.todos.lastIndexOf("FONTES CONSULTADAS"), s8 = r.todos.slice(i8, r.todos.indexOf("PARECER TÉCNICO", i8)).join(" ");
  assert.match(s8, /HTTP 503/);
  assert.match(s8, /11\/12\/2026/, "data do levantamento do território");
  ["lista do MMA/INPE", "NASA POWER", "SoilGrids", "Produção Agrícola Municipal", "SGS 432", "SGS 433", "SGS 13522", "SGS 20770"].forEach((s) => {
    assert.ok(s8.includes(s), "consulta listada: " + s);
  });
  // nenhuma calculadora na lista das não elaboradas
  const i10 = r.todos.lastIndexOf("SEÇÕES NÃO ELABORADAS"), s10 = r.todos.slice(i10, r.todos.indexOf("REFERÊNCIAS", i10)).join(" ");
  assert.ok(!/calculadora de/.test(s10));
});

test("a ET0 da minuta é a corrigida pelas estações do INMET, com a da NASA ao lado", () => {
  const ctx = contexto(completo()), r = ler(ctx), c = ctx.dossie.fontes.power.resultado, n = Mi.numero;
  const e = A.et0Mensal(c, A.ajusteInmet(c.lat, c.lon, D.ajuste_et0)), i = r.todos.lastIndexOf("ET0 e chuva no ponto");
  assert.ok(i > 0 && e.total_et0_mm < e.total_et0_nasa_mm);
  const s = r.todos.slice(i, r.todos.indexOf("VIABILIDADE E CENÁRIOS", i)), corrido = s.join(" ");
  assert.ok(corrido.includes(n(e.total_et0_mm, 0) + " mm") && corrido.includes(n(e.total_et0_nasa_mm, 0) + " mm sem a"), corrido.slice(0, 900));
  e.meses.forEach((m) => assert.ok(s.some((x, k) => x === n(m.et0_nasa_mm, 1) && s[k + 1] === n(m.et0_mm, 1) && s[k + 2] === n(m.chuva_mm, 1)), "mês " + m.mes));
  assert.match(corrido, /não é medição no imóvel/);
  assert.ok(Mi.referencias(ctx).some((x) => x.partes.join("").includes("https://portal.inmet.gov.br")));
});

test("11.5 referências (NBR 6023): ordem alfabética, data de conferência, letras para autor e ano repetidos e todas citadas", () => {
  const ctx = contexto(completo()), refs = Mi.referencias(ctx), r = ler(ctx);
  const chaves = refs.map((x) => x.chave);
  assert.equal(new Set(chaves).size, chaves.length, "entradas únicas");
  const semAcento = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const ordem = refs.map((x) => x.partes.join(""));
  ordem.slice(1).forEach((s, i) => assert.ok(semAcento(ordem[i]).localeCompare(semAcento(s), "pt", { sensitivity: "base" }) <= 0, "ordem: " + s));
  const de = (url) => refs.find((x) => x.partes.join("").includes(url));
  const mcr = de(REG.fontes.mcr_2_9.url);
  assert.ok(mcr, "fonte do registro");
  assert.match(mcr.partes.join(""), /Acesso em: 13 dez\. 2026\.$/);
  assert.ok(mcr.partes[0].startsWith("BANCO CENTRAL DO BRASIL"));
  const caf = de(REG.fontes.cmn_5323.url);
  assert.match(caf.chave, /^Brasil, 2026[a-z]$/, "vários documentos de Brasil, 2026");
  const sgs = refs.find((x) => /Sistema Gerenciador de Séries Temporais/.test(x.partes[1]));
  assert.ok(sgs && /Acesso em: 18 dez\. 2026\./.test(sgs.partes.join("")), "fonte online com a data da consulta");
  assert.match(sgs.chave, /^Banco Central do Brasil, 2026[ab]$/);
  assert.notEqual(sgs.chave, mcr.chave);
  // letra só quando há mais de um com o mesmo autor e ano, e em sequência a, b, c...
  const grupos = {};
  chaves.forEach((c) => { const m = /^(.*, (?:\[\d{4}\]|\d{4}))([a-z])?$/.exec(c); (grupos[m[1]] = grupos[m[1]] || []).push(m[2] || ""); });
  Object.keys(grupos).forEach((k) => {
    const letras = grupos[k].slice().sort();
    if (letras.length === 1) assert.equal(letras[0], "", "letra sem repetição: " + k);
    else assert.deepEqual(letras, letras.map((_, i) => String.fromCharCode(97 + i)), k);
  });
  ["ibge1993", "abnt10719", "abnt6023", "claro"].forEach((id) => assert.ok(refs.some((x) => x.id === id), id));
  assert.ok(refs.some((x) => /^ALLEN, R\. G\./.test(x.partes[0])), "FAO-56");
  // todas citadas no texto, entre parênteses (Autor, ano; Outro, ano, ano) ou na frase, Autor (ano)
  const corpo = r.corpo.replace(/ {2,}/g, " ").replace(/ ,/g, ","), citadas = new Set();   // "et al." em itálico é outro trecho do PDF
  corpo.replace(/\(([^()]+)\)/g, (_, dentro) => {
    dentro.split("; ").forEach((g) => {
      const partes = g.split(", "), anos = [];
      while (partes.length > 1 && /^(\[\d{4}\]|\d{4})[a-z]?$/.test(partes[partes.length - 1])) anos.unshift(partes.pop());
      anos.forEach((a) => citadas.add(partes.join(", ") + ", " + a));
    });
    return "";
  });
  refs.forEach((x) => {
    const i = x.chave.lastIndexOf(", "), autor = x.chave.slice(0, i), ano = x.chave.slice(i + 2);
    assert.ok(citadas.has(x.chave) || corpo.includes(autor + " (" + ano + ")"), "citada: " + x.chave);
  });
  const iRef = r.todos.lastIndexOf("REFERÊNCIAS");
  assert.ok(r.todos.slice(iRef).some((l) => l.startsWith(refs[0].partes[0].trim().split(" ")[0])), "lista depois do título");
  // dossiê vazio: só o registro do perfil, as normas e o aplicativo, sem fonte online
  const v = Mi.referencias(contexto(vazio()));
  assert.ok(v.some((x) => x.partes.join("").includes(REG.fontes.mcr_2_9.url)));
  assert.ok(v.some((x) => x.partes.join("").includes(REG.fontes.cmn_5303.url)));
  assert.ok(!v.some((x) => /NASA|Sistema Gerenciador|Produção Agrícola Municipal|SoilGrids/.test(x.partes.join(""))));
});

test("11.5 privacidade: campo estranho no dossiê não chega à minuta", () => {
  const sujo = JSON.parse(JSON.stringify(completo()));
  sujo.nome_proponente = "Fulana Proponente";
  sujo.cpf = "123.456.789-09";
  sujo.operacao.cnpj = "12.345.678/0001-90";
  sujo.evidencias[0].arquivo = "recibo_fulana.pdf";
  sujo.evidencias[0].nome = "Fulana";
  sujo.requisitos.mcr_2_9_3.assinante = "Fulana";
  sujo.extras = [{ id: "edital-1", titulo: "Plano de trabalho", base: "", resumo: "", contato: "fulana@exemplo.com" }];
  sujo.calculos.solo.entrada.proprietario = "Fulana";
  sujo.fontes.pam.cookie = "segredo-123";
  const r = ler(contexto(sujo));
  ["Fulana", "123.456.789-09", "12.345.678/0001-90", "recibo_fulana", "fulana@", "segredo-123"].forEach((s) => {
    assert.ok(!r.corpo.includes(s), "não aparece: " + s);
  });
  assert.match(r.corpo, /Plano de trabalho/, "o requisito do edital aparece");
});

test("11.5 linguagem (A15): nenhum aprovado ou aprovada, em todas as situações", () => {
  const casos = [
    [vazio(), "dossiê em preparação"],
    [completo({ revisado: false }), "pendências para análise"],
    [completo(), "apto para encaminhamento à revisão"],
    [completo({ parecer: true }), "parecer assinado"],
    [G.novo("estudo_livre", AGORA, "abcdef", REG), "estudo livre"],
    [G.novo("fne_bnb", AGORA, "abcdef", REG), "não carregado"],
  ];
  casos.forEach(([d, marca]) => {
    const ctx = contexto(d), r = ler(ctx);
    assert.doesNotMatch(r.corpo, APROVADO, d.perfil);
    assert.ok(r.corpo.includes(marca), marca);
    assert.doesNotMatch(JSON.stringify(Mi.referencias(ctx)), APROVADO);
  });
  const reg = ler(contexto(completo({ parecer: true }))).corpo;
  assert.match(reg, /revisão registrada/);
  assert.match(reg, /o aplicativo não confere a assinatura/);
});

test("11.5 entrada inválida: contexto sem dossiê ou sem avaliação é erro em português", () => {
  assert.throws(() => Mi.minutaPDF({}), /dossiê inválido/);
  const d = vazio();
  assert.throws(() => Mi.minutaPDF({ dossie: d, registro: REG, bases: BASES, app: D.autor, data: DATA }), /avaliação do dossiê ausente/);
  assert.throws(() => Mi.minutaPDF({ ...contexto(d), ajuste: undefined }), /tabela das estações do INMET ausente/);
  assert.throws(() => Mi.minutaPDF({ dossie: d, avaliacao: A.avaliarDossie(d, REG, HOJE), registro: REG, bases: BASES, app: D.autor,
    data: "ontem" }), /data da minuta: use ISO 8601/);
});
