/* Correção da ET0 da NASA POWER pelas estações do INMET (GeoAgro.ajusteInmet e et0Mensal com o ajuste).
 * Especificação: docs/AGUA_SOLO_ESPEC.md, regra C6a (A58, A59, A62 e A63). Conferem com dois cálculos que não usam o app:
 * tests/oraculo_agua.py, que refaz a média das vizinhas com outra fórmula de distância, e ferramentas/gerar_ajuste_et0.py, que mediu
 * o erro em dias de 2026, ano fora da tabela (tests/agua/estacoes_2026.json). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { iniciar, WEB } = require("./_iniciar");
const { LAT, LON, AJUSTE, MENSAL_RESP, fixture } = require("./_agua");

const { D } = iniciar();
const A = require(path.join(WEB, "agro.js"));
const TAB = D.ajuste_et0;
const OR = fixture("oraculo.json");
const ALVARAES = [-3.22727, -64.8007], ALEGRETE = [-29.7902, -55.7949];   // AM sem estação a até 250 km; RS sem dado de maio a julho
const CAMPOS = ["fator", "u2", "rhmin"];

function relativo(a, b, tol, msg) {
  assert.ok(typeof a === "number" && Math.abs(a - b) <= (tol || 1e-12) * Math.max(1, Math.abs(b)), (msg || "") + ": " + a + " ≠ " + b);
}
function copia(x) { return JSON.parse(JSON.stringify(x)); }

test("A58 vizinhas de Crateús iguais às do oráculo", () => {
  assert.equal(AJUSTE.situacao, "ok");
  assert.equal(AJUSTE.aviso, TAB.textos.corrigida);
  assert.deepEqual([AJUSTE.versao, AJUSTE.anos, AJUSTE.regiao], [TAB.versao, [2020, 2025], "NE"]);
  assert.equal(AJUSTE.meses.length, 12);
  AJUSTE.meses.forEach((m, i) => {
    assert.equal(m.mes, i + 1);
    CAMPOS.forEach((k) => relativo(m[k], OR.ajuste.meses[i][k], 1e-12, k + " do mês " + m.mes));
    assert.equal(m.estacoes, 8);
    assert.ok(m.distancia_km < 5, "a estação A342 fica no município");
  });
  assert.deepEqual(AJUSTE.estacoes.map((e) => [e.codigo, e.meses]), OR.ajuste.estacoes.map((e) => [e.codigo, e.meses]));
  AJUSTE.estacoes.forEach((e, i) => {
    relativo(e.distancia_km, OR.ajuste.estacoes[i].distancia_km, 1e-9, e.codigo);
    relativo(e.peso, OR.ajuste.estacoes[i].peso, 1e-9, e.codigo);
  });
  assert.deepEqual([AJUSTE.estacoes[0].codigo, AJUSTE.estacoes[0].nome, AJUSTE.estacoes[0].uf], ["A342", "Crateús", "CE"]);
  relativo(AJUSTE.estacoes.reduce((s, e) => s + e.peso, 0), 1, 1e-12, "os pesos somam 1");
  AJUSTE.estacoes.slice(1).forEach((e, i) => assert.ok(e.distancia_km >= AJUSTE.estacoes[i].distancia_km, "da mais próxima à mais distante"));
});

test("A58 cada valor fica entre o menor e o maior das estações usadas, em todo o país", () => {
  const col = { fator: 7, u2: 8, rhmin: 9 }, por = Object.fromEntries(TAB.estacoes.map((e) => [e[0], e]));
  let meses = 0;
  for (let lat = -33; lat <= 5; lat += 2) {
    for (let lon = -73; lon <= -35; lon += 2) {
      const r = A.ajusteInmet(lat + 0.13, lon + 0.27, TAB);
      if (r.situacao !== "sem_estacao") relativo(r.estacoes.reduce((s, e) => s + e.peso, 0), 1, 1e-12, "pesos em " + lat + ", " + lon);
      r.meses.forEach((m, i) => {
        if (m === null) return;
        meses++;
        const usadas = r.estacoes.map((e) => por[e.codigo]);
        CAMPOS.forEach((k) => {
          const v = usadas.map((e) => e[col[k]][i]).filter((x) => x !== null);
          assert.ok(m[k] >= Math.min(...v) - 1e-12 && m[k] <= Math.max(...v) + 1e-12, k + " " + lat + ", " + lon);
        });
      });
    }
  }
  assert.ok(meses > 2000, "a varredura exercita a correção: " + meses);
});

test("A58 conta à mão com duas vizinhas, empate e meses sem dado", () => {
  const doze = (v) => new Array(12).fill(v), so = (i, v) => doze(null).map((x, k) => (k === i ? v : x));
  const grau = 6371 * Math.PI / 180;    // um grau no equador, em km
  const tab = { versao: "t", anos: [2020, 2025], metodo: { vizinhas: 2, d0_km: 50, expoente: 2, raio_terra_km: 6371, distancia_maxima_km: 250 },
    textos: TAB.textos, validacao: { regioes: { NE: { ufs: ["CE"] }, N: { ufs: ["PA"] } } },
    estacoes: [["B2", "Leste", "PA", 0, 1, 0, 400, doze(1.2), doze(3), doze(40)], ["B1", "Oeste", "CE", 0, -1, 0, 400, doze(0.9), doze(1), doze(60)],
      ["C1", "Longe", "PA", 0, 2, 0, 400, doze(0.5), doze(9), doze(10)], ["D1", "Só janeiro", "CE", 0, 0.5, 0, 60, so(0, 1.5), so(0, 2), so(0, 30)]] };
  const r = A.ajusteInmet(0, 0, tab), w1 = 1 / Math.pow(grau / 2 + 50, 2), w2 = 1 / Math.pow(grau + 50, 2);
  relativo(r.meses[0].fator, (1.5 * w1 + 0.9 * w2) / (w1 + w2), 1e-12, "janeiro: D1 e, no empate, B1 pelo código");
  relativo(r.meses[1].fator, (0.9 + 1.2) / 2, 1e-12, "fevereiro: B1 e B2 à mesma distância");
  relativo(r.meses[1].u2, 2, 1e-12);
  assert.deepEqual(r.estacoes.map((e) => [e.codigo, e.meses]), [["D1", 1], ["B1", 12], ["B2", 11]]);
  assert.equal(r.regiao, "NE", "região da estação mais próxima");
  relativo(r.estacoes[2].peso, 11 * 0.5 / 12, 1e-12, "peso médio nos 12 meses");
});

test("A59 sem estação com dado a até 250 km, o mês fica sem correção", () => {
  const sem = A.ajusteInmet(...ALVARAES, TAB);
  assert.equal(sem.situacao, "sem_estacao");
  assert.equal(sem.aviso, TAB.textos.sem_estacao);
  assert.deepEqual([sem.meses, sem.estacoes, sem.regiao], [new Array(12).fill(null), [], null]);
  const parcial = A.ajusteInmet(...ALEGRETE, TAB);
  assert.equal(parcial.situacao, "parcial");
  assert.equal(parcial.aviso, TAB.textos.corrigida + " " + TAB.textos.parcial);
  assert.deepEqual(parcial.meses.map((m) => m !== null), [1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1].map(Boolean));
  relativo(parcial.estacoes.reduce((s, e) => s + e.peso, 0), 1, 1e-12, "peso médio só nos meses corrigidos");
  assert.equal(parcial.regiao, "S");
});

test("A59 tabela que falta e coordenada inválida são recusadas", () => {
  [undefined, null, {}, { metodo: TAB.metodo }, { metodo: TAB.metodo, estacoes: [] }, "x"].forEach((t) =>
    assert.throws(() => A.ajusteInmet(LAT, LON, t), /dados\/ajuste_et0\.json/));
  assert.throws(() => A.ajusteInmet(null, LON, TAB), /latitude/);
  assert.throws(() => A.ajusteInmet(LAT, 181, TAB), /longitude/);
});

test("A62 ET0 do mês: Eq. 6 com o vento das estações, vezes o fator", () => {
  const clima = A.climaPower(MENSAL_RESP), cru = A.et0Mensal(clima), r = A.et0Mensal(clima, AJUSTE);
  assert.equal(cru.aviso, A.AVISO_POWER);
  assert.ok(/50 km/.test(cru.aviso) && /sem a correção/.test(cru.aviso) && !/17%/.test(cru.aviso));
  assert.equal(r.aviso, AJUSTE.aviso);
  r.meses.forEach((m, i) => {
    const a = AJUSTE.meses[i], x = clima.meses[i], sem = cru.meses[i], t = clima.meses.map((y) => (y.tmax + y.tmin) / 2);
    const e = A.et0Fao56({ tmax: x.tmax, tmin: x.tmin, tdew: x.tdew, u2: a.u2, rs: x.rs, lat: clima.lat, dia_ano: A.diaDoMes15(i + 1),
      altitude: clima.altitude_m, pressao_kpa: x.ps, g: A.gMensal(t[(i + 11) % 12], t[i], t[(i + 1) % 12]) });
    relativo(m.et0_mm_dia, e.et0 * a.fator, 1e-12, "mês " + m.mes);
    relativo(m.et0_mm, OR.plano.meses[i].et0_mm, 1e-12, "oráculo, mês " + m.mes);
    relativo(m.et0_nasa_mm, OR.plano.meses[i].et0_nasa_mm, 1e-12, "oráculo sem correção, mês " + m.mes);
    assert.deepEqual([m.fator, m.u2, m.u2_nasa], [a.fator, a.u2, x.u2]);
    assert.deepEqual([m.et0_nasa_mm_dia, m.et0_nasa_mm, m.chuva_mm], [sem.et0_mm_dia, sem.et0_mm, sem.chuva_mm]);
    assert.deepEqual([sem.fator, sem.u2, sem.u2_nasa, sem.et0_nasa_mm_dia], [null, x.u2, x.u2, sem.et0_mm_dia], "sem ajuste, vale a POWER");
  });
  relativo(r.total_et0_mm, OR.plano.et0_anual, 1e-12, "ano");
  relativo(r.total_et0_nasa_mm, OR.plano.et0_nasa_anual, 1e-12, "ano sem correção");
  assert.equal(cru.total_et0_nasa_mm, cru.total_et0_mm);
  assert.ok(r.total_et0_mm < 0.9 * r.total_et0_nasa_mm, "em Crateús a POWER superestima a ET0");
  // mês sem dado da POWER continua sem ET0, e o mês sem correção fica com a POWER
  const furado = copia(clima);
  furado.meses[3] = null;
  furado.meses[0].u2 = null;
  const f = A.et0Mensal(furado, AJUSTE);
  assert.equal(f.meses[3], null);
  assert.deepEqual([f.meses[0].et0_mm_dia, f.meses[0].et0_nasa_mm_dia, f.total_et0_mm, f.total_et0_nasa_mm], [null, null, null, null]);
  assert.ok(f.meses[0].alertas.some((x) => /vento/.test(x)));
  const p = A.et0Mensal(clima, A.ajusteInmet(...ALEGRETE, TAB));
  assert.deepEqual([p.meses[5].fator, p.meses[5].et0_mm_dia], [null, cru.meses[5].et0_mm_dia]);
  assert.notEqual(p.meses[0].et0_mm_dia, cru.meses[0].et0_mm_dia);
});

test("A63 tabela das estações: formato e valores plausíveis", () => {
  assert.deepEqual(TAB.colunas, ["codigo", "nome", "uf", "lat", "lon", "altitude_m", "dias", "fator", "u2", "rhmin"]);
  assert.deepEqual(TAB.metodo, { vizinhas: 8, d0_km: 50, expoente: 2, raio_terra_km: 6371, distancia_maxima_km: 250 });
  const ufs = Object.values(TAB.validacao.regioes).flatMap((r) => r.ufs);
  assert.equal(new Set(ufs).size, 27);
  const vistos = new Set();
  TAB.estacoes.forEach((e) => {
    const [cod, nome, uf, lat, lon, , dias, fator, u2, rhmin] = e;
    assert.ok(!vistos.has(cod), cod);
    vistos.add(cod);
    assert.ok(nome && ufs.includes(uf) && lat > -34 && lat < 6 && lon > -74 && lon < -28 && dias >= 40, cod);
    for (let i = 0; i < 12; i++) {
      const tem = [fator[i], u2[i], rhmin[i]].map((x) => x !== null);
      assert.ok(tem[0] === tem[1] && tem[1] === tem[2], cod + ": o mês tem os três valores ou nenhum");
      if (tem[0]) assert.ok(fator[i] > 0.6 && fator[i] < 1.7 && u2[i] > 0.05 && u2[i] < 8 && rhmin[i] > 5 && rhmin[i] < 95, cod + " mês " + (i + 1));
    }
  });
  assert.ok(vistos.size > 450);
  const v = TAB.validacao;
  [v.mes, v.dia, v.semana, v.etc_milho, v.ano_seguinte, v.convencionais, ...Object.values(v.regioes), ...v.distancia].forEach((c) =>
    assert.ok(c.com.rmse_pct < c.sem.rmse_pct && c.com.mediano_pct < c.sem.mediano_pct, "a correção reduz o erro"));
  assert.ok(TAB.textos.corrigida.includes(String(v.mes.com.mediano_pct).replace(".", ",") + "%"));
  assert.ok(TAB.textos.corrigida.includes(String(v.mes.sem.mediano_pct).replace(".", ",") + "%"));
});

test("A63 dias de 2026: a função do app, sem a própria estação, chega ao erro que o gerador mediu", () => {
  const am = fixture("estacoes_2026.json"), dif = { sem: [], com: [] }, medidos = [];
  assert.equal(am.ano, 2026);
  assert.ok(am.dias.length > 350);
  am.dias.forEach(([cod, lat, lon, alt, data, tmax, tmin, tdew, u2, rs, ps, medida]) => {
    const sem = Object.assign({}, TAB, { estacoes: TAB.estacoes.filter((e) => e[0] !== cod) });
    const m = A.ajusteInmet(lat, lon, sem).meses[Number(data.slice(5, 7)) - 1];
    const dia = Math.round((Date.parse(data) - Date.UTC(2026, 0, 1)) / 86400000) + 1;
    const x = { tmax, tmin, tdew, rs, lat, dia_ano: dia, altitude: alt, pressao_kpa: ps, g: 0 };
    medidos.push(medida);
    dif.sem.push(A.et0Fao56(Object.assign({ u2 }, x)).et0 - medida);
    dif.com.push(A.et0Fao56(Object.assign({ u2: m.u2 }, x)).et0 * m.fator - medida);
  });
  const media = medidos.reduce((a, b) => a + b, 0) / medidos.length;
  ["sem", "com"].forEach((k) => {
    const abs = dif[k].map((d, i) => 100 * Math.abs(d) / medidos[i]).sort((a, b) => a - b), n = abs.length;
    const rmse = 100 * Math.sqrt(dif[k].reduce((s, d) => s + d * d, 0) / n) / media;
    const mediano = n % 2 ? abs[(n - 1) / 2] : (abs[n / 2 - 1] + abs[n / 2]) / 2;
    assert.ok(Math.abs(rmse - am.erro[k].rmse_pct) < 0.0501, k + " RMSE " + rmse);
    assert.ok(Math.abs(mediano - am.erro[k].mediano_pct) < 0.0501, k + " mediano " + mediano);
    assert.equal(n, am.erro[k].n);
  });
  assert.ok(am.erro.com.rmse_pct < 0.7 * am.erro.sem.rmse_pct, "nesses dias, o erro cai mais de 30%");
});
