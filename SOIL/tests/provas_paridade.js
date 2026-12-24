/* Contas do app para comparar com as mesmas contas feitas com frações exatas pelo Lean (ferramentas/conferir_provas.py).
 * Uso: node tests/provas_paridade.js < casos.json  (lista de {conta, ...}); sai a lista dos resultados, na ordem.
 */
const fs = require("fs");
const path = require("path");
const { iniciar, WEB } = require("./js/_iniciar");
const { TABELAS, entrada } = require("./js/_agua");

const { D, motor } = iniciar();
const G = require(path.join(WEB, "agua.js"));
const Agro = require(path.join(WEB, "agro.js"));
const TAB = D.agua;
const USDA = { Sand: "a", "Loamy sand": "b", "Sandy loam": "c", Loam: "d", "Silt loam": "e", Silt: "f", "Sandy clay loam": "g",
  "Clay loam": "h", "Silty clay loam": "i", "Sandy clay": "j", "Silty clay": "k", Clay: "l" };

const dias = (v) => v.map((d, i) => ({ data: "dia " + i, chuva: d[0], et0: d[1] }));
const faixa = (r) => r.dias.map((d) => [d.lo, d.hi, ...(d.eta || d.e)]);  // água que falta e água que saiu no dia
// fração p: a da tabela com o fator da textura ou, sem a da tabela, a fixa do arroz de sequeiro
const regra = (c) => (c.p_tab === null ? { p_tab: null, p_fixo: c.fator, fator: 1 } : { p_tab: c.p_tab, fator: c.fator });
const zona = (c, extra) => ({ taw: c.taw, kc: c.kc, ...regra(c), ...extra });
const superficie = (c) => ({ tew: c.tew, rew: c.rew, kcb: c.kcb, kc_max: c.kc_max, few: c.few, et0_max: c.emax });

const CONTAS = {
  serie: () => {  // série diária de Crateús (fixture da NASA POWER), com a ET0 calculada pelo app
    const bruto = JSON.parse(fs.readFileSync(path.join(__dirname, "agua", "power_diario_2026-08-18_12-15.json"), "utf8"));
    return G.et0Diaria(G.lerPowerDiario(bruto)).dias.map((d) => [d.chuva, d.et0]);
  },
  fracaoP: (c) => G.fracaoP(c.p_tab, c.fator, c.etc),
  limiar: (c) => {  // arroz de sequeiro na textura pedida: as umidades da tabela e a fração p do laudo
    const [areia, silte, argila] = c.composicao;
    const r = G.avaliar(entrada({ cultura: "Arroz de sequeiro", granulometria: { areia, silte, argila } }), TABELAS);
    const medio = (v) => (v[0] + v[1]) / 2, ret = r.textura.retencao;
    return [TAB.culturas["Arroz de sequeiro"].p_limiar_cc, medio(ret.theta_cc), medio(ret.theta_pmp), r.sequeiro.p_fixo];
  },
  balanco: (c) => faixa(G.balancoIntervalo(dias(c.dias), zona(c, { et0_max: c.emax }))),
  evaporacao: (c) => faixa(G.evaporacaoIntervalo(dias(c.dias), superficie(c))),
  evaporacao_faixa: (c) => {
    const r = G.evaporacaoFaixa(dias(c.dias), superficie(c));
    return [...r.total, ...r.ultimos7];
  },
  decisao: (c) => {
    // a RAW de referência é a do resultado; o Lean compara com ela a mesma faixa
    const bal = { dias: dias(c.ultimos), final: { lo: c.lo, hi: c.hi } };
    const d = G.decisao(bal, zona(c));
    return [d.raw_ref, d.acao];
  },
  manejo: (c) => {
    const m = G.balancoIrrigado(dias(c.dias), zona(c, { trecho_minimo: 1 }));
    return [m.falta_final, m.total_liquido, m.percolacao, m.total_eta, m.total_chuva];
  },
  // toda composição em g/kg inteiros (501.501), como chega do laboratório; uma letra por classe, na ordem do Lean
  grade: () => {
    const letras = [];
    for (let areia = 0; areia <= 1000; areia++) {
      for (let silte = 0; silte <= 1000 - areia; silte++) {
        letras.push(USDA[G.classeTextural(areia / 10, silte / 10, (1000 - areia - silte) / 10, TAB).usda]);
      }
    }
    return letras.join("");
  },
  ad: (c) => Agro.zarcAD(c.areia, c.silte, c.argila).ad,
  sais: (c) => {
    const s = G.salinidade({ ecw: c.ecw }, { salinidade: { linha: "caso", limiar: c.limiar, b: c.b, tolerancia: "S" } }, null, TAB, null);
    return [s.lixiviacao.alvo, s.lixiviacao.lr, s.ece.usada, s.rendimento];
  },
  plano: (c) => {  // lâminas do laudo com as normais da fixture: total com lixiviação, bruta por sistema e necessidade do mês
    const bruto = JSON.parse(fs.readFileSync(path.join(__dirname, "agua", "power_mensal_2001_2025.json"), "utf8"));
    const p = G.planoMensal(G.lerNormais(bruto), TAB.culturas[c.cultura], "intermediaria",
      { taw: c.taw, ...regra(c), lr: c.lr, sistema: null, TAB, percentil: 0.2, m3_por_mm_ha: 10 });
    return { total: p.total_liquido, total_lr: p.total_lr, sistemas: p.brutos.map((s) => [s.eficiencia, s.total_bruto]),
      meses: p.meses.map((m) => [m.etc_mm, m.p80, m.necessidade]) };
  },
  calagem: (c) => {
    const est = (v) => ({ min: v, max: v, est: v });
    const res = { quimica: { v_pct: est(30), ctc_t: est(6), m_pct: est(5) }, composicao: { argila: est(30) }, classes: [{ codigo: "LV" }],
      entrada: { textura: "media", umidade: "umido" } };
    const r = motor.recomendar(res, c.cultura, { v_pct: c.v1, ctc_t: c.t }, c.prnt, c.camada).calagem;
    return [r.v2, r.dose_t_ha];
  },
  et0: (c) => {
    const r = Agro.et0Fao56(c.clima);
    return [r.delta, r.gama, r.rn, r.g, r.tmedia, c.clima.u2, r.es, r.ea, r.et0];
  },
};

const casos = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(casos.map((c) => CONTAS[c.conta](c))));
