/* Triagem para crédito rural (web/agro.js).
 * Especificação: docs/AGROTERRITORIAL_ESPEC.md (os testes seguem as seções). Dados sintéticos, exceto a tabela
 * oficial de água disponível do MAPA (tests/agro/zarc_ad_mapa.json) e as respostas reais do território. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { iniciar, WEB, RAIZ } = require("./_iniciar");

const { territorio: T, D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const REG = D.agro;
const RESP = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "territorio", "respostas.json"), "utf8"));
const ORACULO = JSON.parse(fs.readFileSync(path.join(RAIZ, "tests", "agro", "zarc_ad_mapa.json"), "utf8"));
const APROVADO = /aprovad[oa]/i;

function perto(a, b, tol, msg) { assert.ok(Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol), (msg || "") + ": " + a + " ≠ " + b); }

/* Levantamento do ponto a partir de respostas (reais ou sintéticas), como o app monta. */
function levantar(respostas, quando) {
  const resultados = Object.keys(respostas).map((id) => T.interpretar(id, respostas[id]));
  return T.montar(-5.26, -40.78, resultados, quando || "2026-12-11T12:00:00Z");
}
function arcgis(atributos) { return { features: atributos.map((a) => ({ attributes: a })) }; }
function wfs(props) { return { type: "FeatureCollection", features: props.map((p) => ({ type: "Feature", geometry: null, properties: p })) }; }
const CAR = RESP.car.features[0].properties;
function car(extra) { return Object.assign({}, CAR, extra || {}); }
function req(id) {
  for (const p of REG.perfis) for (const r of p.requisitos) if (r.id === id) return r;
  throw new Error("requisito inexistente: " + id);
}

/* ------------------------------------------------------------- 4.1 estados -- */
test("4.1 os sete estados e as quatro situações do dossiê", () => {
  assert.deepEqual(A.ESTADOS, ["ATENDIDO_DOCUMENTADO", "PENDENTE", "NAO_ATENDIDO", "INDICIO_REVISAR",
    "NAO_APLICAVEL_JUSTIFICADO", "FONTE_INDISPONIVEL", "CONFLITO"]);
  assert.deepEqual(A.SITUACOES, ["DOSSIE_EM_PREPARACAO", "PENDENCIAS_PARA_ANALISE", "APTO_PARA_ENCAMINHAMENTO_A_REVISAO", "ESTUDO_LIVRE"]);
  A.ESTADOS.concat(A.SITUACOES).forEach((e) => { assert.ok(A.ROTULOS[e], e); assert.doesNotMatch(A.ROTULOS[e], APROVADO); });
  assert.equal(A.ROTULOS.APTO_PARA_ENCAMINHAMENTO_A_REVISAO, "apto para encaminhamento à revisão");
});

/* ---------------------------------------------------------- 4.2 supressão -- */
test("4.2 calendário: limites de 4 e 15 módulos fiscais e CAR coletivo (casos do protótipo)", () => {
  [[4, false, "2028-01-03", "ate_4"], [4.01, false, "2027-07-01", "4_a_15"], [15, false, "2027-07-01", "4_a_15"],
    [15.01, false, "2027-01-04", "acima_15"], [20, true, "2028-01-03", "coletivo"]].forEach(([mf, col, inicio, faixa]) => {
    const r = A.supressao("2026-12-13", mf, { coletivo: col, escopo: "controlados" });
    assert.equal(r.inicio, inicio, String(mf));
    assert.equal(r.faixa, faixa, String(mf));
  });
});

test("4.2 calendário: véspera e dia do marco, e escopo indefinido (A05)", () => {
  assert.equal(A.supressao("2027-01-03", 16, { escopo: "controlados" }).situacao, "MARCO_FUTURO_REVISAR");
  assert.equal(A.supressao("2027-01-04", 16, { escopo: "controlados" }).situacao, "MARCO_ATINGIDO_REVISAR");
  assert.equal(A.supressao("2027-01-04", 16, { escopo: "direcionados" }).situacao, "MARCO_ATINGIDO_REVISAR");
  assert.equal(A.supressao("2027-01-04", 16).situacao, "ESCOPO_REVISAR");
  assert.equal(A.supressao("2027-01-04", 16, { escopo: "outros" }).situacao, "ESCOPO_REVISAR");
  assert.equal(A.supressao("2027-06-30", 10, { escopo: "controlados" }).situacao, "MARCO_FUTURO_REVISAR");
  assert.equal(A.supressao("2027-07-01", 10, { escopo: "controlados" }).situacao, "MARCO_ATINGIDO_REVISAR");
  const r = A.supressao("2027-01-04", 16, { escopo: "controlados" });
  assert.equal(r.base, "MCR 2-9-17 e 2-9-17-A (Resolução CMN 5.303/2026)");
  assert.match(r.nota, /não autoriza supressão/);
  assert.equal(r.data_operacao, "2027-01-04");
  assert.equal(r.modulos_fiscais, 16);
  assert.equal(r.coletivo, false);
  assert.equal(r.escopo, "controlados");
});

test("4.2 calendário: entradas inválidas são erro", () => {
  assert.throws(() => A.supressao("2026-12-13", 0, {}));
  assert.throws(() => A.supressao("2026-12-13", -1, {}));
  assert.throws(() => A.supressao("2026-12-13", NaN, {}));
  assert.throws(() => A.supressao("2026-12-13", "4", {}));
  assert.throws(() => A.supressao("2026-13-01", 4, {}));
  assert.throws(() => A.supressao("2026-02-30", 4, {}));
  assert.throws(() => A.supressao("13/12/2026", 4, {}));
  assert.throws(() => A.supressao("2026-12-13", 4, { coletivo: "sim" }));
  assert.throws(() => A.supressao("2026-12-13", 4, { escopo: "livres" }));
});

/* ------------------------------------------------------- 4.3 granulometria -- */
test("4.3 granulometria: fechamento, tolerância e método (A08)", () => {
  const ok = A.granulometria(50, 30, 20, { metodo: "pipeta" });
  assert.equal(ok.soma, 100);
  assert.equal(ok.fechamento, "FECHAMENTO_OK");
  assert.equal(ok.metodo, "INFORMADO");
  assert.equal(ok.situacao, "OK");
  const semMetodo = A.granulometria(50, 30, 20);
  assert.equal(semMetodo.fechamento, "FECHAMENTO_OK");
  assert.equal(semMetodo.metodo, "PENDENTE");
  assert.equal(semMetodo.situacao, "PENDENTE_METODO");
  assert.equal(A.granulometria(50, 30, 20, { metodo: "   " }).metodo, "PENDENTE");
  const naoFecha = A.granulometria(50, 30, 10, { metodo: "pipeta" });
  assert.equal(naoFecha.fechamento, "REVISAR_FECHAMENTO");
  assert.equal(naoFecha.situacao, "REVISAR_FECHAMENTO");
  assert.equal(A.granulometria(50, 30, 21, { metodo: "x" }).fechamento, "FECHAMENTO_OK", "|101 − 100| = 1 está na tolerância");
  assert.equal(A.granulometria(50, 30, 21.01, { metodo: "x" }).fechamento, "REVISAR_FECHAMENTO");
  assert.equal(A.granulometria(50, 30, 20.5, { metodo: "x", tolerancia: 0 }).fechamento, "REVISAR_FECHAMENTO");
  assert.notEqual(0.1 + 64.1 + 35.8, 100, "premissa: em ponto flutuante, essa soma dá 99,99999999999999");
  assert.equal(A.granulometria(0.1, 64.1, 35.8, { tolerancia: 0, metodo: "x" }).fechamento, "FECHAMENTO_OK",
    "a folga de 1e-9 evita o falso alarme do ponto flutuante");
  assert.throws(() => A.granulometria(-1, 30, 71));
  assert.throws(() => A.granulometria(101, 0, 0));
  assert.throws(() => A.granulometria(50, null, 50));
  assert.throws(() => A.granulometria(50, 30, 20, { tolerancia: -1 }));
});

/* ------------------------------------------------------------ 4.4 tipo ZARC -- */
test("4.4 tipo de solo do ZARC (IN SPA/MAPA 2/2021)", () => {
  assert.equal(A.zarcTipoSolo(80, 9.99).tipo, null);
  assert.match(A.zarcTipoSolo(80, 9.99).motivo, /abaixo de 10%/);
  assert.equal(A.zarcTipoSolo(80, 10).tipo, 1);
  assert.equal(A.zarcTipoSolo(30, 14.99).tipo, 1);
  assert.equal(A.zarcTipoSolo(65, 15).tipo, 1, "delta = 50");
  assert.equal(A.zarcTipoSolo(64.9, 15).tipo, 2);
  assert.equal(A.zarcTipoSolo(30, 34.99).tipo, 2);
  assert.equal(A.zarcTipoSolo(30, 35).tipo, 3);
  assert.equal(A.zarcTipoSolo(0, 100).tipo, 3);
  assert.equal(A.zarcTipoSolo(64.9, 15).delta, 64.9 - 15);
  assert.equal(A.zarcTipoSolo(30, 35).base, "IN SPA/MAPA 2/2021");
  assert.throws(() => A.zarcTipoSolo(70, 31));
  assert.throws(() => A.zarcTipoSolo(-1, 20));
});

/* ------------------------------------------------------------- 4.5 AD ZARC -- */
test("4.5 água disponível: as 5.151 linhas da calculadora oficial do MAPA", () => {
  assert.equal(ORACULO.sha256, "a72f2e0da3b7e08cf747f2bac4c923431e66e102cb53b410c3d45063a3a28079");
  assert.equal(ORACULO.linhas.length, 5151);
  let erradas = 0;
  ORACULO.linhas.forEach(([at, si, ar, ad, cl]) => {
    const r = A.zarcAD(at, si, ar);
    if (r.ad !== ad || r.classe !== cl) erradas++;
  });
  assert.equal(erradas, 0);
});

test("4.5 água disponível: classes pelas faixas oficiais e soma exatamente 100", () => {
  assert.deepEqual(ORACULO.faixas, [[0, "AD0"], [0.34, "AD1"], [0.46, "AD2"], [0.61, "AD3"], [0.8, "AD4"], [1.06, "AD5"], [1.4, "AD6"]]);
  [[0.33, "AD0"], [0.34, "AD1"], [0.45, "AD1"], [0.46, "AD2"], [0.6, "AD2"], [0.61, "AD3"], [0.79, "AD3"], [0.8, "AD4"],
    [1.05, "AD4"], [1.06, "AD5"], [1.39, "AD5"], [1.4, "AD6"], [2.87, "AD6"]].forEach(([v, c]) => assert.equal(A.classeAD(v), c, String(v)));
  const r = A.zarcAD(40, 20, 40);
  assert.equal(r.base, "IN SPA/MAPA 1/2022");
  assert.equal(r.motivo, null);
  const soma99 = A.zarcAD(40, 20, 39);
  assert.equal(soma99.ad, null);
  assert.equal(soma99.classe, null);
  assert.match(soma99.motivo, /100%/);
  assert.notEqual(A.zarcAD(0.1, 64.1, 35.8).ad, null, "diferença de ponto flutuante abaixo de 1e-9");
  assert.equal(A.zarcAD(0.1, 64.1, 35.8).classe, A.classeAD(A.zarcAD(0.1, 64.1, 35.8).ad));
  assert.throws(() => A.zarcAD(-1, 50, 51));
  assert.throws(() => A.zarcAD(50, 50, Infinity));
});

test("4.5 zarcSolo: não classifica o que não fecha e alerta método e profundidade", () => {
  const ok = A.zarcSolo(50, 30, 20, { metodo: "pipeta", profundidade_cm: [0, 40] });
  assert.equal(ok.situacao, "OK");
  assert.equal(ok.tipo.tipo, 2);
  assert.equal(ok.ad.ad, A.zarcAD(50, 30, 20).ad);
  assert.equal(ok.alertas.length, 1);
  assert.match(ok.alertas[0], /0 a 50 cm/);
  const cinquenta = A.zarcSolo(50, 30, 20, { metodo: "pipeta", profundidade_cm: [0, 50] });
  assert.equal(cinquenta.alertas.length, 1);
  assert.match(cinquenta.alertas[0], /0 a 40 cm/);
  const semNada = A.zarcSolo(50, 30, 20);
  assert.equal(semNada.situacao, "PENDENTE_METODO");
  assert.equal(semNada.alertas.length, 2);
  assert.ok(semNada.alertas.some((a) => /método/.test(a)));
  assert.ok(semNada.alertas.some((a) => /profundidade/.test(a)));
  const naoFecha = A.zarcSolo(50, 30, 10, { metodo: "pipeta", profundidade_cm: [0, 40] });
  assert.equal(naoFecha.situacao, "REVISAR_FECHAMENTO");
  assert.equal(naoFecha.tipo, null);
  assert.equal(naoFecha.ad, null);
  const quase = A.zarcSolo(50, 30, 19.5, { metodo: "pipeta", profundidade_cm: [0, 40] });
  assert.equal(quase.tipo.tipo, 2, "fecha na tolerância: o tipo sai");
  assert.equal(quase.ad.ad, null, "a AD só com soma exatamente 100");
});

/* ------------------------------------------------------------ 4.6 irrigação -- */
test("4.6 irrigação: 100 mm em 2 ha com eficiência 0,8 → 2.500 m³ (A10)", () => {
  const r = A.irrigacao({ area_ha: 2, et0_mm: 100, kc: 1, chuva_efetiva_mm: 0, eficiencia: 0.8 });
  assert.equal(r.etc_mm, 100);
  assert.equal(r.liquida_mm, 100);
  assert.equal(r.bruta_mm, 125);
  assert.equal(r.volume_m3, 2500);
  assert.equal(A.irrigacao({ area_ha: 2, et0_mm: 100, kc: 1, chuva_efetiva_mm: 110, eficiencia: 0.8 }).volume_m3, 0);
  assert.equal(A.irrigacao({ area_ha: 2, et0_mm: 100, kc: 1, chuva_efetiva_mm: 0, eficiencia: 0.8, contribuicao_solo_mm: 20 }).volume_m3, 2000);
  perto(A.irrigacao({ area_ha: 1.5, et0_mm: 150, kc: 0.85, chuva_efetiva_mm: 30, eficiencia: 0.9 }).volume_m3, (150 * 0.85 - 30) / 0.9 * 1.5 * 10);
  assert.throws(() => A.irrigacao({ area_ha: 2, et0_mm: 100, kc: 1, chuva_efetiva_mm: 0, eficiencia: 0 }));
  assert.throws(() => A.irrigacao({ area_ha: 2, et0_mm: 100, kc: 1, chuva_efetiva_mm: 0, eficiencia: 1.2 }));
  assert.throws(() => A.irrigacao({ area_ha: 0, et0_mm: 100, kc: 1, chuva_efetiva_mm: 0, eficiencia: 0.8 }));
  assert.throws(() => A.irrigacao({ area_ha: 2, et0_mm: -1, kc: 1, chuva_efetiva_mm: 0, eficiencia: 0.8 }));
  assert.throws(() => A.irrigacao({ area_ha: 2, et0_mm: 100, kc: 1, eficiencia: 0.8 }), "chuva efetiva é obrigatória");
});

test("4.6 irrigação mensal: total, pico e nota", () => {
  const meses = [
    { mes: 1, et0_mm: 150, kc: 1, chuva_efetiva_mm: 120 },
    { mes: 8, et0_mm: 190, kc: 1.1, chuva_efetiva_mm: 0 },
    { mes: 9, et0_mm: 200, kc: 0.9, chuva_efetiva_mm: 0, contribuicao_solo_mm: 10 },
  ];
  const r = A.irrigacaoMensal(3, 0.85, meses);
  assert.equal(r.meses.length, 3);
  const esperado = meses.map((m) => Math.max(0, m.et0_mm * m.kc - m.chuva_efetiva_mm - (m.contribuicao_solo_mm || 0)) / 0.85 * 3 * 10);
  r.meses.forEach((m, i) => perto(m.volume_m3, esperado[i], 1e-9, "mês " + m.mes));
  perto(r.total_m3, esperado[0] + esperado[1] + esperado[2]);
  assert.equal(r.pico.mes, 8);
  perto(r.pico.volume_m3, esperado[1]);
  assert.match(r.nota, /não comprova/);
  assert.equal(A.irrigacaoMensal(1, 0.8, [{ mes: 3, et0_mm: 100, kc: 1, chuva_efetiva_mm: 200 }]).pico, null);
  assert.throws(() => A.irrigacaoMensal(1, 0.8, []));
  assert.throws(() => A.irrigacaoMensal(1, 0.8, [{ mes: 13, et0_mm: 100, kc: 1, chuva_efetiva_mm: 0 }]));
});

/* ----------------------------------------------------------- 4.7 viabilidade -- */
test("4.7 VPL, TIR e payback (A12 e casos do protótipo)", () => {
  perto(A.vpl([-1000, 600, 600], 0.1), 41.3223140495867, 1e-9);
  assert.equal(A.vpl([100], 0.5), 100);
  assert.throws(() => A.vpl([], 0.1));
  assert.throws(() => A.vpl([-1000, 600], -1));
  assert.throws(() => A.vpl([-1000, NaN], 0.1));
  // TIR pela fórmula fechada de 600x² + 600x − 1000 = 0, com x = 1/(1 + r)
  const x = (-600 + Math.sqrt(600 * 600 + 4 * 600 * 1000)) / (2 * 600);
  const t = A.tir([-1000, 600, 600]);
  perto(t.tir, 1 / x - 1, 1e-9);
  assert.equal(t.motivo, null);
  perto(A.vpl([-1000, 600, 600], t.tir), 0, 1e-6);
  perto(A.tir([0, -1000, 0, 1210]).tir, 0.1, 1e-9, "zeros no início e no meio");
  perto(A.tir([1000, -1100]).tir, 0.1, 1e-9, "financiamento: recebe e paga");
  assert.deepEqual(A.tir([100, 50]), { tir: null, motivo: "sem_troca_de_sinal" });
  assert.deepEqual(A.tir([-100, -50]), { tir: null, motivo: "sem_troca_de_sinal" });
  assert.deepEqual(A.tir([-100, 230, -132]), { tir: null, motivo: "fluxo_nao_convencional" });
  perto(A.payback([-1000, 600, 600]), 1 + 400 / 600);
  perto(A.payback([0, -100, 200]), 1.5);
  assert.equal(A.payback([-1000, 100, 100]), null);
  assert.equal(A.payback([10, 20]), 0);
  perto(A.paybackDescontado([-1000, 600, 600], 0.1), 1 + (1000 - 600 / 1.1) / (600 / 1.21));
  assert.equal(A.paybackDescontado([-1000, 600, 500], 0.1), null);
});

test("4.7 DSCR (casos do protótipo)", () => {
  assert.equal(A.dscr(600, 500), 1.2);
  assert.equal(A.dscr(600, 0), null);
  assert.equal(A.dscr(-100, 50), -2);
  assert.throws(() => A.dscr(600, -1));
  assert.throws(() => A.dscr(NaN, 1));
});

test("4.7 amortização SAC e Price, com carência", () => {
  const sac = A.amortizacao(1200, 0.1, 3, { sistema: "SAC" });
  assert.deepEqual(sac.periodos.map((p) => p.t), [1, 2, 3]);
  sac.periodos.forEach((p, i) => { perto(p.amortizacao, 400); perto(p.juros, [120, 80, 40][i]); perto(p.parcela, [520, 480, 440][i]); });
  perto(sac.periodos[2].saldo_final, 0);
  perto(sac.total_juros, 240);
  perto(sac.total_pago, 1440);
  const price = A.amortizacao(1000, 0.1, 2, { sistema: "PRICE" });
  const pmt = 1000 * 0.1 / (1 - Math.pow(1.1, -2));
  price.periodos.forEach((p) => perto(p.parcela, pmt));
  perto(price.periodos[0].juros, 100);
  perto(price.periodos[1].juros, (1000 - (pmt - 100)) * 0.1);
  perto(price.periodos[1].saldo_final, 0, 1e-9);
  perto(price.total_juros, 2 * pmt - 1000);
  perto(A.amortizacao(900, 0, 3, { sistema: "PRICE" }).periodos[0].parcela, 300);
  const pagos = A.amortizacao(1200, 0.1, 3, { sistema: "SAC", carencia: 1 });
  assert.equal(pagos.periodos.length, 4);
  perto(pagos.periodos[0].parcela, 120);
  perto(pagos.periodos[0].amortizacao, 0);
  perto(pagos.periodos[0].saldo_final, 1200);
  perto(pagos.periodos[1].parcela, 520);
  const cap = A.amortizacao(1200, 0.1, 3, { sistema: "SAC", carencia: 1, juros_carencia: "capitalizados" });
  perto(cap.periodos[0].parcela, 0);
  perto(cap.periodos[0].saldo_final, 1320);
  perto(cap.periodos[1].amortizacao, 440);
  perto(cap.periodos[1].juros, 132);
  assert.throws(() => A.amortizacao(1000, 0.1, 0, { sistema: "SAC" }));
  assert.throws(() => A.amortizacao(1000, 0.1, 2.5, { sistema: "SAC" }));
  assert.throws(() => A.amortizacao(0, 0.1, 2, { sistema: "SAC" }));
  assert.throws(() => A.amortizacao(1000, 0.1, 2, { sistema: "outro" }));
  assert.throws(() => A.amortizacao(1000, -0.1, 2, { sistema: "SAC" }));
});

const PROJETO = {
  taxa: 0.1,
  periodos: [
    { receita: 0, custo: 0, investimento: 1000, liberacao: 800, servico_divida: 0 },
    { receita: 900, custo: 300, investimento: 0, liberacao: 0, servico_divida: 500 },
    { receita: 900, custo: 300, investimento: 0, liberacao: 0, servico_divida: 400 },
  ],
};

test("4.7 viabilidade: fluxo do projeto, do mutuário e DSCR; empréstimo não é receita", () => {
  const v = A.viabilidade(PROJETO);
  assert.deepEqual(v.periodos.map((p) => p.fluxo_projeto), [-1000, 600, 600]);
  assert.deepEqual(v.periodos.map((p) => p.caixa_disponivel), [0, 600, 600]);
  assert.deepEqual(v.periodos.map((p) => p.fluxo_mutuario), [-200, 100, 200]);
  assert.deepEqual(v.periodos.map((p) => p.dscr), [null, 1.2, 1.5]);
  perto(v.vpl, 41.3223140495867);
  perto(v.tir, A.tir([-1000, 600, 600]).tir);
  assert.equal(v.tir_motivo, null);
  perto(v.payback, 1 + 400 / 600);
  perto(v.payback_descontado, A.paybackDescontado([-1000, 600, 600], 0.1));
  assert.equal(v.dscr_min, 1.2);
  assert.deepEqual(v.dscr_abaixo_de_1, []);
  const semLiberacao = JSON.parse(JSON.stringify(PROJETO));
  semLiberacao.periodos[0].liberacao = 0;
  assert.equal(A.viabilidade(semLiberacao).vpl, v.vpl, "a liberação do empréstimo não muda o VPL do projeto");
  const faltando = JSON.parse(JSON.stringify(PROJETO));
  delete faltando.periodos[1].custo;
  assert.throws(() => A.viabilidade(faltando), "célula vazia não vira zero escondido");
  assert.throws(() => A.viabilidade({ taxa: 0.1, periodos: [] }));
});

test("4.7 cenários: preço, produção, custo e atraso, sem choque fixo no motor", () => {
  const c = A.cenarios(PROJETO, [
    { id: "base", nome: "Base", preco: 0, producao: 0, custo: 0, atraso: 0 },
    { id: "preco", nome: "Preço −20%", preco: -0.2, producao: 0, custo: 0, atraso: 0 },
    { id: "custo", nome: "Custo +10%", preco: 0, producao: 0, custo: 0.1, atraso: 0 },
    { id: "atraso", nome: "Atraso de 1 período", preco: 0, producao: 0, custo: 0, atraso: 1 },
    { id: "adverso", nome: "Combinado", preco: -0.1, producao: -0.1, custo: 0.1, atraso: 1 },
  ]);
  assert.deepEqual(c.map((x) => x.id), ["base", "preco", "custo", "atraso", "adverso"]);
  perto(c[0].vpl, A.viabilidade(PROJETO).vpl);
  perto(c[1].vpl, A.vpl([-1000, 720 - 300, 720 - 300], 0.1));
  perto(c[2].vpl, A.vpl([-1000, 900 - 330, 900 - 330], 0.1));
  perto(c[3].vpl, A.vpl([-1000, 0 - 300, 900 - 300], 0.1), 1e-9, "a receita do último período sai do horizonte");
  perto(c[4].vpl, A.vpl([-1000, -330, 900 * 0.9 * 0.9 - 330], 0.1));
  assert.equal(c[3].dscr_min, -0.6, "caixa de −300 no período 1 para um serviço de 500");
  assert.deepEqual(c[3].dscr_abaixo_de_1, [1]);
  assert.throws(() => A.cenarios(PROJETO, [{ id: "x", nome: "x", preco: 0, producao: 0, custo: 0, atraso: -1 }]));
  assert.throws(() => A.cenarios(PROJETO, [{ id: "x", nome: "x", preco: -1.5, producao: 0, custo: 0, atraso: 0 }]));
});

/* ------------------------------------------------------------- 4.8 avaliar -- */
const LINHA = { id: "x", estado: "ATENDIDO_DOCUMENTADO", evidencias: ["ev-1"], conferido: true, base: "item", justificativa: "" };

test("4.8 avaliar: casos do protótipo", () => {
  assert.equal(A.avaliar([{ id: "x", estado: "ATENDIDO_DOCUMENTADO" }], { perfil_revisado: true, parecer_assinado: true }).situacao,
    "PENDENCIAS_PARA_ANALISE");
  assert.equal(A.avaliar([LINHA]).relatorio, "MINUTA");
  assert.equal(A.avaliar([LINHA]).situacao, "PENDENCIAS_PARA_ANALISE", "perfil não revisado");
  assert.equal(A.avaliar([LINHA], { perfil_revisado: true }).situacao, "APTO_PARA_ENCAMINHAMENTO_A_REVISAO");
  const na = Object.assign({}, LINHA, { estado: "NAO_APLICAVEL_JUSTIFICADO" });
  assert.deepEqual(A.avaliar([na], { perfil_revisado: true }).pendentes, ["x"]);
  assert.deepEqual(A.avaliar([Object.assign({}, na, { justificativa: "operação de custeio" })], { perfil_revisado: true }).pendentes, []);
  const vazio = A.avaliar([], { perfil_revisado: true, parecer_assinado: true });
  assert.equal(vazio.relatorio, "MINUTA");
  assert.equal(vazio.situacao, "DOSSIE_EM_PREPARACAO");
});

test("4.8 avaliar: motivos, bloqueios, contagem e relatório", () => {
  const r = A.avaliar([
    LINHA,
    { id: "a", estado: "ATENDIDO_DOCUMENTADO", evidencias: [], conferido: false, base: "", justificativa: "" },
    { id: "b", estado: "NAO_ATENDIDO", evidencias: ["ev-2"], conferido: true, base: "MCR 2-9-10", justificativa: "" },
    { id: "c", estado: "INDICIO_REVISAR", evidencias: [], conferido: false, base: "MCR 2-9-7", justificativa: "" },
  ], { perfil_revisado: true, parecer_assinado: true });
  assert.deepEqual(r.pendentes, ["a", "b", "c"]);
  assert.deepEqual(r.motivos.a, ["sem_evidencia", "nao_conferido", "sem_clausula"]);
  assert.deepEqual(r.motivos.b, ["estado_nao_aceito"]);
  assert.deepEqual(r.motivos.c, ["estado_nao_aceito", "sem_evidencia", "nao_conferido"]);
  assert.deepEqual(r.bloqueios, ["b"]);
  assert.equal(r.contagem.ATENDIDO_DOCUMENTADO, 2);
  assert.equal(r.contagem.NAO_ATENDIDO, 1);
  assert.equal(r.contagem.CONFLITO, 0);
  assert.equal(r.relatorio, "MINUTA");
  assert.equal(A.avaliar([LINHA], { perfil_revisado: true, parecer_assinado: true }).relatorio, "REVISAO_REGISTRADA");
  assert.match(r.nota, /não constitui aprovação/);
  assert.throws(() => A.avaliar([LINHA, LINHA]));
  assert.throws(() => A.avaliar([Object.assign({}, LINHA, { id: "" })]));
  assert.throws(() => A.avaliar([Object.assign({}, LINHA, { estado: "APROVADO" })]));
});

/* ----------------------------------------------------------- 4.9 triagem -- */
const HOJE = "2026-12-13";

test("4.9 triagem: camada ausente, que falhou ou vencida não vira ausência de impedimento (A03, A06)", () => {
  const ucs = req("mcr_2_9_5");
  assert.equal(A.triagem(ucs, null, HOJE).estado, "FONTE_INDISPONIVEL");
  assert.equal(A.triagem(ucs, levantar({ car: RESP.car }), HOJE).estado, "FONTE_INDISPONIVEL", "camada não consultada");
  const falhou = A.triagem(ucs, levantar({ ucs: { error: { message: "tempo esgotado" } } }), HOJE);
  assert.equal(falhou.estado, "FONTE_INDISPONIVEL");
  assert.match(falhou.nota, /tempo esgotado/);
  const vencida = A.triagem(ucs, levantar({ ucs: arcgis([]) }, "2026-10-01T12:00:00Z"), HOJE);
  assert.equal(vencida.estado, "FONTE_INDISPONIVEL");
  assert.equal(vencida.idade_dias, 73);
  assert.match(vencida.nota, /vencida/);
  assert.equal(A.triagem(ucs, levantar({ ucs: arcgis([]) }, "2026-11-13T12:00:00Z"), HOJE).estado, "PENDENTE", "30 dias ainda vale");
  assert.throws(() => A.triagem(ucs, levantar({ ucs: arcgis([]) }), null));
});

test("4.9 triagem: a validade conta da consulta que trouxe a camada, e não da última (A66)", () => {
  const nova = T.montar(-5.26, -40.78, [T.falha("ucs", "HTTP 502")], "2026-12-11T12:00:00Z");
  const r = A.triagem(req("mcr_2_9_5"), T.completarCamadas(nova, levantar({ ucs: arcgis([]) }, "2026-10-01T12:00:00Z")), HOJE);
  assert.deepEqual([r.estado, r.consultado_em, r.idade_dias], ["FONTE_INDISPONIVEL", "2026-10-01", 73]);
  assert.match(r.nota, /feita em 01\/10\/2026/);
});

test("4.9 triagem: feição encontrada é indício; nada encontrado é pendência (ponto não é perímetro)", () => {
  const uc = { nome_uc: "APA Exemplo", categoria: "APA", grupo: "US", esfera: "federal", pl_manejo: "Sim" };
  const achou = A.triagem(req("mcr_2_9_5"), levantar({ ucs: arcgis([uc]) }), HOJE);
  assert.equal(achou.estado, "INDICIO_REVISAR");
  assert.deepEqual(achou.itens, ["APA Exemplo (APA, US, federal; plano de manejo: Sim)"]);
  assert.equal(achou.raio_m, 10000);
  assert.match(achou.nota, /10 km/);
  assert.equal(achou.consultado_em, "2026-12-11");
  assert.equal(achou.idade_dias, 2);
  const velha = A.triagem(req("mcr_2_9_5"), levantar({ ucs: arcgis([uc]) }, "2026-01-01T00:00:00Z"), HOJE);
  assert.equal(velha.estado, "INDICIO_REVISAR", "indício continua indício mesmo velho");
  const nada = A.triagem(req("mcr_2_9_5"), levantar({ ucs: arcgis([]) }), HOJE);
  assert.equal(nada.estado, "PENDENTE");
  assert.match(nada.nota, /imóvel inteiro/);
  const ti = A.triagem(req("mcr_2_9_7"), levantar({ ti_funai: RESP.ti_funai }), HOJE);
  assert.equal(ti.estado, "PENDENTE");
  const quilombo = A.triagem(req("mcr_2_9_8"), levantar({ quilombolas: RESP.quilombolas }), HOJE);
  assert.equal(quilombo.estado, "PENDENTE", "o território a até 10 km do ponto de teste está na fase RTID, que não impede");
  assert.deepEqual(quilombo.itens, ["QUEIMADAS (fase RTID, FEDERAL)"]);
  const emb = A.triagem(req("mcr_2_9_10"), levantar({ embargos: RESP.embargos }), HOJE);
  assert.equal(emb.estado, "PENDENTE");
  assert.match(emb.nota, /no ponto/);
  const doc = A.triagem(req("mcr_2_9_4"), levantar({ car: RESP.car }), HOJE, null, REG);
  assert.equal(doc.estado, "PENDENTE");
  assert.match(doc.nota, /Consulta ao Cadastro de Empregadores \(MTE\)/);
  assert.match(A.triagem(req("mcr_2_9_4"), null, HOJE).nota, /cadastro_empregadores/, "sem o registro, o identificador do tipo");
});

function quilombo(fase, nome) { return { nm_comunid: nome || "Q", fase: fase, esfera: "FEDERAL" }; }
const TIPO_B = { nome: "GLEBA Y", tipo: "TIPO B", categoria: "SEM DESTINACAO", governo: "ESTADUAL" };

test("4.12 camadas com fase: só a fase que impede (ou a falta dela) vira indício", () => {
  const quil = req("mcr_2_9_8");
  assert.deepEqual(quil.verificacao.fases_impeditivas, ["TITULADO", "TITULO PARCIAL"]);
  const real = A.triagem(quil, levantar({ quilombolas: RESP.quilombolas }), HOJE);
  assert.match(real.nota, /fase que não impede/);
  assert.match(real.nota, /imóvel inteiro/);
  const titulo = A.triagem(quil, levantar({ quilombolas: arcgis([quilombo("RTID", "A"), quilombo("  Título   parcial ", "B")]) }), HOJE);
  assert.equal(titulo.estado, "INDICIO_REVISAR");
  assert.deepEqual(titulo.itens, ["B (fase Título parcial, FEDERAL)"]);
  assert.match(titulo.nota, /fase que impede/);
  const semFase = A.triagem(quil, levantar({ quilombolas: arcgis([quilombo(null)]) }), HOJE);
  assert.equal(semFase.estado, "INDICIO_REVISAR");
  assert.match(semFase.nota, /sem fase informada/);
  const vencida = A.triagem(quil, levantar({ quilombolas: RESP.quilombolas }, "2026-10-01T12:00:00Z"), HOJE);
  assert.equal(vencida.estado, "FONTE_INDISPONIVEL");
  const antigo = levantar({ quilombolas: RESP.quilombolas });
  antigo.resultados.forEach((r) => { delete r.dados; });
  const velho = A.triagem(quil, antigo, HOJE);
  assert.equal(velho.estado, "INDICIO_REVISAR");
  assert.match(velho.nota, /não traz a fase/);
  const flo = A.triagem(req("mcr_2_9_14"), levantar({ florestas_publicas: RESP.florestas_publicas }), HOJE);
  assert.equal(flo.estado, "PENDENTE");
  assert.equal(flo.itens.length, 2);
  assert.equal(A.triagem(req("mcr_2_9_14"), levantar({ florestas_publicas: arcgis([TIPO_B]) }), HOJE).estado, "INDICIO_REVISAR");
  const ri = { terrai_nom: "X", fase_ti: "Encaminhada RI", modalidade: "Tradicionalmente ocupada" };
  assert.equal(A.triagem(req("mcr_2_9_7"), levantar({ ti_funai: arcgis([ri]) }), HOJE).estado, "INDICIO_REVISAR",
    "item 7: toda fase da camada da FUNAI impede");
  const ruim = Object.assign({}, quil, { verificacao: Object.assign({}, quil.verificacao, { fases_impeditivas: "TITULADO" }) });
  assert.throws(() => A.triagem(ruim, null, HOJE), /fases que impedem/);
});

test("4.12 aviso do requisito no fim da nota, em todos os estados", () => {
  const emb = req("mcr_2_9_10"), aviso = emb.verificacao.aviso;
  assert.match(aviso, /vigente/);
  assert.equal(req("mcr_2_9_5").verificacao.aviso, undefined);
  [levantar({ embargos: RESP.embargos }), levantar({ embargos: arcgis([{ num_tad: 1 }]) }), null,
    levantar({ embargos: { error: "fora do ar" } })].forEach((lev) => assert.ok(A.triagem(emb, lev, HOJE).nota.endsWith(" " + aviso)));
  const ruim = Object.assign({}, emb, { verificacao: Object.assign({}, emb.verificacao, { aviso: 3 }) });
  assert.throws(() => A.triagem(ruim, null, HOJE), /aviso/);
});

test("4.9 CAR: dados estruturados no território e regras do MCR 2-9-3", () => {
  const r = T.interpretar("car", RESP.car);
  assert.deepEqual(r.dados.imoveis, [{ codigo: "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2", situacao: "AT", tipo: "IRU",
    area_ha: 163.8851, modulos_fiscais: 2.0486, criado_em: "2016-03-30" }]);
  const regra = req("mcr_2_9_3");
  const um = A.triagem(regra, levantar({ car: RESP.car }), HOJE);
  assert.equal(um.estado, "PENDENTE");
  assert.match(um.nota, /CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2/);
  assert.match(um.nota, /ativo/);
  assert.equal(A.triagem(regra, levantar({ car: wfs([]) }), HOJE).estado, "PENDENTE");
  assert.match(A.triagem(regra, levantar({ car: wfs([]) }), HOJE).nota, /nenhum CAR/i);
  const suspenso = A.triagem(regra, levantar({ car: wfs([car({ status_imovel: "SU" })]) }), HOJE);
  assert.equal(suspenso.estado, "INDICIO_REVISAR");
  assert.match(suspenso.nota, /suspenso/);
  assert.equal(A.triagem(regra, levantar({ car: wfs([car({ status_imovel: "CA" })]) }), HOJE).estado, "INDICIO_REVISAR");
  const dois = A.triagem(regra, levantar({ car: wfs([car(), car({ cod_imovel: "CE-2304103-0000" })]) }), HOJE);
  assert.equal(dois.estado, "CONFLITO");
  assert.equal(A.triagem(regra, levantar({ car: wfs([car(), car()]) }), HOJE).estado, "PENDENTE", "o mesmo código repetido é um CAR só");
  assert.equal(A.triagem(regra, levantar({ car: { error: "fora do ar" } }), HOJE).estado, "FONTE_INDISPONIVEL");
});

test("4.9 carDoPonto: módulos fiscais e CAR coletivo", () => {
  const um = A.carDoPonto(levantar({ car: RESP.car }));
  assert.equal(um.codigo, "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2");
  assert.equal(um.modulos_fiscais, 2.0486);
  assert.equal(um.coletivo, false);
  assert.equal(A.carDoPonto(levantar({ car: wfs([car({ tipo_imovel: "AST" })]) })).coletivo, true);
  assert.equal(A.carDoPonto(levantar({ car: wfs([car({ tipo_imovel: "PCT" })]) })).coletivo, true);
  assert.equal(A.carDoPonto(levantar({ car: wfs([car(), car({ cod_imovel: "outro" })]) })), null);
  assert.equal(A.carDoPonto(levantar({ car: wfs([]) })), null);
  assert.equal(A.carDoPonto(null), null);
  assert.equal(A.carDoPonto(levantar({ car: wfs([car({ m_fiscal: null })]) })).modulos_fiscais, null);
});

test("4.9 supressão: usa a data, o escopo e os módulos fiscais (digitados ou do CAR)", () => {
  const regra = req("mcr_2_9_17");
  const lev = levantar({ car: RESP.car });
  const doCar = A.triagem(regra, lev, HOJE, { data: "2026-12-13", recursos: "controlados", modulos_fiscais: null, coletivo: null });
  assert.equal(doCar.estado, "PENDENTE");
  assert.equal(doCar.calculo.inicio, "2028-01-03");
  assert.equal(doCar.calculo.situacao, "MARCO_FUTURO_REVISAR");
  assert.equal(doCar.calculo.modulos_fiscais, 2.0486);
  assert.match(doCar.nota, /03\/01\/2028/);
  const digitado = A.triagem(regra, lev, HOJE, { data: "2027-02-01", recursos: "controlados", modulos_fiscais: 20, coletivo: false });
  assert.equal(digitado.calculo.situacao, "MARCO_ATINGIDO_REVISAR");
  assert.match(digitado.nota, /lista do MMA/);
  const escopo = A.triagem(regra, lev, HOJE, { data: "2027-02-01", recursos: null, modulos_fiscais: 20 });
  assert.equal(escopo.calculo.situacao, "ESCOPO_REVISAR");
  assert.match(escopo.nota, /recursos controlados ou direcionados/);
  const semMf = A.triagem(regra, levantar({ car: wfs([]) }), HOJE, { data: "2026-12-13", recursos: "controlados" });
  assert.equal(semMf.estado, "PENDENTE");
  assert.equal(semMf.calculo, null);
  assert.match(semMf.nota, /módulos fiscais/);
  const semData = A.triagem(regra, lev, HOJE, { recursos: "controlados" });
  assert.equal(semData.calculo, null);
  assert.match(semData.nota, /data da operação/);
  const coletivo = A.triagem(regra, levantar({ car: wfs([car({ tipo_imovel: "AST", m_fiscal: 40 })]) }), HOJE,
    { data: "2027-02-01", recursos: "controlados" });
  assert.equal(coletivo.calculo.inicio, "2028-01-03");
  assert.equal(coletivo.calculo.coletivo, true);
});

/* -------------------------------------------------------- 4.10 avaliarDossie -- */
function dossie(extra) {
  return Object.assign({
    id: "dossie-teste", perfil: "pronaf_2026_2027",
    operacao: { data: "2026-12-13", recursos: "controlados", finalidade: "custeio", modulos_fiscais: null, coletivo: null },
    levantamento: levantar({ car: RESP.car, ucs: arcgis([]), terras_indigenas: RESP.terras_indigenas, quilombolas: arcgis([]), embargos: RESP.embargos }),
    perfil_revisado_em: null, evidencias: [], requisitos: {}, extras: [],
  }, extra || {});
}
function tudoAtendido(d) {
  const ids = A.avaliarDossie(d, REG, HOJE).linhas.map((l) => l.id);
  d.evidencias = [{ id: "ev-aaaaaaaaaaaa", tipo: "car_demonstrativo", sha256: "a".repeat(64), bytes: 10, anexado_em: "2026-12-13T10:00:00Z" }];
  ids.forEach((id) => { d.requisitos[id] = { estado: "ATENDIDO_DOCUMENTADO", evidencias: ["ev-aaaaaaaaaaaa"], conferido_em: "2026-12-13T10:00:00Z", justificativa: "" }; });
  return d;
}

test("4.10 dossiê novo do Pronaf: MCR 2-9 incluído, triagem aplicada e em preparação", () => {
  const r = A.avaliarDossie(dossie(), REG, HOJE);
  assert.equal(r.perfil.id, "pronaf_2026_2027");
  assert.deepEqual(r.linhas.map((l) => l.id), ["mcr_2_9_3", "mcr_2_9_4", "mcr_2_9_5", "mcr_2_9_7", "mcr_2_9_8", "mcr_2_9_10",
    "mcr_2_9_14", "mcr_2_9_16", "mcr_2_9_17", "pronaf_caf"]);
  assert.equal(r.resultado.situacao, "DOSSIE_EM_PREPARACAO");
  assert.equal(r.resultado.motivo_situacao, "nada_registrado");
  assert.equal(r.resultado.relatorio, "MINUTA");
  const porId = Object.fromEntries(r.linhas.map((l) => [l.id, l]));
  assert.equal(porId.mcr_2_9_3.estado, "PENDENTE");
  assert.equal(porId.mcr_2_9_3.triagem.estado, "PENDENTE");
  assert.equal(porId.mcr_2_9_3.origem, "registro");
  assert.equal(porId.mcr_2_9_17.triagem.calculo.inicio, "2028-01-03");
  assert.ok(r.linhas.every((l) => l.estado !== "ATENDIDO_DOCUMENTADO"), "a triagem nunca marca atendido");
  assert.equal(r.car.codigo, "CE-2304103-E3D86FADDA3F40E49546F0A108BBC5A2");
  assert.equal(r.supressao.inicio, "2028-01-03");
});

test("4.10 vigência (A01): fora do período ou sem data da operação", () => {
  const fora = A.avaliarDossie(tudoAtendido(dossie({ operacao: { data: "2027-07-15", recursos: "controlados" }, perfil_revisado_em: "2026-12-13T11:00:00Z" })), REG, HOJE);
  const caf = fora.linhas.find((l) => l.id === "pronaf_caf");
  assert.equal(caf.estado, "PENDENTE");
  assert.equal(caf.registro.estado, "ATENDIDO_DOCUMENTADO", "o registro da pessoa fica guardado");
  assert.deepEqual(caf.motivos, ["fora_de_vigencia"]);
  assert.ok(fora.linhas.filter((l) => l.id !== "pronaf_caf").every((l) => l.estado === "ATENDIDO_DOCUMENTADO"), "o MCR 2-9 não tem fim de vigência");
  assert.equal(fora.resultado.situacao, "PENDENCIAS_PARA_ANALISE");
  assert.equal(fora.perfil.vigente, false);
  const semData = A.avaliarDossie(dossie({ operacao: { recursos: "controlados" } }), REG, HOJE);
  assert.ok(semData.linhas.every((l) => l.motivos.indexOf("sem_data_da_operacao") >= 0));
  assert.equal(semData.perfil.vigente, null);
  const antes = A.avaliarDossie(dossie({ operacao: { data: "2026-05-14", recursos: "controlados" } }), REG, HOJE);
  assert.ok(antes.linhas.every((l) => l.motivos.indexOf("fora_de_vigencia") >= 0), "antes da Atualização MCR 756 e da safra");
});

test("4.10 dossiê completo: apto para encaminhamento à revisão, e revisão registrada com parecer assinado", () => {
  const semRevisao = A.avaliarDossie(tudoAtendido(dossie()), REG, HOJE);
  assert.equal(semRevisao.resultado.situacao, "PENDENCIAS_PARA_ANALISE");
  assert.deepEqual(semRevisao.resultado.pendentes, []);
  const d = tudoAtendido(dossie({ perfil_revisado_em: "2026-12-13T11:00:00Z" }));
  const r = A.avaliarDossie(d, REG, HOJE);
  assert.equal(r.resultado.situacao, "APTO_PARA_ENCAMINHAMENTO_A_REVISAO");
  assert.equal(r.resultado.relatorio, "MINUTA");
  d.evidencias.push({ id: "ev-bbbbbbbbbbbb", tipo: "parecer_assinado", sha256: "b".repeat(64), bytes: 20, anexado_em: "2026-12-13T12:00:00Z" });
  assert.equal(A.avaliarDossie(d, REG, HOJE).resultado.relatorio, "REVISAO_REGISTRADA");
  const triagemVisivel = r.linhas.find((l) => l.id === "mcr_2_9_8");
  assert.equal(triagemVisivel.estado, "ATENDIDO_DOCUMENTADO");
  assert.equal(triagemVisivel.triagem.estado, "PENDENTE", "a triagem continua visível ao lado do registro");
});

test("4.10 evidência inexistente, impedimento registrado e requisitos do edital (A13)", () => {
  const d = tudoAtendido(dossie({ perfil_revisado_em: "2026-12-13T11:00:00Z" }));
  d.requisitos.pronaf_caf.evidencias = ["ev-naoexiste000"];
  d.requisitos.mcr_2_9_10 = { estado: "NAO_ATENDIDO", evidencias: ["ev-aaaaaaaaaaaa"], conferido_em: "2026-12-13T10:00:00Z", justificativa: "" };
  d.extras = [{ id: "edital_1", titulo: "Declaração de aptidão do edital", base: "", resumo: "" },
    { id: "edital_2", titulo: "Plano de trabalho", base: "Edital 02/2026, item 7.1", resumo: "" }];
  const r = A.avaliarDossie(d, REG, HOJE);
  const por = Object.fromEntries(r.linhas.map((l) => [l.id, l]));
  assert.deepEqual(por.pronaf_caf.motivos, ["sem_evidencia"]);
  assert.deepEqual(r.resultado.bloqueios, ["mcr_2_9_10"]);
  assert.equal(por.edital_1.origem, "edital");
  assert.ok(por.edital_1.motivos.indexOf("sem_clausula") >= 0, "requisito sem cláusula fica em rascunho");
  assert.equal(por.edital_2.base, "Edital 02/2026, item 7.1");
  assert.equal(r.resultado.situacao, "PENDENCIAS_PARA_ANALISE");
  d.extras = [{ id: "mcr_2_9_3", titulo: "repetido", base: "x", resumo: "" }];
  assert.throws(() => A.avaliarDossie(d, REG, HOJE), "requisito do edital com identificador repetido");
});

test("4.10 perfil não carregado, estudo livre e perfil desconhecido", () => {
  const fne = A.avaliarDossie(dossie({ perfil: "fne_bnb" }), REG, HOJE);
  assert.equal(fne.resultado.situacao, "DOSSIE_EM_PREPARACAO");
  assert.equal(fne.resultado.motivo_situacao, "perfil_nao_carregado");
  assert.ok(fne.linhas.length > 0, "o MCR 2-9 vale para o FNE");
  const fneComEdital = tudoAtendido(dossie({ perfil: "fne_bnb", perfil_revisado_em: "2026-12-13T11:00:00Z",
    extras: [{ id: "bnb_1", titulo: "Roteiro do banco", base: "Roteiro BNB, item 3", resumo: "" }] }));
  assert.equal(A.avaliarDossie(fneComEdital, REG, HOJE).resultado.situacao, "APTO_PARA_ENCAMINHAMENTO_A_REVISAO");
  const pncf = A.avaliarDossie(dossie({ perfil: "pncf" }), REG, HOJE);
  assert.equal(pncf.linhas.length, 0);
  assert.equal(pncf.resultado.situacao, "DOSSIE_EM_PREPARACAO");
  const estudo = A.avaliarDossie(dossie({ perfil: "estudo_livre" }), REG, HOJE);
  assert.equal(estudo.resultado.situacao, "ESTUDO_LIVRE");
  assert.equal(estudo.linhas.length, 0);
  assert.throws(() => A.avaliarDossie(dossie({ perfil: "inexistente" }), REG, HOJE));
});

test("4.10 evidência: identificador pelo SHA-256 e sem nome de arquivo", () => {
  const sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";   // SHA-256 de "abc" (T09 do SDD)
  const ev = A.evidencia("car_demonstrativo", sha, 3, "2026-12-13T10:00:00Z", REG);
  assert.deepEqual(ev, { id: "ev-ba7816bf8f01", tipo: "car_demonstrativo", sha256: sha, bytes: 3, anexado_em: "2026-12-13T10:00:00Z" });
  assert.throws(() => A.evidencia("car_demonstrativo", "xyz", 3, "2026-12-13T10:00:00Z", REG));
  assert.throws(() => A.evidencia("tipo_inventado", sha, 3, "2026-12-13T10:00:00Z", REG));
  assert.throws(() => A.evidencia("car_demonstrativo", sha, -1, "2026-12-13T10:00:00Z", REG));
});

/* --------------------------------------------------------------- 5 registro -- */
test("5 registro: fontes, perfis, requisitos, camadas e evidências consistentes", () => {
  const camadas = new Set(D.territorio.fontes.map((f) => f.id));
  const tipos = new Set(REG.tipos_evidencia.map((t) => t.id));
  const perfis = new Set(REG.perfis.map((p) => p.id));
  assert.equal(perfis.size, REG.perfis.length, "perfis sem repetição");
  const ids = new Set();
  Object.keys(REG.fontes).forEach((k) => {
    const f = REG.fontes[k];
    assert.match(f.url, /^https:\/\//, k);
    assert.match(f.conferido_em, /^\d{4}-\d{2}-\d{2}$/, k);
    assert.ok(f.titulo && f.orgao && f.publicacao, k);
  });
  REG.perfis.forEach((p) => {
    assert.ok(["credito", "estudo"].indexOf(p.tipo) >= 0, p.id);
    assert.ok(["conferido", "nao_carregado"].indexOf(p.situacao) >= 0, p.id);
    p.fontes.forEach((f) => assert.ok(REG.fontes[f], p.id + " → " + f));
    p.inclui.forEach((i) => assert.ok(perfis.has(i), p.id + " inclui " + i));
    ["inicio", "fim"].forEach((k) => assert.ok(p.vigencia[k] === null || /^\d{4}-\d{2}-\d{2}$/.test(p.vigencia[k]), p.id));
    p.requisitos.forEach((r) => {
      assert.ok(!ids.has(r.id), "requisito repetido: " + r.id);
      ids.add(r.id);
      assert.ok(r.base && r.titulo && r.resumo, r.id);
      assert.ok(REG.fontes[r.fonte], r.id + " → fonte " + r.fonte);
      assert.ok(["car", "camada", "supressao", "documento"].indexOf(r.verificacao.tipo) >= 0, r.id);
      if (r.verificacao.camada) assert.ok(camadas.has(r.verificacao.camada), r.id + " → camada " + r.verificacao.camada);
      if (r.verificacao.tipo === "camada" || r.verificacao.tipo === "car") assert.ok(r.verificacao.validade_dias > 0, r.id);
      if (r.verificacao.fases_impeditivas) {
        assert.ok(D.territorio.fontes.find((f) => f.id === r.verificacao.camada).fase, r.id + ": a camada precisa declarar a fase");
      }
      assert.ok(r.evidencias.length > 0, r.id);
      r.evidencias.forEach((t) => assert.ok(tipos.has(t), r.id + " → evidência " + t));
    });
  });
  assert.ok(tipos.has("parecer_assinado"));
  assert.deepEqual(REG.recursos.map((r) => r.id), ["controlados", "direcionados", "outros"]);
});

test("A15: nenhuma saída diz que o crédito foi aprovado", () => {
  assert.doesNotMatch(JSON.stringify(REG), APROVADO);
  const saidas = [
    A.avaliarDossie(dossie(), REG, HOJE),
    A.avaliarDossie(tudoAtendido(dossie({ perfil_revisado_em: "2026-12-13T11:00:00Z" })), REG, HOJE),
    A.avaliarDossie(dossie({ perfil: "estudo_livre" }), REG, HOJE),
    A.avaliarDossie(dossie({ perfil: "fne_bnb" }), REG, HOJE),
    A.supressao("2027-02-01", 20, { escopo: "controlados" }),
    A.irrigacaoMensal(1, 0.8, [{ mes: 1, et0_mm: 100, kc: 1, chuva_efetiva_mm: 0 }]),
    A.zarcSolo(50, 30, 20),
  ];
  saidas.forEach((s) => assert.doesNotMatch(JSON.stringify(s), APROVADO));
});
