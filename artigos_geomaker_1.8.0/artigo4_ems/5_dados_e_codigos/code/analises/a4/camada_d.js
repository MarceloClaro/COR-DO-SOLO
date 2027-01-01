/* Artigo 4, camada D: a conferência que roda no aparelho a cada laudo, em 12 laudos sorteados com semente fixa.
 * A montagem do laudo é a de tests/js/verificacao.test.js, com cultura, laboratório, água e respostas de campo variadas.
 * Sai [{n, falhas: [ids]} | {erro}] por laudo. Uso: node tests/js/_camada_d.js */
const path = require("path");
const { iniciar, imagemFicha, WEB } = require("./_iniciar");
const { LAT, LON, levantamento } = require("./_imovel");
const AG = require("./_agua");

const { D, motor, relatorio: R } = iniciar();
const Agua = require(path.join(WEB, "agua.js")), V = require(path.join(WEB, "verificacao.js")), Criterios = require(path.join(WEB, "criterios.js"));

let semente = 20261226;
const rnd = () => { semente = (semente * 16807) % 2147483647; return semente / 2147483647; };
const um = (v) => v[Math.floor(rnd() * v.length)];
const entre = (a, b, casas) => Number((a + rnd() * (b - a)).toFixed(casas === undefined ? 1 : casas));
const CORES = ["5YR 4/6", "2.5YR 3/6", "10YR 6/2", "7.5YR 5/4", "10YR 3/1", "10YR 5/6", "2.5YR 4/6", "5YR 5/6"];
const CENARIOS = [];
for (let k = 0; k < 12; k++) {
  const labor = k % 3 !== 0;   // dois em cada três laudos têm análise de laboratório
  CENARIOS.push({
    cor: CORES[k % CORES.length], cultura: um(["Milho", "Feijão", "Soja", "Mandioca", "Arroz de sequeiro", "Algodão"]), semente: k + 1,
    extra: { umidade: um(["umido", "seco"]), textura: um(["arenosa", "media", "argilosa", null]), drenagem: um(["boa", "moderada", "ma", null]),
      profundidade_solo: um(["ate_50", "50_a_100", "mais_de_100", null]), relevo: um(["plano", "ondulado", null]) },
    analise: labor ? { v_pct: entre(8, 80), ctc_t: entre(1.5, 16), m_pct: entre(0, 60), argila: entre(6, 62, 0), ph: entre(4.6, 7), k: um([null, entre(10, 120, 0)]) } : {},
    agua: rnd() < 0.7 ? { ecw: entre(0.3, 4), ras: entre(1, 10) } : { ecw: null, ras: null }, prnt: um([70, 80, 95]),
    granulometria: labor ? um([{ areia: 700, silte: 180, argila: 120 }, { areia: 400, silte: 400, argila: 200 }, { areia: 250, silte: 250, argila: 500 }]) : null
  });
}

async function laudo(c) {
  const im = imagemFicha(D, c.cor, 120, 90, c.semente);
  const res = motor.analisarPixels(im.rgb, Object.assign({ larg: im.larg, alt: im.alt, canais: 4, lat: LAT, lon: LON, horizonte: "B", profundidade_cm: 60, simulacoes: 30 }, c.extra));
  const e = AG.entrada({ composicao: res.composicao, granulometria: c.granulometria, municipio_ibge: "2304103", agua: c.agua, cultura: c.cultura, classes: [{ codigo: res.classes[0].codigo, fonte: "imagem" }] });
  const agua = Agua.avaliar(e, AG.TABELAS), territorio = await levantamento({ fonte: "janela" });
  const ctx = { res, analise: c.analise, amostra: "V-01", data: "2026-12-16T18:00:00Z", app: D.autor, prnt: c.prnt, cultura: c.cultura, territorio, agua: { resultado: agua } };
  const h = R.hortalicas.calcular(ctx), alface = h.r.lista.find((a) => a.id === "alface");
  return { res, classes: D.classes, cultura: c.cultura, correcao: motor.recomendar(res, c.cultura, c.analise, c.prnt, 20), contraprova: Criterios.calagem(c.analise, c.prnt, D.criterios_sibcs), agua,
    produto: e.produto, integrada: R.cruzamentos.calcular(ctx).r, imovel: territorio.imovel,
    horta: { nome: "alface", dose: alface.calcario.dose, v2: alface.calcario.v2, v: h.e.v, t: h.e.t, prnt: h.e.prnt } };
}

(async () => {
  const saida = [];
  for (const c of CENARIOS) {
    try {
      const x = await laudo(c), t = process.hrtime.bigint(), r = V.verificar(x);
      saida.push({ n: r.n, falhas: r.falhas.map((i) => i.id), ms: Number(process.hrtime.bigint() - t) / 1e6, situacao: x.agua.situacao });
    } catch (e) { saida.push({ erro: e.message }); }
  }
  process.stdout.write(JSON.stringify(saida));
})();
