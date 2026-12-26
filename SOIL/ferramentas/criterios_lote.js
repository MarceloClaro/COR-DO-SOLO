/* Confere os critérios do SiBCS (web/criterios.js) em perfis reais lidos da entrada padrão; usado por conferir_criterios.py.
 * Cada perfil traz a cor lida na carta, as análises das duas camadas e as respostas de campo; sai a situação de cada critério e as
 * classes contraditas, e, com --motor, a 1ª classe do motor com todas as respostas, a 1ª que o medido não contradiz e quais medidas da
 * camada de cima caem fora da faixa provável. */
const path = require("path");
const RAIZ = path.join(__dirname, "..");
const { iniciar } = require(path.join(RAIZ, "tests", "js", "_iniciar.js"));
const C = require(path.join(RAIZ, "web", "criterios.js"));
const { D, motor } = iniciar(), TAB = D.criterios_sibcs, comMotor = process.argv.includes("--motor");
const fortes = (process.argv.find((a) => a.startsWith("--so=")) || "").slice(5).split(",").filter(Boolean);

function resultado(p) {
  const e = { horizonte: "B", umidade: "umido", argila_a: p.argila_a, argila_b: p.argila, transicao_abrupta: null, profundidade_solo: p.profundidade, drenagem: p.drenagem, estrutura: p.estrutura, cerosidade: p.cerosidade };
  if (!comMotor) return { entrada: e, conta: { horizonte: "B" }, perfil: motor.relacaoTextural(p.argila_a, p.argila, null), composicao: { argila: { min: 0, max: 100 } } };
  const rgb = motor.rgbDaNotacao(p.notacao), px = new Float64Array(3 * 256).map((_, i) => rgb[i % 3]);
  return motor.analisarPixels(px, Object.assign({ larg: 16, alt: 16, canais: 3, lat: p.lat, lon: p.lon, relevo: p.relevo, textura: motor.texturaDaArgila(p.argila), simulacoes: 0, k: 1, area: 1 }, e));
}
const saida = JSON.parse(require("fs").readFileSync(0, "utf8")).map((p) => {
  let r;
  try { r = resultado(p); } catch (falha) { return null; }   // cor que o app não aceita numa foto (branca ou escura demais)
  const analise = { ph: p.ph, v_pct: p.v_cima, ctc_t: p.t_cima, m_pct: p.m_cima, mo: p.mo, t_b: p.t, v_b: p.v_pct, m_b: p.m_pct };
  const o = C.observar(r, analise, null, TAB), lida = C.lerCor(motor.decompor(p.notacao)), cor = {};
  Object.keys(C.CORES).forEach((id) => { cor[id] = C.CORES[id](lida) ? 1 : 0; });
  o.matiz = p.notacao;
  const medido = (i) => i.situacao === "nao_atende" && (i.fonte === "laboratorio" || i.fonte === "campo") && (!fortes.length || fortes.includes(i.id));
  const teste = (cod) => TAB.classes[cod].itens.map((i) => C.testar(i[0], o, cor, TAB));
  const contraditas = Object.keys(TAB.classes).filter((cod) => teste(cod).some(medido));
  const s = { propria: teste(p.classe).map((i) => [i.id, i.situacao]), contraditas };
  if (comMotor) {
    s.primeira = r.classes[0].codigo;
    s.compativel = (r.classes.find((k) => !contraditas.includes(k.codigo)) || r.classes[0]).codigo;
    s.estimativas = Object.values(C.estimativas(r, analise, TAB)).map((x) => x.situacao);
  }
  return s;
});
process.stdout.write(JSON.stringify(saida));
