/* Artigo 4: o que muda, para quem usa o aplicativo, em cada defeito que nenhuma camada notou?
 * Compara a função original com a defeituosa em entradas sorteadas, em dois regimes:
 *   "app"    — o que o aplicativo passa: constantes do arquivo de dados, valores como são digitados (inteiros ou uma casa) e empates nos limites;
 *   "funcao" — qualquer entrada que a função aceita, com opções omitidas.
 * Cada diferença é classificada: numero (valor, decisão ou classe), texto (só mensagem) ou recusa (uma aceita e a outra recusa).
 * Uso: node dif_vivos.js RAIZ_DO_REPOSITORIO mutantes.json ids.json saida.json parte partes entradas */
"use strict";
const fs = require("fs"), path = require("path"), Module = require("module");
const [RAIZ, fMut, fIds, saida] = process.argv.slice(2, 6), [parte, partes, N] = process.argv.slice(6, 9).map(Number);
const WEB = path.join(RAIZ, "SOIL", "web");
const { iniciar } = require(path.join(RAIZ, "SOIL", "tests", "js", "_iniciar.js"));
const AG = require(path.join(RAIZ, "SOIL", "tests", "js", "_agua.js"));
const { D } = iniciar(), TAB = D.agua, C = TAB.constantes;
const Agua0 = require(path.join(WEB, "agua.js"));

// funções internas que o módulo não exporta: a mesma linha é trocada no original e no defeituoso
const EXTRA = { "agua.js": ["fracaoP: fracaoP,", "fracaoP: fracaoP, pDoLimiar: pDoLimiar, pDoDia: pDoDia,"] };
function carrega(arquivo, fonte) {
  const f = path.join(WEB, arquivo), m = new Module(f, null), x = EXTRA[arquivo];
  m.filename = f;
  m.paths = Module._nodeModulePaths(WEB);
  m._compile(x ? fonte.replace(x[0], x[1]) : fonte, f);
  return m.exports;
}

let s = 1;
const semear = (v) => { s = (v * 48271) % 2147483647 || 1; for (let i = 0; i < 5; i++) rnd(); };
const rnd = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
const um = (v) => v[Math.floor(rnd() * v.length)];
const chance = (p) => rnd() < p;
const U = (a, b) => a + rnd() * (b - a);
const casas = (x, c) => Number(x.toFixed(c));
const copia = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

// ---------------------------------------------------------------- sorteio das entradas
function dias(app, n) {
  const v = [], base = Date.UTC(2026, 7, 18), chuvoso = U(0.05, 0.6);
  for (let i = 0; i < n; i++) {
    let chuva = chance(chuvoso) ? (app ? casas(U(0, 45), 2) : U(0, 60)) : 0, et0 = app ? U(1.5, 8) : U(0, 11);
    if (chance(0.03)) chuva = null;
    if (chance(0.03)) et0 = null;
    if (!app && chance(0.03)) et0 = 0;
    v.push({ data: new Date(base + 864e5 * i).toISOString().slice(0, 10), chuva, et0 });
  }
  if (!v.some((d) => d.et0 !== null)) v[0].et0 = 4;
  return v;
}
const culturas = Object.keys(TAB.culturas), linhas = Object.keys(TAB.retencao).filter((k) => TAB.retencao[k] && TAB.retencao[k].tew);
const medio = (x) => (Array.isArray(x) ? (x[0] + x[1]) / 2 : x);
function agua(app) {
  const p = TAB.culturas[um(culturas)], op = { kc: app ? U(0.3, 1.25) : U(0.05, 1.4), taw: app ? U(15, 220) : (chance(0.05) ? U(0.2, 3) : U(3, 300)), p_tab: medio(p.p) || 0.5, fator: um([0.95, 1, 1.05]) };
  if (!app && chance(0.2)) op.p_fixo = U(0.1, 0.8);
  if (app) Object.assign(op, { convergencia: C.convergencia, dias_referencia: C.dias_referencia, trecho_minimo: C.trecho_minimo });
  else {
    if (chance(0.5)) op.convergencia = um([0.02, 0.05, 0.1]);
    if (chance(0.5)) op.dias_referencia = um([1, 3, 7, 10]);
    if (chance(0.5)) op.trecho_minimo = um([1, 5, 7, 10]);
    if (chance(0.3)) op.dr0 = ((a, b) => [Math.min(a, b), Math.max(a, b)])(U(0, op.taw), U(0, op.taw));
    if (chance(0.2)) op.et0_max = U(5, 12);
  }
  return op;
}
function solo(app) {
  if (app) { const r = TAB.retencao[um(linhas)]; return { faixa: { tew: r.tew.slice(), rew: r.rew.slice() }, medio: { tew: medio(r.tew), rew: medio(r.rew) }, op: { kcb: C.kcb_solo, kc_max: C.kc_max_solo, few: C.few } }; }
  const t0 = U(0.3, 25), t1 = t0 + U(0, 8), r1 = U(0, 0.95) * t0, r0 = chance(0.1) ? 0 : r1 * U(0.3, 1), kcb = U(0, 0.9);
  return { faixa: { tew: [t0, t1], rew: [r0, r1] }, medio: { tew: (t0 + t1) / 2, rew: (r0 + r1) / 2 }, op: { kcb, kc_max: Math.max(kcb + 0.05, U(1, 1.3)), few: U(0.05, 1) } };
}
function clima(app) {
  let tmax = U(12, 42), tmin = tmax - U(0, 18), rs = U(1, 32), u2 = U(0, 8), z = U(-20, 2000);
  if (app) { tmax = casas(tmax, 2); tmin = casas(tmin, 2); rs = casas(rs, 2); u2 = casas(u2, 2); z = casas(z, 1); }
  if (chance(0.02)) tmin = tmax;
  if (chance(0.02)) rs = 0;
  if (!app && chance(0.02)) z = um([-500, 9000, -500.5, 9000.5]);
  return { tmax, tmin, rs, u2, tdew: tmin - U(0, 12), lat: U(-34, 6), dia_ano: 1 + Math.floor(U(0, 365)), altitude: z };
}
function granulometria(app) {
  if (!app) { let a = -Math.log(rnd()), b = -Math.log(rnd()), c = -Math.log(rnd()); const t = a + b + c; a = 100 * a / t; b = 100 * b / t; return [a, b, 100 - a - b]; }
  const p = um([1, 10]), a = Math.floor(U(0, 100 * p + 1)), b = Math.floor(U(0, 100 * p - a + 1)), v = [a / p, b / p, casas(100 - a / p - b / p, 1)];
  if (chance(0.03)) v[2] = casas(Math.max(0, v[2] + um([-1, 1, 0.1])), 1);
  return v;
}
const PROD = AG.produto();
function normais(app) {
  const n = copia(PROD.normais), k = U(0.2, 2.5);
  n.meses.forEach((m) => {
    if (!m) return;
    if (chance(0.01)) { m.tmax = null; return; }
    m.tmax += U(-3, 3); m.u2 = Math.max(0.2, m.u2 * U(0.6, 1.4)); m.rs *= U(0.8, 1.1);
    if (m.chuva_mm !== null && m.chuva_mm !== undefined) m.chuva_mm = Math.max(0, m.chuva_mm * k * U(0.5, 1.5));
  });
  Object.keys(n.chuva_anos).forEach((a) => { n.chuva_anos[a] = n.chuva_anos[a].map((x) => (x === null || chance(0.01) ? null : Math.max(0, x * k * (chance(0.05) ? 0 : U(0.4, 1.8))))); });
  if (!app && chance(0.05)) Object.keys(n.chuva_anos).forEach((a) => { n.chuva_anos[a] = n.chuva_anos[a].map(() => 900); });
  return n;
}
const ajustes = [null, [-5.2, -40.7], [-15.8, -47.9], [-23.5, -46.6], [-3.1, -60], [-30, -51.2]].map((p) => p && require(path.join(WEB, "agro.js")).ajusteInmet(p[0], p[1], D.ajuste_et0));
function serie(app) {
  const x = copia(PROD.diario), V = x.valores;
  x.datas.forEach((_, i) => {
    const c = clima(app);
    V.T2M_MAX[i] = c.tmax; V.T2M_MIN[i] = c.tmin; V.T2MDEW[i] = c.tdew; V.WS2M[i] = c.u2; V.PRECTOTCORR[i] = chance(0.6) ? 0 : casas(U(0, 50), 2);
    Object.keys(V).forEach((k) => { if (/^ALLSKY_SFC_SW/.test(k)) V[k][i] = c.rs; });
    if (chance(0.02)) V.WS2M[i] = null;
  });
  return x;
}
function numeros(app) {
  const c = app ? 0 : 6, d = app ? 1 : 6, q = (p, f) => (chance(p) ? undefined : f());
  return { v_pct: q(0.25, () => casas(U(2, 95), c)), ctc_t: q(0.25, () => casas(U(0.8, 22), d)), m_pct: q(0.25, () => casas(U(0, 90), c)), ph: q(0.3, () => (chance(0.08) ? 6.5 : casas(U(3.8, 8), d))), k: q(0.4, () => casas(U(5, 200), c)),
    argila: q(0.3, () => casas(U(4, 80), c)), m_b: q(0.4, () => (chance(0.08) ? 20 : casas(U(0, 100), c))), ca_b: q(0.4, () => (chance(0.08) ? 0.5 : casas(U(0, 6), d))), v_b: q(0.3, () => casas(U(2, 95), c)),
    t_b: q(0.3, () => casas(U(0.8, 22), d)), mo: q(0.5, () => casas(U(2, 60), c)) };
}
const faixaDe = (a, b) => { const x = U(a, b), y = U(0.05, 0.4) * (b - a); return { est: x, min: Math.max(a, x - y), max: Math.min(b, x + y) }; };
function resultado(app) {
  const r = { quimica: { v_pct: faixaDe(5, 90), ctc_t: faixaDe(1, 20), m_pct: faixaDe(0, 80), ph: faixaDe(4, 7.5) }, composicao: { argila: faixaDe(4, 75) }, classes: [{ codigo: um(Object.keys(D.classes)) }], conta: { horizonte: um(["A", "B"]) },
    entrada: { argila_b: chance(0.4) ? (app ? Math.floor(U(3, 80)) : U(3, 80)) : null, textura: um(["arenosa", "media", "argilosa", null]), umidade: um(["umido", "seco"]) } };
  if (app && chance(0.2)) { r.quimica.m_pct.est = Math.round(r.quimica.m_pct.est); }
  if (chance(0.03)) r.quimica.m_pct.est = 20;
  return r;
}

let ULTIMA = null;
const CASOS = {
  classeTextural: (M, a) => { const g = granulometria(a); return () => M.classeTextural(g[0], g[1], g[2], TAB); },
  zarcAD: (M, a) => { const g = granulometria(a); return () => M.zarcAD(g[0], g[1], g[2]); },
  fracaoP: (M, a) => { const o = agua(a), e = U(0, 14); return () => M.fracaoP(o.p_tab, o.fator, e); },
  pDoDia: (M, a) => { const o = agua(a), e = U(0, 14); return () => M.pDoDia(o, e); },
  pDoLimiar: (M, a) => {
    const arroz = culturas.map((c) => TAB.culturas[c]).filter((p) => p.p_limiar_cc), p = a ? um(arroz) : { p_limiar_cc: U(0.3, 1) }, r = a ? TAB.retencao[um(linhas)] : { theta_cc: U(0.1, 0.4), theta_pmp: 0 };
    if (!a) r.theta_pmp = r.theta_cc * U(0.1, 0.8);
    return () => M.pDoLimiar(p, r);
  },
  balancoIntervalo: (M, a) => { const d = dias(a, a ? 120 : 40), o = agua(a); return () => M.balancoIntervalo(d, o); },
  decisao: (M, a) => { const d = dias(a, a ? 60 : 12), o = agua(a), b = Agua0.balancoIntervalo(d, o); return () => M.decisao(b, o); },
  balancoIrrigado: (M, a) => { const d = dias(a, a ? 120 : 1 + Math.floor(U(0, 40))), o = agua(a); return () => M.balancoIrrigado(d, o); },
  evaporacaoIntervalo: (M, a) => { const d = dias(a, a ? 120 : 1 + Math.floor(U(0, 40))), q = solo(a), o = Object.assign({}, q.medio, q.op, a ? { convergencia: C.convergencia } : {}); return () => M.evaporacaoIntervalo(d, o); },
  evaporacaoFaixa: (M, a) => { const d = dias(a, a ? 120 : 1 + Math.floor(U(0, 40))), q = solo(a), o = Object.assign({}, q.faixa, q.op); return () => M.evaporacaoFaixa(d, o); },
  percentilSeco: (M, a) => { const n = a ? 25 : 1 + Math.floor(U(0, 30)), v = Array.from({ length: n }, () => (chance(0.03) ? null : U(0, 300))), q = a ? C.percentil_seco : U(0.02, 0.98); return () => M.percentilSeco(v, q); },
  planoMensal: (M, a) => {
    const n = normais(a), c = TAB.culturas[um(culturas)], o = Object.assign(agua(a), { ajuste: um(ajustes), lr: chance(0.5) ? 0 : U(0, 0.4), nota_lr: null, sistema: chance(0.6) ? null : um(TAB.sistemas).id, TAB, percentil: a ? C.percentil_seco : U(0.1, 0.9), m3_por_mm_ha: 10 });
    return () => M.planoMensal(n, c, um(["inicial", "intermediaria", "final"]), o);
  },
  salinidade: (M, a) => {
    const z = (x) => (a ? casas(x, 1) : x), e = { ecw: chance(0.1) ? null : z(U(0, 12)), ras: chance(0.2) ? null : z(U(0, 30)), cees: chance(0.6) ? null : z(U(0, 20)), pst: chance(0.6) ? null : z(U(0, 60)) };
    const c = TAB.culturas[um(culturas)], q = chance(0.5) ? null : um(TAB.sistemas).id, rh = chance(0.05) ? null : a ? U(15, 90) : um([30, U(5, 100)]);
    return () => M.salinidade(e, c, q, TAB, rh);
  },
  et0Diaria: (M, a) => { const x = serie(a), aj = um(ajustes); return () => M.et0Diaria(x, aj); },
  et0Fao56: (M, a) => { const c = clima(a); if (a || chance(0.5)) c.g = a ? 0 : U(-2, 2); if (!a && chance(0.1)) c.lat = U(-90, 90); return () => M.et0Fao56(c); },
  mesDasEstacoes: (M) => { const la = U(-33, 5), lo = U(-73, -35); return () => M.ajusteInmet(la, lo, D.ajuste_et0); },
  recomendar: (M, a) => {
    const r = resultado(a), c = um(Object.keys(D.culturas)), n = numeros(a), p = a ? um([80, 60, 70, 75, 90, 100, 85.5]) : um([undefined, null, "", 0.4, 1, U(30, 100)]), h = a ? 20 : um([undefined, null, 20, 40, 10]);
    ULTIMA = { r, c, n, p, h };
    return () => M.recomendar(r, c, n, p, h);
  },
  calagem: (M, a) => { const n = numeros(a), p = a ? um([80, 60, 70, 75, 90, 100]) : U(30, 100); if (!a && chance(0.05)) n.ctc_t = 0; return () => M.calagem(n, p, D.criterios_sibcs); },
  observar: (M, a) => { const r = resultado(a), n = numeros(a), p = chance(0.5) ? null : U(0, 30); return () => M.observar(r, n, p, D.criterios_sibcs); }
};
CASOS.extremos = CASOS.propagarFaixa = CASOS.balancoIntervalo;
const OUTRA = { extremos: "evaporacaoIntervalo", propagarFaixa: "evaporacaoIntervalo", pDoDia: "balancoIntervalo", fracaoP: "planoMensal", caminhoSuperficie: "evaporacaoFaixa" };
CASOS.caminhoSuperficie = CASOS.evaporacaoFaixa;
CASOS.limitar = CASOS.maiorEt0 = CASOS.balancoIntervalo;
CASOS.brutos = CASOS.planoMensal;
Object.assign(OUTRA, { limitar: "salinidade", maiorEt0: "evaporacaoFaixa" });
const { imagemFicha } = require(path.join(RAIZ, "SOIL", "tests", "js", "_iniciar.js"));
const FICHAS = D.fichas.filter((f) => /^(10R|2\.5YR|5YR|7\.5YR|10YR|2\.5Y) /.test(f.n)).map((f) => f.n);
/* A função das probabilidades é interna: vai pela análise de uma foto sintética pequena, com respostas de campo sorteadas. */
CASOS.probabilidades = (M, a) => {
  const im = imagemFicha(D, um(FICHAS), 24, 18, 1 + Math.floor(U(1, 1e6)));
  const o = { larg: im.larg, alt: im.alt, canais: 4, lat: chance(0.1) ? null : U(-33, 4), lon: U(-72, -36), horizonte: um(["A", "B"]), profundidade_cm: um([10, 50, 60]), simulacoes: 4, umidade: um(["umido", "seco"]),
    textura: um(["arenosa", "media", "argilosa", null]), drenagem: um(["boa", "moderada", "ma", null]), profundidade_solo: um(["ate_50", "50_a_100", "mais_de_100", null]), relevo: um(["plano", "ondulado", null]),
    argila_b: chance(0.3) ? Math.floor(U(5, 75)) : null };
  return () => { const r = M.analisarPixels(im.rgb, o); return { classes: r.classes.map((c) => [c.codigo, c.probabilidade === undefined ? c.pct : c.probabilidade]), conta: r.conta }; };
};

if (process.env.DUMP) {
  const m = carrega("motor.js", fs.readFileSync(path.join(WEB, "motor.js"), "utf8")), v = [];
  m.iniciar(D);
  for (let k = 0; k < N; k++) { semear(1 + k * 7919); const f = CASOS.recomendar(m, true); v.push(Object.assign({ saida: f() }, ULTIMA)); }
  fs.writeFileSync(saida, JSON.stringify(v));
  process.exit(0);
}

// ---------------------------------------------------------------- comparação
const MENSAGEM = /^(alertas|texto|motivo|aviso|nota.*|manejo|gessagem_motivo|formula|mensagem|folhas)$/;
function compara(a, b, chave, r) {
  if (a === b || (typeof a === "number" && typeof b === "number" && isNaN(a) && isNaN(b))) return;
  if (typeof a === "number" && typeof b === "number") {
    const d = Math.abs(a - b), rel = d / Math.max(1e-12, Math.abs(a));
    if (d <= 1e-9 * Math.max(1, Math.abs(a))) { r.arredondamento++; return; }
    if (MENSAGEM.test(chave)) { r.texto++; return; }
    r.numero++;
    if (rel > r.maior) { r.maior = rel; r.onde = chave; r.de = a; r.para = b; }
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ks = new Set([...Object.keys(a), ...Object.keys(b)]);
    ks.forEach((k) => compara(a[k], b[k], Array.isArray(a) ? chave : k, r));
    return;
  }
  if (MENSAGEM.test(chave)) { r.texto++; return; }
  r.numero++;
  if (!r.onde) { r.onde = chave; r.de = a === undefined ? null : a; r.para = b === undefined ? null : b; }
}
function roda(f) { try { return { v: f() }; } catch (e) { return { erro: String(e.message).slice(0, 120) }; } }

const T = new Map(JSON.parse(fs.readFileSync(fMut, "utf8")).map((m) => [m.id, m]));
const ids = JSON.parse(fs.readFileSync(fIds, "utf8")).filter((_, i) => i % partes === parte);
const fontes = {}, originais = {}, feitos = [];
for (const id of ids) {
  const m = T.get(id), arq = path.basename(m.arquivo);
  if (!fontes[arq]) { fontes[arq] = fs.readFileSync(path.join(WEB, arq), "utf8"); originais[arq] = carrega(arq, fontes[arq]); if (originais[arq].iniciar) originais[arq].iniciar(D); }
  const o = originais[arq], x = carrega(arq, fontes[arq].slice(0, m.ini) + m.novo + fontes[arq].slice(m.fim));
  if (x.iniciar) x.iniciar(D);
  const r = { id, funcao: m.funcao };
  for (const regime of ["app", "funcao"]) {
    const q = { n: 0, numero: 0, texto: 0, recusa: 0, arredondamento: 0, maior: 0 };
    for (const nome of new Set([m.funcao, OUTRA[m.funcao]].filter(Boolean))) {
      const pesada = /limitar|maiorEt0|brutos|balanco|evaporacao|plano|et0Diaria|mesDas|extremos|propagar|caminho|decisao/.test(nome), total = nome === "probabilidades" ? Math.ceil(N / 50) : pesada ? Math.ceil(N / 10) : N;
      for (let k = 0; k < total; k++) {
        const semente = 1 + k * 7919 + (regime === "app" ? 0 : 500000003);
        semear(semente);
        const a = roda(CASOS[nome](o, regime === "app"));
        semear(semente);
        const b = roda(CASOS[nome](x, regime === "app")), z = { numero: 0, texto: 0, arredondamento: 0, maior: 0 };
        q.n++;
        const anota = () => { if (process.env.MATRIZ && regime === "app") (r.sementes = r.sementes || []).push(nome + ":" + k); };
        if (a.erro || b.erro) { if (!(a.erro && b.erro)) { q.recusa++; anota(); } else if (a.erro !== b.erro) q.texto++; continue; }
        compara(a.v, b.v, "", z);
        if (z.numero) anota();
        if (z.numero) q.numero++; else if (z.texto) q.texto++; else if (z.arredondamento) q.arredondamento++;
        if (z.numero && (z.maior > q.maior || !q.onde)) Object.assign(q, { maior: Math.max(z.maior, q.maior), onde: z.onde, de: z.de, para: z.para });
      }
    }
    r[regime] = q;
  }
  feitos.push(r);
}
fs.writeFileSync(saida, JSON.stringify(feitos, null, 0));
console.log(feitos.length, "comparados");
