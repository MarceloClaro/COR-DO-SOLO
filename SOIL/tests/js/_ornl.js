/* O serviço de séries do MODIS (ORNL DAAC) simulado como ele é, conferido ao vivo em 25/12/2026: uma composição com defeito derruba
 * todo pedido cuja janela a inclui (HTTP 400, com a data no corpo), e a janela sem composição nenhuma também volta como HTTP 400.
 * Sem o parâmetro da banda, ele devolve todas ("band": "all"; conferido em 26/12/2026).
 * O gêmeo em Python está em tests/test_territorio.py (_ornl). */
const iso = (dia) => new Date(Date.UTC(Number(dia.slice(1, 5)), 0, Number(dia.slice(5)))).toISOString().slice(0, 10);
const dataModis = (d) => "A" + d.slice(0, 4) + String((Date.parse(d) - Date.UTC(Number(d.slice(0, 4)), 0, 1)) / 864e5 + 1).padStart(3, "0");

/* gravada: { subset: [{ calendar_date, data }] } com todas as composições; ruins: datas "AAAA-MM-DD" com defeito. */
function resposta(url, gravada, ruins) {
  const q = new URL(url).searchParams, ini = iso(q.get("startDate")), fim = iso(q.get("endDate")), dentro = (d) => d >= ini && d <= fim;
  const ruim = (ruins || []).filter(dentro).sort()[0], subset = gravada.subset.filter((s) => dentro(s.calendar_date));
  if (ruim) {
    return { status: 400, corpo: "MODIS Subset Creator failed processing request 'https://modisrest.ornl.gov/cgi-bin/MODIS/soapservice/modis_subset_creator.pl" +
      `?modis_date=${dataModis(ruim)}&from_dates=Get%2BSubset&lat=${q.get("latitude")}&lon=${q.get("longitude")}&band=${q.get("band") || "all"}'.` };
  }
  if (!subset.length) return { status: 400, corpo: `No data available for time period ${q.get("startDate")} to ${q.get("endDate")} for this combination.` };
  return { status: 200, corpo: Object.assign({}, gravada, { subset }) };
}

/* A função `buscar` do app sobre esse serviço, com a lista das janelas pedidas. fora(ini, fim): código HTTP da janela sem resposta. */
function buscador(gravada, ruins, fora) {
  const pedidos = [];
  function buscar(url) {
    const q = new URL(url).searchParams, ini = iso(q.get("startDate")), fim = iso(q.get("endDate"));
    pedidos.push(ini + " a " + fim);
    const codigo = fora && fora(ini, fim), r = codigo ? { status: codigo, corpo: "<title>Proxy Error</title>" } : resposta(url, gravada, ruins);
    if (r.status === 200) return Promise.resolve(r.corpo);
    return Promise.reject(Object.assign(new Error("HTTP " + r.status), { name: "HTTP" + r.status, corpo: JSON.stringify(r.corpo) }));
  }
  return { buscar, pedidos };
}

const serie = (valores) => ({ subset: Object.keys(valores).sort().map((d) => ({ calendar_date: d, data: [valores[d]] })) });

/* As respostas gravadas por banda como o serviço as devolve num pedido sem a banda; a que for nula ou de erro fica de fora. */
const todas = (porBanda) => ({ band: "all", subset: [].concat(...Object.values(porBanda).map((r) => (r && r.subset) || [])) });

module.exports = { resposta, buscador, serie, todas };
