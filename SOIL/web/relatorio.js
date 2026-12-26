/*
 * GeoMaker Solo – laudo de triagem e relatório de validação (PDF, texto e Markdown).
 *
 * O laudo é um relatório técnico no formato da ABNT NBR 10719: folha de rosto, resumo (NBR 6028), sumário
 * (NBR 6027), seções numeradas (NBR 6024), citações autor-data (NBR 10520), referências (NBR 6023) e formulário
 * de identificação. As tabelas, os quadros e os mapas seguem as normas do IBGE (título acima, fonte e notas
 * abaixo, tabela aberta nas laterais, sinais convencionais, seta do norte, escala gráfica e datum), e as classes
 * de solo, a grafia do SiBCS (Embrapa), com a granulometria em g/kg.
 *
 * Reúne tudo o que o app calcula para uma amostra: identificação e proveniência, mapa do ponto nos biomas do
 * IBGE, cor Munsell, calibrações da cor do celular, classe provável do SiBCS com a conta aberta e o acerto medido
 * (web/laudo_solo.js), incerteza por Monte Carlo, sensibilidade, composição provável, mineralogia provável, aptidão de 22 culturas e a correção do solo (calagem,
 * gessagem, NPK e micronutrientes). Com internet, entram o levantamento automático das camadas do ponto e os
 * mapas de solos, geologia, relevo, declive e vegetação (web/territorio.js). O relatório de validação documenta
 * o desempenho do app num lote com classificação de referência. A seção "Condições meteorológicas na coleta"
 * (web/meteorologia.js) traz a revisão aprovada pelo engenheiro, com lugar, período e fonte de cada item.
 * Autor: Prof. Marcelo Claro.
 */
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) {
    module.exports = fabrica(require("./motor.js"), require("./pesquisa.js"), require("./mapa.js"), require("./pdf.js"), require("./territorio.js"),
      require("./meteorologia.js"), require("./laudo_agua.js"), require("./laudo_solo.js"), require("./laudo_imovel.js"), require("./laudo_cruzamentos.js"), require("./laudo_hortalicas.js"),
      require("./laudo_memorial.js"), require("./laudo_criterios.js"));
  } else raiz.GeoRelatorio = fabrica(raiz.GeoMotor, raiz.GeoPesquisa, raiz.GeoMapa, raiz.GeoPDF, raiz.GeoTerritorio, raiz.GeoMeteo, raiz.GeoLaudoAgua, raiz.GeoLaudoSolo, raiz.GeoLaudoImovel, raiz.GeoLaudoCruzamentos, raiz.GeoLaudoHortalicas,
    raiz.GeoLaudoMemorial, raiz.GeoLaudoCriterios);
})(typeof self !== "undefined" ? self : this, function (Motor, P, Mapa, GeoPDF, Territorio, Meteo, LaudoAgua, LaudoSolo, LaudoImovel, LaudoCruzamentos, LaudoHortalicas, LaudoMemorial, LaudoCriterios) {
  "use strict";

  var MARCA = [0.604, 0.247, 0.078], TINTA = [0.13, 0.11, 0.1], CINZA = [0.42, 0.4, 0.38], CLARO = [0.96, 0.94, 0.91];
  var VERDE = [0.12, 0.54, 0.3], AMBAR = [0.75, 0.5, 0.05], VERMELHO = [0.7, 0.15, 0.12];
  var ROT_HORIZONTE = { A: "A (superficial)", B: "B (subsuperficial)" };
  var ROT_TEXTURA = { arenosa: "arenosa", media: "média", argilosa: "argilosa", muito_argilosa: "muito argilosa" };
  var COR_NIVEL = { Alta: VERDE, "Média": AMBAR, Baixa: [0.8, 0.45, 0.1], Inapta: VERMELHO };
  var COR_CONFIANCA = { alta: VERDE, moderada: AMBAR, baixa: VERMELHO };
  var URL_ONR = "https://mapa.onr.org.br";
  /* Camadas do Mapa do Registro de Imóveis (ONR) que pesam numa coleta e numa recomendação de solo:
   * [camada (fonte), o que conferir no ponto, por que importa]. Detalhes em docs/MAPA_ONR_CAMADAS.md. */
  var CAMADAS_ONR = [
    ["Sobreposições, SIGEF e SNCI (INCRA)", "Se o ponto cai em imóvel certificado e se há polígonos sobrepostos",
      "Diz de quem é a área e quem autoriza a coleta; laudo de área com sobreposição não serve de base para crédito ou regularização"],
    ["Reserva Legal e APP (CAR/SICAR)", "Se o ponto está em Reserva Legal, APP ou servidão administrativa",
      "Nessas áreas não cabe uso alternativo do solo: calagem e adubação valem só para a área de uso (Lei 12.651/2012)"],
    ["Embargos e infrações (IBAMA/ICMBio)", "Polígonos de embargo e autos de infração no imóvel",
      "Área embargada não pode ser cultivada e costuma barrar o crédito rural: não recomende plantio antes de resolver"],
    ["Desmatamento, incêndios e exploração florestal", "Supressão recente, queimadas e planos de manejo",
      "O fogo escurece o horizonte A e muda pH e matéria orgânica: a cor da superfície não representa o solo; colete no B"],
    ["Terras indígenas, quilombolas e UCs (FUNAI, INCRA, CNUC)", "Se o ponto está dentro ou no entorno",
      "A coleta exige autorização da comunidade e do órgão gestor (em UC federal, SISBIO/ICMBio)"],
    ["Sítios arqueológicos (IPHAN)", "Sítio cadastrado no ponto ou perto dele",
      "Trincheira e tradagem podem destruir patrimônio protegido (Lei 3.924/1961): afaste a coleta e avise o IPHAN"],
    ["Mineração (ANM)", "Processos minerários ativos",
      "Indica rocha ou depósito de interesse; perto de lavra pode haver aterro ou rejeito com cor e textura que não são do solo natural"],
    ["Aptidão, uso e classificação do solo (Embrapa)", "Classe do mapa de solos e aptidão agrícola no ponto",
      "Compare com a classe do app: mapas em escala pequena têm inclusões; se divergirem, descreva o perfil antes de concluir"],
    ["Imóveis da União e florestas públicas (SPU, SFB)", "Terreno da União ou floresta pública não destinada",
      "Uso e coleta dependem do órgão gestor; floresta pública não destinada não é área de cultivo"],
    ["Módulos fiscais e assentamentos (INCRA)", "Tamanho do imóvel em módulos fiscais; projeto de assentamento",
      "Enquadra pequena e média propriedade (Lei 8.629/1993), as regras de recomposição de APP e Reserva Legal e o acesso a crédito"],
    ["Faixa de fronteira (IBGE)", "Distância da fronteira (faixa de 150 km)",
      "Na faixa valem regras próprias de uso e de aquisição por estrangeiros (Lei 6.634/1979)"],
    ["Energia, transportes e logística", "Linhas de transmissão, dutos, rodovias e ferrovias",
      "Não abra trincheira sobre dutos ou cabos nem em faixa de domínio sem autorização"],
    ["Cartas topográficas do Exército (base)", "Relevo e posição na paisagem (topo, encosta, baixada)",
      "Confira a coerência com a classe: Latossolos em topos planos, Argissolos em encostas, Gleissolos em baixadas"]
  ];

  // ------------------------------------------------------------ formatos --
  function fmt(x, casas) {
    if (x === null || x === undefined || (typeof x === "number" && !isFinite(x))) return "—";
    casas = casas === undefined ? 1 : casas;
    return Number(x).toFixed(casas).replace(".", ",").replace(/^-(0(,0+)?)$/, "$1");
  }
  function milhar(x) { return fmt(x, 0).replace(/\B(?=(\d{3})+$)/g, "."); }
  function pct(x, casas) { return x === null || x === undefined ? "—" : fmt(100 * x, casas || 0) + "%"; }
  function paginasDeMatiz(m) { return fmt(m.erro_matiz_paginas_medio, 2) + (m.erro_matiz_paginas_medio >= 2 ? " páginas" : " página") + " de 2,5"; }
  function ic(par, casas) { return par && par[0] !== null ? pct(par[0], casas) + "–" + pct(par[1], casas) : "—"; }
  function munsell(n) { return n ? Motor.formatarMunsell(n) : "—"; }
  /* Matiz contínuo do motor (0 = 10R, 10 = 10YR, 20 = 10Y) na notação Munsell: 6,6 vira 6,6YR. */
  function matizMunsell(h) {
    var x = Math.round(10 * h) / 10, dezena = Math.ceil(x / 10) - 1, letra = ["YR", "Y", "GY", "G", "BG", "B", "PB", "P", "RP", "R"][((dezena % 10) + 10) % 10];
    return String(Math.round(10 * (x - 10 * dezena)) / 10).replace(".", ",") + letra;
  }
  function dataLocal(iso) {
    var d = new Date(iso), z = function (n) { return ("0" + n).slice(-2); };
    return z(d.getDate()) + "/" + z(d.getMonth() + 1) + "/" + d.getFullYear() + " " + z(d.getHours()) + ":" + z(d.getMinutes());
  }
  /* -5.18 -> 5°10'48,0" S */
  function grausMinSeg(v, pos, neg) {
    var a = Math.abs(v), g = Math.floor(a), m = Math.floor((a - g) * 60), s = (a - g - m / 60) * 3600;
    if (s >= 59.95) { s = 0; m += 1; }
    if (m >= 60) { m = 0; g += 1; }
    return g + "°" + ("0" + m).slice(-2) + "'" + (s < 10 ? "0" : "") + fmt(s, 1) + '" ' + (v < 0 ? neg : pos);
  }
  function coordenadasONR(lat, lon) {
    return { decimal: lat.toFixed(5) + ", " + lon.toFixed(5), gms: grausMinSeg(lat, "N", "S") + " · " + grausMinSeg(lon, "L", "O") };
  }
  function dataUTC(iso) { return Meteo.horaUTC(iso); }
  function rgb255(c) { return c.map(function (v) { return v / 255; }); }
  function nivelKappa(k) {
    if (k === null || k === undefined) return "—";
    return k < 0 ? "pior que o acaso" : k <= 0.2 ? "leve" : k <= 0.4 ? "razoável" : k <= 0.6 ? "moderada" : k <= 0.8 ? "substancial" : "quase perfeita";
  }
  function semAcento(s) { return String(s).normalize("NFD").replace(/[̀-ͯ]/g, ""); }

  /* Nome de arquivo seguro: laudo_P01-Bw_2026-12-11_1030.pdf */
  function nomeArquivo(tipo, amostra, iso, ext) {
    var d = new Date(iso || Date.now()), z = function (n) { return ("0" + n).slice(-2); };
    var quando = d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + "_" + z(d.getHours()) + z(d.getMinutes());
    var id = semAcento(amostra || "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    return [tipo, id, quando].filter(Boolean).join("_") + "." + ext;
  }

  // ---------------------------------------------- referências e citações --
  /* Referências no formato da ABNT NBR 6023: id → [citação no texto (NBR 10520), autoria, título em destaque, restante].
   * {versao}, {ano}, {acesso} e {projeto} são preenchidos na hora. A lista sai em ordem alfabética e só com o que o texto citou. */
  var REFS = {
    abnt10520: ["Associação Brasileira de Normas Técnicas, 2023", "ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS. ", "ABNT NBR 10520", ": informação e documentação: citações em documentos: apresentação. Rio de Janeiro: ABNT, 2023."],
    abnt10719: ["Associação Brasileira de Normas Técnicas, 2025a", "ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS. ", "ABNT NBR 10719", ": informação e documentação: relatório técnico e/ou científico: apresentação. Rio de Janeiro: ABNT, 2025a."],
    abnt6023: ["Associação Brasileira de Normas Técnicas, 2025b", "ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS. ", "ABNT NBR 6023", ": informação e documentação: referências: elaboração. Rio de Janeiro: ABNT, 2025b."],
    abnt6024: ["Associação Brasileira de Normas Técnicas, 2012a", "ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS. ", "ABNT NBR 6024", ": informação e documentação: numeração progressiva das seções de um documento: apresentação. Rio de Janeiro: ABNT, 2012a."],
    abnt6027: ["Associação Brasileira de Normas Técnicas, 2012b", "ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS. ", "ABNT NBR 6027", ": informação e documentação: sumário: apresentação. Rio de Janeiro: ABNT, 2012b."],
    ana: ["Agência Nacional de Águas e Saneamento Básico, {ano}", "AGÊNCIA NACIONAL DE ÁGUAS E SANEAMENTO BÁSICO. ", "Monitor de Secas do Brasil", ": mapas mensais e shapefiles das classes de seca. Brasília, DF: ANA, {ano}. Disponível em: https://monitordesecas.ana.gov.br. Acesso em: {acesso}."],
    abnt6028: ["Associação Brasileira de Normas Técnicas, 2021", "ASSOCIAÇÃO BRASILEIRA DE NORMAS TÉCNICAS. ", "ABNT NBR 6028", ": informação e documentação: resumo, resenha e recensão: apresentação. Rio de Janeiro: ABNT, 2021."],
    ana_bho: ["Agência Nacional de Águas, 2018", "AGÊNCIA NACIONAL DE ÁGUAS (Brasil). ", "Base Hidrográfica Ottocodificada Multiescalas 2017 5k (BHO 2017 5k)",
      ". Versão 01.05. Brasília, DF: ANA, 2018. Serviço do SNIRH. Disponível em: https://www.snirh.gov.br/arcgis/rest/services/SPR. Acesso em: {acesso}."],
    angelopoulos: ["Angelopoulos; Bates, 2023", "ANGELOPOULOS, A. N.; BATES, S. Conformal prediction: a gentle introduction. ", "Foundations and Trends in Machine Learning", ", Hanover, v. 16, n. 4, p. 494-591, 2023."],
    anm: ["Agência Nacional de Mineração, {ano}", "AGÊNCIA NACIONAL DE MINERAÇÃO. ", "SIGMINE", ": sistema de informações geográficas da mineração. Brasília, DF: ANM, {ano}. Reúne também camadas de FUNAI, INCRA, ICMBio, IPHAN e CECAV. Disponível em: https://geo.anm.gov.br. Acesso em: {acesso}."],
    brasil1961: ["Brasil, 1961", "BRASIL. ", "Lei nº 3.924, de 26 de julho de 1961", ". Dispõe sobre os monumentos arqueológicos e pré-históricos. Brasília, DF: Presidência da República, 1961. Disponível em: https://www.planalto.gov.br/ccivil_03/leis/1950-1969/l3924.htm. Acesso em: {acesso}."],
    brasil1979: ["Brasil, 1979", "BRASIL. ", "Lei nº 6.634, de 2 de maio de 1979", ". Dispõe sobre a faixa de fronteira. Brasília, DF: Presidência da República, 1979. Disponível em: https://www.planalto.gov.br/ccivil_03/leis/l6634.htm. Acesso em: {acesso}."],
    brasil1993: ["Brasil, 1993", "BRASIL. ", "Lei nº 8.629, de 25 de fevereiro de 1993", ". Dispõe sobre a regulamentação dos dispositivos constitucionais relativos à reforma agrária. Brasília, DF: Presidência da República, 1993. Disponível em: https://www.planalto.gov.br/ccivil_03/leis/l8629.htm. Acesso em: {acesso}."],
    brasil2012: ["Brasil, 2012", "BRASIL. ", "Lei nº 12.651, de 25 de maio de 2012", ". Dispõe sobre a proteção da vegetação nativa. Brasília, DF: Presidência da República, 2012. Disponível em: https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2012/lei/l12651.htm. Acesso em: {acesso}."],
    brus: ["Brus; Kempen; Heuvelink, 2011", "BRUS, D. J.; KEMPEN, B.; HEUVELINK, G. B. M. Sampling for validation of digital soil maps. ", "European Journal of Soil Science", ", Oxford, v. 62, n. 3, p. 394-407, 2011."],
    claro: ["Claro, {ano}", "CLARO, M. ", "GeoMaker Solo", ": triagem de solos por imagem segundo os critérios de cor do SiBCS. Versão {versao}. GeoMaker, {ano}. Aplicativo para Android. Disponível em: {projeto}. Acesso em: {acesso}."],
    clevers: ["Clevers, 1989", "CLEVERS, J. G. P. W. The application of a weighted infrared-red vegetation index for estimating leaf area index by " +
      "correcting for soil moisture. ", "Remote Sensing of Environment", ", New York, v. 29, n. 1, p. 25-37, 1989."],
    cohen: ["Cohen, 1960", "COHEN, J. A coefficient of agreement for nominal scales. ", "Educational and Psychological Measurement", ", Durham, v. 20, n. 1, p. 37-46, 1960."],
    didan: ["Didan, 2021", "DIDAN, K. ", "MYD13Q1 MODIS/Aqua vegetation indices 16-day L3 global 250 m SIN grid V061", ". Sioux Falls: NASA EOSDIS Land Processes DAAC, 2021."],
    didan_terra: ["Didan, 2021", "DIDAN, K. ", "MOD13Q1 MODIS/Terra vegetation indices 16-day L3 global 250 m SIN grid V061", ". Sioux Falls: NASA EOSDIS Land Processes DAAC, 2021."],
    emag2v3: ["Meyer; Saltus; Chulliat, 2017", "MEYER, B.; SALTUS, R.; CHULLIAT, A. ", "EMAG2v3",
      ": Earth Magnetic Anomaly Grid (2-arc-minute resolution). Version 3. Boulder: NOAA National Centers for Environmental Information, 2017. " +
      "DOI: 10.7289/V5H70CVX."],
    guo: ["Guo et al., 2017", "GUO, C. et al. On calibration of modern neural networks. In: INTERNATIONAL CONFERENCE ON MACHINE LEARNING, 34., 2017, Sydney. ", "Proceedings", " [...]. PMLR, 2017. p. 1321-1330."],
    horn: ["Horn, 1981", "HORN, B. K. P. Hill shading and the reflectance map. ", "Proceedings of the IEEE", ", New York, v. 69, n. 1, p. 14-47, 1981."],
    huete1988: ["Huete, 1988", "HUETE, A. R. A soil-adjusted vegetation index (SAVI). ", "Remote Sensing of Environment", ", New York, v. 25, n. 3, p. 295-309, 1988."],
    huete2002: ["Huete et al., 2002", "HUETE, A. et al. Overview of the radiometric and biophysical performance of the MODIS vegetation indices. ",
      "Remote Sensing of Environment", ", New York, v. 83, n. 1-2, p. 195-213, 2002."],
    ibama: ["IBAMA, {ano}", "IBAMA. ", "PAMGIA", ": plataforma de análise e monitoramento geoespacial da informação ambiental. Brasília, DF: IBAMA, {ano}. Disponível em: https://pamgia.ibama.gov.br. Acesso em: {acesso}."],
    igrf14: ["International Association of Geomagnetism and Aeronomy, 2024", "INTERNATIONAL ASSOCIATION OF GEOMAGNETISM AND AERONOMY. Working Group V-MOD. ",
      "International Geomagnetic Reference Field", ": 14th generation (IGRF-14). [S. l.]: IAGA, 2024. DOI: 10.5281/zenodo.14012302."],
    inmet: ["INMET, {ano}", "INMET. ", "Avisos meteorológicos (CAP 1.2), dados das estações meteorológicas automáticas e dados históricos anuais", ". Brasília, DF: Instituto Nacional de Meteorologia, {ano}. Disponível em: https://portal.inmet.gov.br. Acesso em: {acesso}."],
    inpe: ["INPE, {ano}", "INPE. ", "Imagens do satélite GOES-19: canal 13 (10,3 µm) realçado, América do Sul", ". Cachoeira Paulista: CPTEC/INPE, {ano}. Disponível em: https://satelite.cptec.inpe.br. Acesso em: {acesso}."],
    ibge1993: ["IBGE, 1993", "IBGE. ", "Normas de apresentação tabular", ". 3. ed. Rio de Janeiro: IBGE, 1993."],
    ibge2004: ["IBGE, 2004", "IBGE. ", "Mapa de biomas do Brasil", ": primeira aproximação. Rio de Janeiro: IBGE, 2004. 1 mapa. Escala 1:5.000.000."],
    ibge2015: ["IBGE, 2015", "IBGE. ", "Manual técnico de pedologia", ". 3. ed. Rio de Janeiro: IBGE, 2015. (Manuais técnicos em geociências, n. 4)."],
    ibgebdia: ["IBGE, {ano}", "IBGE. ", "Banco de dados e informações ambientais (BDiA)", ": pedologia, geologia, geomorfologia e vegetação. Rio de Janeiro: IBGE, {ano}. Escala 1:250.000. Disponível em: https://bdiaweb.ibge.gov.br. Acesso em: {acesso}."],
    ipcc: ["IPCC, 2006", "IPCC. ", "2006 IPCC guidelines for national greenhouse gas inventories", ": v. 4: agriculture, forestry and other land use. Hayama: IGES, 2006."],
    ker: ["Ker et al., 2012", "KER, J. C. et al. (ed.). ", "Pedologia", ": fundamentos. Viçosa, MG: SBCS, 2012."],
    key: ["Key; Benson, 2006", "KEY, C. H.; BENSON, N. C. Landscape assessment (LA). In: LUTES, D. C. et al. ", "FIREMON",
      ": fire effects monitoring and inventory system. Fort Collins: USDA Forest Service, 2006. (General Technical Report RMRS-GTR-164-CD)."],
    landis: ["Landis; Koch, 1977", "LANDIS, J. R.; KOCH, G. G. The measurement of observer agreement for categorical data. ", "Biometrics", ", Washington, v. 33, n. 1, p. 159-174, 1977."],
    melo: ["Melo; Alleoni, 2009", "MELO, V. F.; ALLEONI, L. R. F. (ed.). ", "Química e mineralogia do solo", ". Viçosa, MG: SBCS, 2009. 2 v."],
    meyer2017: ["Meyer; Chulliat; Saltus, 2017", "MEYER, B.; CHULLIAT, A.; SALTUS, R. Derivation and error analysis of the Earth Magnetic Anomaly Grid " +
      "at 2 arc min resolution version 3 (EMAG2v3). ", "Geochemistry, Geophysics, Geosystems", ", Washington, v. 18, n. 12, 2017. DOI: 10.1002/2017GC007280."],
    munsell: ["Munsell Color, 2009", "MUNSELL COLOR. ", "Munsell soil color charts", ". Grand Rapids: Munsell Color, 2009."],
    newhall: ["Newhall; Nickerson; Judd, 1943", "NEWHALL, S. M.; NICKERSON, D.; JUDD, D. B. Final report of the O.S.A. subcommittee on the spacing of the Munsell colors. ", "Journal of the Optical Society of America", ", v. 33, n. 7, p. 385-418, 1943."],
    nasa_power: ["NASA, {ano}", "NASA. ", "POWER: Prediction Of Worldwide Energy Resources", ": dados horários, diários e mensais por ponto (comunidade AG), das reanálises MERRA-2 e GEOS-IT, com a precipitação corrigida (PRECTOTCORR). Hampton: NASA Langley Research Center, {ano}. Disponível em: https://power.larc.nasa.gov. Acesso em: {acesso}."],
    noaa: ["NOAA, {ano}", "NOAA. ", "GOES-R Series ABI L2+ Cloud and Moisture Imagery (CMIP), GOES-19, banda 13", ". Silver Spring: NOAA Open Data Dissemination, {ano}. Disponível em: https://registry.opendata.aws/noaa-goes. Acesso em: {acesso}."],
    onr: ["ONR, {ano}", "ONR. ", "Mapa do registro de imóveis do Brasil", ". Operador Nacional do Sistema de Registro Eletrônico de Imóveis, {ano}. Disponível em: https://mapa.onr.org.br. Acesso em: {acesso}."],
    ornl: ["ORNL DAAC, 2018", "ORNL DAAC. ", "MODIS and VIIRS land products global subsetting and visualization tool",
      ". Oak Ridge: ORNL DAAC, 2018. DOI: 10.3334/ORNLDAAC/1379."],
    poggio: ["Poggio et al., 2021", "POGGIO, L. et al. SoilGrids 2.0: producing soil information for the globe with quantified spatial uncertainty. ", "SOIL", ", Göttingen, v. 7, n. 1, p. 217-240, 2021."],
    qi: ["Qi et al., 1994", "QI, J. et al. A modified soil adjusted vegetation index. ", "Remote Sensing of Environment", ", New York, v. 48, n. 2, p. 119-126, 1994."],
    raij: ["Raij et al., 1997", "RAIJ, B. van et al. (ed.). ", "Recomendações de adubação e calagem para o Estado de São Paulo", ". 2. ed. rev. e atual. Campinas: Instituto Agronômico, 1997. (Boletim técnico, 100)."],
    rossiter: ["Rossiter; Zeng; Zhang, 2017", "ROSSITER, D. G.; ZENG, R.; ZHANG, G.-L. Accounting for taxonomic distance in accuracy assessment of soil class predictions. ", "Geoderma", ", Amsterdam, v. 292, p. 118-127, 2017."],
    rouse: ["Rouse et al., 1974", "ROUSE, J. W. et al. Monitoring vegetation systems in the Great Plains with ERTS. In: EARTH RESOURCES TECHNOLOGY " +
      "SATELLITE-1 SYMPOSIUM, 3., 1973, Washington. ", "Proceedings", " [...]. Washington, DC: NASA, 1974. p. 309-317. (NASA SP-351)."],
    running: ["Running; Zhao, 2021", "RUNNING, S. W.; ZHAO, M. ", "MYD17A3HGF MODIS/Aqua net primary production gap-filled yearly L4 global 500 m SIN grid V061", ". Sioux Falls: NASA EOSDIS Land Processes DAAC, 2021."],
    running_terra: ["Running; Zhao, 2021", "RUNNING, S. W.; ZHAO, M. ", "MOD17A3HGF MODIS/Terra net primary production gap-filled yearly L4 global 500 m SIN grid V061", ". Sioux Falls: NASA EOSDIS Land Processes DAAC, 2021."],
    santos2015: ["Santos et al., 2015", "SANTOS, R. D. dos et al. ", "Manual de descrição e coleta de solo no campo", ". 7. ed. rev. e ampl. Viçosa, MG: SBCS, 2015."],
    santos2025: ["Santos et al., 2025", "SANTOS, H. G. dos et al. ", "Sistema brasileiro de classificação de solos", ". 6. ed. rev. e ampl. Brasília, DF: Embrapa, 2025. Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/handle/doc/1176834. Acesso em: {acesso}."],
    sfb: ["Serviço Florestal Brasileiro, {ano}", "SERVIÇO FLORESTAL BRASILEIRO. ", "Sistema Nacional de Cadastro Ambiental Rural (SICAR)", ". Brasília, DF: SFB, {ano}. Disponível em: https://www.car.gov.br. Acesso em: {acesso}."],
    sharma: ["Sharma; Wu; Dalal, 2005", "SHARMA, G.; WU, W.; DALAL, E. N. The CIEDE2000 color-difference formula: implementation notes, supplementary test data, and mathematical observations. ", "Color Research & Application", ", Hoboken, v. 30, n. 1, p. 21-30, 2005."],
    sousa: ["Sousa; Lobato, 2004", "SOUSA, D. M. G. de; LOBATO, E. (ed.). ", "Cerrado", ": correção do solo e adubação. 2. ed. Brasília, DF: Embrapa Informação Tecnológica, 2004."],
    strahler: ["Strahler, 1957", "STRAHLER, A. N. Quantitative analysis of watershed geomorphology. ", "Transactions, American Geophysical Union",
      ", Washington, v. 38, n. 6, p. 913-920, 1957."],
    teixeira: ["Teixeira et al., 2017", "TEIXEIRA, P. C. et al. (ed.). ", "Manual de métodos de análise de solo", ". 3. ed. rev. e ampl. Brasília, DF: Embrapa, 2017."],
    terrain: ["Terrain [...], {ano}", "", "TERRAIN tiles", ". Mapzen; Amazon Web Services, {ano}. Modelo digital de elevação a partir do SRTM e de outras fontes. Disponível em: https://registry.opendata.aws/terrain-tiles. Acesso em: {acesso}."],
    torrent: ["Torrent et al., 1983", "TORRENT, J. et al. Quantitative relationships between soil color and hematite content. ", "Soil Science", ", Baltimore, v. 136, n. 6, p. 354-358, 1983."],
    weiss: ["Weiss, 2001", "WEISS, A. Topographic position and landforms analysis. In: ESRI USER CONFERENCE, 21., 2001, San Diego. ", "Pôster", " [...]. San Diego: ESRI, 2001."],
    wilson: ["Wilson, 1927", "WILSON, E. B. Probable inference, the law of succession, and statistical inference. ", "Journal of the American Statistical Association", ", v. 22, n. 158, p. 209-212, 1927."],
    // classificação medida em perfis reais e cor do celular (1.8.0; docs/CLASSIFICACAO_ESPEC.md e docs/CALIBRACAO_ESPEC.md)
    bdsolos: ["Embrapa Solos, 2026", "EMBRAPA SOLOS. ", "Dados morfológicos e analíticos de solos do Brasil", ". Versão 2. Brasília, DF: Redape, 2026. Base de dados. DOI: 10.48432/DDBVFO."],
    bvdm: ["Bundesverband Druck und Medien, 2018", "BUNDESVERBAND DRUCK UND MEDIEN. ", "MediaStandard Print 2018", ": technical guidelines for data, proof and production run printing. Berlin: bvdm, 2018. Disponível em: https://printplanet.com/attachments/bvdm_mediastandard_print_2018-pdf.288327/. Acesso em: {acesso}."],
    cie2018: ["Commission Internationale de l'Éclairage, 2018", "COMMISSION INTERNATIONALE DE L'ÉCLAIRAGE. ", "CIE 015:2018", ": colorimetry. 4th ed. Vienna: CIE, 2018. DOI: 10.25039/TR.015.2018."],
    fan2017: ["Fan et al., 2017", "FAN, Z. et al. Measurement of soil color: a comparison between smartphone camera and the Munsell color charts. ", "Soil Science Society of America Journal", ", v. 81, n. 5, p. 1139-1146, 2017. DOI: 10.2136/sssaj2017.01.0009."],
    gomez2013: ["Gómez-Robledo et al., 2013", "GÓMEZ-ROBLEDO, L. et al. Using the mobile phone as Munsell soil-colour sensor: an experiment under controlled illumination conditions. ", "Computers and Electronics in Agriculture", ", v. 99, p. 200-208, 2013. DOI: 10.1016/j.compag.2013.10.002."],
    iec1999: ["International Electrotechnical Commission, 1999", "INTERNATIONAL ELECTROTECHNICAL COMMISSION. ", "IEC 61966-2-1", ": multimedia systems and equipment: colour measurement and management: part 2-1: colour management: default RGB colour space: sRGB. Geneva: IEC, 1999."],
    li2025: ["Li et al., 2025", "LI, S. et al. Using a reference color plate to correct smartphone-derived soil color measurements with different smartphones under different lighting conditions. ", "Soil Systems", ", Basel, v. 9, n. 3, art. 93, 2025. DOI: 10.3390/soilsystems9030093."],
    nodi2023: ["Nodi et al., 2023", "NODI, S. S. et al. Determination of Munsell soil colour using smartphones. ", "Sensors", ", Basel, v. 23, n. 6, art. 3181, 2023. DOI: 10.3390/s23063181."],
    zaidi2013: ["Zaidi et al., 2013", "ZAIDI, N. A. et al. Alleviating naive Bayes attribute independence assumption by attribute weighting. ", "Journal of Machine Learning Research", ", v. 14, p. 1947-1988, 2013."],
    friedman2001: ["Friedman, 2001", "FRIEDMAN, J. H. Greedy function approximation: a gradient boosting machine. ", "The Annals of Statistics", ", v. 29, n. 5, p. 1189-1232, 2001. DOI: 10.1214/aos/1013203451."],
    genest1986: ["Genest; Zidek, 1986", "GENEST, C.; ZIDEK, J. V. Combining probability distributions: a critique and an annotated bibliography. ", "Statistical Science", ", v. 1, n. 1, p. 114-135, 1986. DOI: 10.1214/ss/1177013825."],
    pedregosa2011: ["Pedregosa et al., 2011", "PEDREGOSA, F. et al. Scikit-learn: machine learning in Python. ", "Journal of Machine Learning Research", ", v. 12, p. 2825-2830, 2011."],
    // água no solo, irrigação e salinidade (1.8.0; docs/AGUA_SOLO_FONTES.md)
    ana_atlas: ["Agência Nacional de Águas e Saneamento Básico, 2021", "AGÊNCIA NACIONAL DE ÁGUAS E SANEAMENTO BÁSICO. ", "Atlas irrigação", ": uso da água na agricultura irrigada. 2. ed. Brasília, DF: ANA, 2021."],
    bosilovich2016: ["Bosilovich; Lucchesi; Suarez, 2016", "BOSILOVICH, M. G.; LUCCHESI, R.; SUAREZ, M. ", "MERRA-2", ": file specification. Greenbelt: NASA Goddard Space Flight Center, 2016. (GMAO Office Note, n. 9, version 1.1). Disponível em: https://gmao.gsfc.nasa.gov/pubs/docs/Bosilovich785.pdf. Acesso em: {acesso}."],
    fao29: ["Ayers; Westcot, 1985", "AYERS, R. S.; WESTCOT, D. W. ", "Water quality for agriculture", ". Rome: FAO, 1985. (FAO Irrigation and Drainage Paper, 29 Rev. 1). Disponível em: https://www.fao.org/4/t0234e/t0234e00.htm. Acesso em: {acesso}."],
    fao56: ["Allen et al., 1998", "ALLEN, R. G. et al. ", "Crop evapotranspiration", ": guidelines for computing crop water requirements. Rome: FAO, 1998. (FAO Irrigation and Drainage Paper, 56). Disponível em: https://www.fao.org/4/x0490e/x0490e00.htm. Acesso em: {acesso}."],
    embrapa_acai: ["Brasil et al., 2025", "BRASIL, E. C. et al. (ed.). ", "Cultivo do açaizeiro em terra firme", ". Brasília, DF: Embrapa, 2025. Cap. 10 e 11. Disponível em: http://www.infoteca.cnptia.embrapa.br/infoteca/handle/doc/1180695. Acesso em: {acesso}."],
    ibge_semiarido: ["IBGE, 2025", "IBGE. ", "Semiárido brasileiro", ": delimitação da SUDENE no Quadro Geográfico de Referência 2025 (camada CGMAT:qg_2025_080_semiarido, 1.477 municípios). Rio de Janeiro: IBGE, 2025. Disponível em: https://geoservicos.ibge.gov.br/geoserver/ows. Acesso em: {acesso}."],
    inglese2017: ["Inglese et al., 2017", "INGLESE, P. et al. (ed.). ", "Crop ecology, cultivation and uses of cactus pear", ". Rome: FAO; ICARDA, 2017. Disponível em: https://openknowledge.fao.org/server/api/core/bitstreams/c7920e28-b849-40ae-b091-4d40d295a8e9/content. Acesso em: {acesso}."],
    mapa2022: ["Brasil, 2022", "BRASIL. Ministério da Agricultura, Pecuária e Abastecimento. Secretaria de Política Agrícola. ", "Instrução Normativa SPA/MAPA nº 1, de 21 de junho de 2022", ". [Água disponível (AD) dos solos no Zoneamento Agrícola de Risco Climático]. Com a redação da Instrução Normativa SPA/MAPA nº 2, de 5 de agosto de 2022. Brasília, DF: MAPA, 2022. Versão consolidada. Disponível em: https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-risco-climatico/documentos/InstruoNormativa_n_1_de_21_de_junho_de2022_V2.pdf. Acesso em: {acesso}."],
    miranda2003: ["Miranda et al., 2003", "MIRANDA, F. R. de et al. ", "Distribuição das raízes do coqueiro-anão verde para o manejo da irrigação e a aplicação de fertilizantes", ". Fortaleza: Embrapa Agroindústria Tropical, 2003. 5 p. (Circular técnica, 16). Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/425643/1/Ci016.pdf. Acesso em: {acesso}."],
    miranda2013: ["Miranda; Gondim; Oliveira, 2013", "MIRANDA, F. R. de; GONDIM, R. S.; OLIVEIRA, V. H. de. ", "Irrigação em cajueiro-anão-precoce", ". 2. ed. rev. e ampl. Fortaleza: Embrapa Agroindústria Tropical, 2013. (Documentos, 16). Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/981663/1/DOC13006.pdf. Acesso em: {acesso}."],
    pereira2025: ["Pereira et al., 2025", "PEREIRA, L. S. et al. ", "Crop evapotranspiration", ": guidelines for computing crop water requirements. 2. ed. rev. Rome: FAO, 2025. (FAO Irrigation and Drainage Paper, 56 Rev. 1). DOI: 10.4060/cd6621en."],
    raes2026: ["Raes et al., 2026", "RAES, D. et al. ", "AquaCrop version 7.3", ": reference manual. Rome: FAO, 2026. Cap. 2 e 3. Disponível em: https://www.fao.org/docs/devbuildingforwardbetterlibraries/default-document-library/chapter3aquacropv73.pdf. Acesso em: {acesso}."],
    rosa2023: ["Rosa; Souza; Santos, 2023", "ROSA, S. L. K.; SOUZA, J. L. M. de; SANTOS, A. A. dos. Data from NASA Power and surface weather stations under different climates on reference evapotranspiration estimation. ", "Pesquisa Agropecuária Brasileira", ", Brasília, DF, v. 58, e03261, 2023. DOI: 10.1590/S1678-3921.pab2023.v58.03261."],
    slater2006: ["Slater et al., 2006", "SLATER, J. A. et al. The SRTM data “finishing” process and products. ", "Photogrammetric Engineering & Remote Sensing", ", Bethesda, v. 72, n. 3, p. 237-247, 2006."],
    spearman1904: ["Spearman, 1904", "SPEARMAN, C. The proof and measurement of association between two things. ", "The American Journal of Psychology", ", v. 15, n. 1, p. 72-101, 1904."],
    sudene2021: ["SUDENE, 2021", "SUDENE. Conselho Deliberativo. ", "Resolução CONDEL/SUDENE nº 150, de 13 de dezembro de 2021", ". Aprova a Proposição n. 151/2021, que trata do Relatório Técnico que apresenta os resultados da revisão da delimitação do Semiárido 2021, inclusive os critérios técnicos e científicos, a relação de municípios habilitados, e da regra de transição para municípios excluídos. Diário Oficial da União: seção 1, Brasília, DF, n. 246, p. 52, 30 dez. 2021. Disponível em: https://www.in.gov.br/en/web/dou/-/resolucao-condel/sudene-n-150-de-13-de-dezembro-de-2021-370970623. Acesso em: {acesso}."],
    usda2017: ["Soil Science Division Staff, 2017", "SOIL SCIENCE DIVISION STAFF. ", "Soil survey manual", ". Washington, DC: USDA, 2017. (Agriculture Handbook, 18). Cap. 3. Disponível em: https://www.nrcs.usda.gov/sites/default/files/2022-09/SSM-ch3.pdf. Acesso em: {acesso}."],
    zarc: ["Brasil, 2026", "BRASIL. Ministério da Agricultura e Pecuária. Secretaria de Política Agrícola. ", "Zoneamento Agrícola de Risco Climático", ": portarias. Brasília, DF: MAPA, 2026. Disponível em: https://www.gov.br/agricultura/pt-br/assuntos/riscos-seguro/programa-nacional-de-zoneamento-agricola-de-risco-climatico/portarias. Acesso em: {acesso}."]
  };
  /* Imóvel, mapa síntese e divisão da área por melhor uso (docs/IMOVEL_USO_ESPEC.md). */
  Object.assign(REFS, {
    chamberlain2007: ["Chamberlain; Duquette, 2007", "CHAMBERLAIN, R. G.; DUQUETTE, W. H. ", "Some algorithms for polygons on a sphere",
      ". Pasadena, CA: Jet Propulsion Laboratory, 2007. Disponível em: https://ntrs.nasa.gov/citations/20210005701. Acesso em: {acesso}."],
    embrapa_amostragem: ["Brasil; Cravo; Veloso, 2020", "BRASIL, E. C.; CRAVO, M. da S.; VELOSO, C. A. C. Amostragem do solo. In: BRASIL, E. C.; CRAVO, M. da S.; VIEGAS, I. de J. M. (ed.). ",
      "Recomendações de calagem e adubação para o estado do Pará", ". 2. ed. rev. e atual. Brasília, DF: Embrapa, 2020. Pt. 1, cap. 2, p. 47-54. Disponível em: " +
      "https://www.infoteca.cnptia.embrapa.br/infoteca/handle/doc/1127235. Acesso em: {acesso}."],
    incra_sigef: ["INCRA, {ano}", "INSTITUTO NACIONAL DE COLONIZAÇÃO E REFORMA AGRÁRIA. ", "Sistema de Gestão Fundiária (SIGEF)",
      ". Brasília, DF: INCRA, {ano}. Parcelas certificadas, pelo serviço geográfico do INCRA. Disponível em: https://sigef.incra.gov.br. Acesso em: {acesso}."],
    lepsch2015: ["Lepsch et al., 2015", "LEPSCH, I. F. et al. (ed.). ", "Manual para levantamento utilitário e classificação de terras no sistema de capacidade de uso",
      ". Viçosa, MG: Sociedade Brasileira de Ciência do Solo, 2015. 170 p."],
    snyder1987: ["Snyder, 1987", "SNYDER, J. P. ", "Map projections", ": a working manual. Washington, DC: U.S. Government Printing Office, 1987. (U.S. Geological Survey Professional Paper, 1395). DOI 10.3133/pp1395."]
  });
  // análise integrada do solo (docs/CRUZAMENTOS_ESPEC.md)
  Object.assign(REFS, {
    brouwer1985: ["Brouwer et al., 1985", "BROUWER, C.; PRINS, K.; KAY, M.; HEIBLOEM, M. ", "Irrigation water management", ": irrigation methods. Rome: FAO, 1985. (Training manual, 5). Disponível em: https://www.fao.org/3/s8684e/s8684e08.htm. Acesso em: {acesso}."],
    fao1996: ["FAO, 1996", "FAO. ", "Agro-ecological zoning", ": guidelines. Rome: FAO, 1996. (FAO Soils Bulletin, 73). Disponível em: https://www.fao.org/4/W2962e/w2962e-03.htm. Acesso em: {acesso}."],
    fontana2021: ["Fontana et al., 2021", "FONTANA, A.; PEREIRA, M. G.; SANTOS, J. J. S. dos; DONAGEMMA, G. K.; SANTOS, O. A. Q. dos. Capacidade de adsorção de fósforo em solos de textura arenosa com fertilidade construída. ",
      "Revista Agrogeoambiental", ", Pouso Alegre, v. 13, n. 3, p. 606-614, 2021. DOI: 10.18406/2316-1817v13n320211639."],
    ibge2012: ["IBGE, 2012", "IBGE. ", "Manual técnico da vegetação brasileira", ". 2. ed. rev. e ampl. Rio de Janeiro: IBGE, 2012. (Manuais técnicos em geociências, 1)."],
    lima2023: ["Lima et al., 2023", "LIMA, E. de P.; XAVIER, J. P. de S.; BARROS, A. H. C.; SILVA, B. B. da. ", "Erosividade da chuva do Brasil",
      ". Rio de Janeiro: Embrapa Solos, 2023. (Boletim de pesquisa e desenvolvimento, 286). Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/1159615/1/CNPS-BPD-286-2023.pdf. Acesso em: {acesso}."],
    lombardi1992: ["Lombardi Neto; Moldenhauer, 1992", "LOMBARDI NETO, F.; MOLDENHAUER, W. C. Erosividade da chuva: sua distribuição e relação com as perdas de solo em Campinas (SP). ", "Bragantia",
      ", Campinas, v. 51, n. 2, p. 189-196, 1992. DOI: 10.1590/S0006-87051992000200009."],
    nrcs2018: ["USDA, 2018", "USDA. Natural Resources Conservation Service. ", "Field indicators of hydric soils in the United States", ": a guide for identifying and delineating hydric soils: version 8.2. Washington, DC: USDA, 2018. Disponível em: https://www.nrcs.usda.gov/sites/default/files/2022-09/Field_Indicators_of_Hydric_Soils.pdf. Acesso em: {acesso}."],
    oliver1980: ["Oliver, 1980", "OLIVER, J. E. Monthly precipitation distribution: a comparative index. ", "The Professional Geographer", ", v. 32, n. 3, p. 300-309, 1980. DOI: 10.1111/j.0033-0124.1980.00300.x."],
    ramalho1995: ["Ramalho Filho; Beek, 1995", "RAMALHO FILHO, A.; BEEK, K. J. ", "Sistema de avaliação da aptidão agrícola das terras", ". 3. ed. rev. Rio de Janeiro: Embrapa-CNPS, 1995. 65 p. Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/handle/doc/330132. Acesso em: {acesso}."],
    rhoades1992: ["Rhoades; Kandiah; Mashali, 1992", "RHOADES, J. D.; KANDIAH, A.; MASHALI, A. M. ", "The use of saline waters for crop production", ". Rome: FAO, 1992. (FAO Irrigation and Drainage Paper, 48). Disponível em: https://www.fao.org/4/t0667e/t0667e05.htm. Acesso em: {acesso}."],
    sousa2005: ["Sousa; Lobato; Rein, 2005", "SOUSA, D. M. G. de; LOBATO, E.; REIN, T. A. ", "Uso de gesso agrícola nos solos do Cerrado", ". Planaltina, DF: Embrapa Cerrados, 2005. (Circular técnica, 32). Disponível em: https://www.infoteca.cnptia.embrapa.br/bitstream/doc/568533/1/cirtec32.pdf. Acesso em: {acesso}."],
    sousa2016: ["Sousa et al., 2016", "SOUSA, D. M. G. de; NUNES, R. de S.; REIN, T. A.; SANTOS JÚNIOR, J. de D. G. dos. ", "Manejo da adubação fosfatada para culturas anuais no Cerrado", ". Planaltina, DF: Embrapa Cerrados, 2016. (Circular técnica, 33). Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/1061419/1/CT33.pdf. Acesso em: {acesso}."],
    thornthwaite1955: ["Thornthwaite; Mather, 1955", "THORNTHWAITE, C. W.; MATHER, J. R. ", "The water balance", ". Centerton: Drexel Institute of Technology, Laboratory of Climatology, 1955. (Publications in Climatology, v. 8, n. 1)."]
  });
  // hortaliças (docs/HORTALICAS_ESPEC.md)
  Object.assign(REFS, {
    brasil2009: ["Brasil, 2009", "BRASIL. ", "Lei nº 11.947, de 16 de junho de 2009", ". Dispõe sobre o atendimento da alimentação escolar e do Programa Dinheiro Direto na Escola aos alunos da educação básica. Brasília, DF: Presidência da República, 2009. Disponível em: https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2009/lei/l11947.htm. Acesso em: {acesso}."],
    brasil2025: ["Brasil, 2025", "BRASIL. ", "Lei nº 15.226, de 30 de setembro de 2025", ". Altera a Lei nº 11.947, de 16 de junho de 2009, para dispor sobre o prazo de validade dos gêneros alimentícios adquiridos no âmbito do PNAE e para estabelecer em 45% o percentual mínimo para aquisição de gêneros alimentícios diretamente da agricultura familiar. Brasília, DF: Presidência da República, 2025. Disponível em: https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15226.htm. Acesso em: {acesso}."],
    clemente2015: ["Clemente, 2015", "CLEMENTE, F. M. V. T. (ed.). ", "Produção de hortaliças para agricultura familiar", ". Brasília, DF: Embrapa, 2015. 108 p. Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/1020866/1/Producao-de-Hortalicas-para-a-Agricultura-Familiar.pdf. Acesso em: {acesso}."],
    costa2008: ["Costa; Ferreira; Araújo, 2008", "COSTA, M. C. G.; FERREIRA, G. B.; ARAÚJO, A. M. de. ", "Apostila do Curso de Interpretação de Análises de Solo e Recomendação de Calagem e Adubação no Estado de Roraima", ". Boa Vista: Embrapa Roraima, 2008. 82 p. (Documentos, 8). Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/695393/1/doc082008soloapostilamiriam.pdf. Acesso em: {acesso}."],
    ecocrop: ["FAO, 2015", "FAO. ", "ECOCROP", ": database of crop constraints and characteristics. Rome: FAO, 2015. Última versão da base. Disponível em: https://www.fao.org/geospatial/data-and-tools/data-portals/ecocrop/en. Acesso em: {acesso}."],
    gondim2010: ["Gondim, 2010", "GONDIM, A. (ed.). ", "Catálogo brasileiro de hortaliças", ": saiba como plantar e aproveitar 50 das espécies mais comercializadas no País. Brasília, DF: Embrapa Hortaliças; Sebrae, 2010. Disponível em: https://www.infoteca.cnptia.embrapa.br/bitstream/doc/887213/1/Catalogohortalicas.pdf. Acesso em: {acesso}."],
    jorge2016: ["Jorge et al., 2016", "JORGE, M. H. A.; MELO, R. A. de C. e; RESENDE, F. V.; MADEIRA, N. R.; REYES, C. P.; COSTA, E. ", "Implantação e condução de uma horta de médio porte", ". Brasília, DF: Embrapa Hortaliças, 2016. (Circular técnica, 155). Disponível em: https://www.infoteca.cnptia.embrapa.br/infoteca/bitstream/doc/1063739/1/CT155FINAL.pdf. Acesso em: {acesso}."],
    lepage2017: ["Le Page et al., 2017", "LE PAGE, Y.; VASCONCELOS, M.; PALMINHA, A.; MELO, I. Q.; PEREIRA, J. M. C. An operational approach to high resolution agro-ecological zoning in West-Africa. ", "PLOS ONE", ", v. 12, n. 9, e0183737, 2017. DOI: 10.1371/journal.pone.0183737."],
    puiatti2019: ["Puiatti, 2019", "PUIATTI, M. ", "A arte de cultivar hortaliças", ". Viçosa, MG: UFV, CEAD, 2019. (Conhecimento, 40). Disponível em: https://serieconhecimento.cead.ufv.br/wp-content/uploads/2020/03/Olericultura-download.pdf. Acesso em: {acesso}."],
    ramirez2013: ["Ramirez-Villegas; Jarvis; Läderach, 2013", "RAMIREZ-VILLEGAS, J.; JARVIS, A.; LÄDERACH, P. Empirical approaches for assessing impacts of climate change on agriculture: the EcoCrop model and a case study with grain sorghum. ", "Agricultural and Forest Meteorology", ", v. 170, p. 67-78, 2013. DOI: 10.1016/j.agrformet.2011.09.005."],
    reyes2019: ["Reyes et al., 2019", "REYES, C. P.; VIEIRA, D. de F. A.; SANTOS, F. H. C. dos; HABER, L. L.; GORGA, M. de J. T.; JORGE, M. H. A. ", "Hortas pedagógicas", ": manual prático para instalação. Brasília, DF: Embrapa Hortaliças, 2019. 110 p. Disponível em: https://www.mds.gov.br/webarquivos/arquivo/seguranca_alimentar/hortas_pedagogicas/Arquivos%20finais%20PHP/manual-pratico-instalacao.pdf. Acesso em: {acesso}."]
  });
  // memorial de cálculo (docs/PROVAS_ESPEC.md)
  Object.assign(REFS, {
    mathlib2020: ["The Mathlib Community, 2020", "THE MATHLIB COMMUNITY. The Lean mathematical library. In: INTERNATIONAL CONFERENCE ON CERTIFIED PROGRAMS AND PROOFS, 9., 2020, New Orleans. ", "Proceedings", " [...]. New York: ACM, 2020. p. 367-381. DOI: 10.1145/3372885.3373824."],
    morton2026: ["Morton, 2026", "MORTON, C. ", "RefET", ": ASCE standardized reference evapotranspiration functions. Versão 0.5.0. [S. l.], 2026. Programa de computador. Disponível em: https://github.com/WSWUP/RefET. Acesso em: {acesso}."],
    moura2021: ["Moura; Ullrich, 2021", "MOURA, L. de; ULLRICH, S. The Lean 4 theorem prover and programming language. In: INTERNATIONAL CONFERENCE ON AUTOMATED DEDUCTION, 28., 2021. ", "Automated deduction", ": CADE 28. Cham: Springer, 2021. p. 625-635. DOI: 10.1007/978-3-030-79876-5_37."],
    thorp2022: ["Thorp, 2022", "THORP, K. R. pyfao56: FAO-56 evapotranspiration in Python. ", "SoftwareX", ", v. 19, 101208, 2022. DOI: 10.1016/j.softx.2022.101208."]
  });
  /* O que o laudo pode citar: sempre, e só com o levantamento automático do ponto. */
  var REFS_LAUDO = ["abnt10520", "abnt10719", "abnt6023", "abnt6024", "abnt6027", "abnt6028", "angelopoulos", "bdsolos", "brasil1961", "brasil1979", "brasil1993",
    "brasil2012", "bvdm", "cie2018", "claro", "fan2017", "friedman2001", "genest1986", "gomez2013", "ibge1993", "ibge2004", "ibge2015", "iec1999", "ker", "li2025", "melo", "munsell",
    "newhall", "nodi2023", "onr", "pedregosa2011", "raij", "santos2015", "santos2025", "sharma", "sousa", "teixeira", "torrent", "wilson", "zaidi2013"];
  var REFS_TERRITORIO = ["anm", "horn", "ibama", "ibgebdia", "ipcc", "poggio", "sfb", "terrain", "weiss"];   // + as do MODIS (refsModis)
  var REFS_METEO = ["ana", "inmet", "inpe", "noaa"];   // + nasa_power quando a revisão traz a chuva estimada ou a água no solo
  var REFS_ET0 = ["inmet", "rosa2023"];   // com estação do INMET corrigindo a ET0
  var REFS_AGUA = ["ana_atlas", "bosilovich2016", "embrapa_acai", "fao29", "fao56", "ibge_semiarido", "inglese2017", "mapa2022", "miranda2003", "miranda2013", "nasa_power", "pereira2025",
    "raes2026", "spearman1904", "sudene2021", "usda2017", "zarc"];
  var REFS_GEO = ["ana_bho", "clevers", "emag2v3", "huete1988", "huete2002", "igrf14", "key", "meyer2017", "ornl", "qi", "rouse", "strahler"];
  var REFS_IMOVEL = ["ana_bho", "chamberlain2007", "embrapa_amostragem", "incra_sigef", "lepsch2015", "snyder1987"];   // com a divisão da área por uso
  var MESES_ABNT = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

  function dataABNT(iso) {
    var d = new Date(iso || Date.now());
    return d.getDate() + " " + MESES_ABNT[d.getMonth()] + " " + d.getFullYear();
  }
  function ordemAlfabetica(a, b) { return semAcento(a).localeCompare(semAcento(b), "pt", { sensitivity: "base" }); }

  /* Monta as citações (autor, ano) e guarda quais referências o texto usou. extras: referências próprias de um documento
     (a minuta do dossiê), no formato de REFS e já com as datas; valem antes das de REFS. */
  function Citador(app, data, extras) {
    app = app || {};
    var usadas = {}, ano = String(new Date(data || Date.now()).getFullYear()), proprias = extras || {};
    function preencher(s) {
      return s.replace(/\{ano\}/g, ano).replace(/\{acesso\}/g, dataABNT(data)).replace(/\{versao\}/g, app.versao || "")
        .replace(/\{projeto\}/g, app.projeto || app.site || "");
    }
    function ref(id) {
      var r = Object.prototype.hasOwnProperty.call(proprias, id) ? proprias[id] : REFS[id];
      if (!r) throw new Error("referência desconhecida: " + id);
      return { id: id, chave: preencher(r[0]), partes: [preencher(r[1]), preencher(r[2]), preencher(r[3])] };
    }
    function partes(id) {
      usadas[id] = true;
      var ch = ref(id).chave, i = ch.lastIndexOf(", ");
      return { autor: ch.slice(0, i), ano: ch.slice(i + 2) };
    }
    /* (Autor, ano; Outro, ano): em ordem alfabética; anos do mesmo autor juntos, em ordem cronológica */
    function entre() {
      var ps = Array.prototype.slice.call(arguments).map(partes).sort(function (a, b) { return ordemAlfabetica(a.autor, b.autor) || (a.ano < b.ano ? -1 : 1); });
      var grupos = [];
      ps.forEach(function (p) {
        var u = grupos[grupos.length - 1];
        if (u && u.autor === p.autor) u.anos.push(p.ano); else grupos.push({ autor: p.autor, anos: [p.ano] });
      });
      return "(" + grupos.map(function (g) { return g.autor + ", " + g.anos.join(", "); }).join("; ") + ")";
    }
    /* Autor (ano), no meio da frase: os nomes são ligados por "e" */
    function narrativa(id) {
      var p = partes(id), nomes = p.autor.split("; ");
      var autor = nomes.length > 1 ? nomes.slice(0, -1).join(", ") + " e " + nomes[nomes.length - 1] : p.autor;
      return autor + " (" + p.ano + ")";
    }
    function lista(ids) {
      return (ids || Object.keys(usadas)).map(ref).sort(function (a, b) { return ordemAlfabetica(a.partes.join(""), b.partes.join("")); });
    }
    return { c: entre, n: narrativa, lista: lista, usar: function (id) { usadas[id] = true; } };
  }

  /* MODIS: as consultas são do satélite Aqua desde a 1.8.0, porque o Terra parou de observar em 1º/12/2026. A análise salva antes disso
     traz números do Terra, e a referência segue a fonte guardada com cada número. tl: { lev, geo, imagens } do território. */
  var TERRA = /MOD1[37]|MODIS Terra/;
  function refModis(id, fonte) { return TERRA.test(fonte || "") ? id + "_terra" : id; }
  function fonteDe(lev, id) { return (((lev && lev.resultados) || []).filter(function (r) { return r.id === id; })[0] || {}).fonte || ""; }
  function refNdvi(tl) { return refModis("didan", fonteDe(tl && tl.lev, "ndvi")); }
  function refNpp(tl) { return refModis("running", fonteDe(tl && tl.lev, "npp")); }
  function refEspectral(tl) { return refModis("didan", fonteDe(tl && tl.geo, "espectral")); }
  function refsModis(tl) {
    var im = (tl.imagens || {}).ndvi;
    return [refNdvi(tl), refNpp(tl)].concat(tl.geo ? [refEspectral(tl)] : [], im ? [refModis("didan", im.fonte)] : []);
  }
  /* Os dois satélites no mesmo laudo (um mapa ou uma tabela de consulta antiga): dois trabalhos do mesmo autor e ano levam letra, na
     ordem da lista (NBR 10520). */
  function letrasModis(tl) {
    var ids = tl ? refsModis(tl) : [], out = {};
    if (ids.indexOf("didan") < 0 || ids.indexOf("didan_terra") < 0) return out;
    [["didan_terra", "a"], ["didan", "b"]].forEach(function (x) {
      out[x[0]] = REFS[x[0]].map(function (p, i) { return i === 0 || i === 3 ? p.replace("2021", "2021" + x[1]) : p; });
    });
    return out;
  }

  /* Todas as referências que o laudo pode trazer (o PDF lista só as que citou). */
  function referencias(o) {
    o = o || {};
    var mt = o.meteo && o.meteo.revisao && o.meteo.revisao.produtos;
    var ids = REFS_LAUDO.concat(LaudoMemorial.REFERENCIAS, o.territorio ? REFS_TERRITORIO.concat(refsModis(o.territorio)) : [], o.territorio && o.territorio.geo ? REFS_GEO : [],
      o.territorio && LaudoImovel.dividida(o.territorio.imovel) ? REFS_IMOVEL : [],
      o.meteo ? REFS_METEO : [], mt && (mt.chuva_modelo || mt.agua_solo) ? ["nasa_power"] : [], o.agua && LaudoAgua.calculada(o.agua.resultado) ? REFS_AGUA : [],
      o.agua && LaudoAgua.calculada(o.agua.resultado) && LaudoAgua.corrigida(o.agua.resultado) ? REFS_ET0 : [], o.res ? SecaoCruza.referencias(o).concat(SecaoHorta.referencias(o)) : []);
    return Citador(o.app, o.data, letrasModis(o.territorio)).lista(ids.filter(function (id, i) { return ids.indexOf(id) === i; }));
  }

  // ------------------------------------------------------- diagramação --
  /* Página pela ABNT NBR 10719: A4, margens de 3 cm (esquerda e superior) e 2 cm (direita e inferior), fonte 12 em todo o
   * documento, tamanho menor e uniforme (10) em tabelas, legendas, fontes, notas e paginação, e espaço simples entre linhas. */
  var CM = 72 / 2.54;
  var ABNT = { esquerda: 3 * CM, superior: 3 * CM, direita: 2 * CM, inferior: 2 * CM, corpo: 12, menor: 10, entrelinha: 1.2, paragrafo: 1.25 * CM };
  var VAZIO_MAX = 0.4;   // parte da página que um quadro pode deixar em branco ao mudar inteiro para a seguinte
  var LATIM = /(et al\.|In:)/;
  var FIO = [0.2, 0.18, 0.17], FIO_CLARO = [0.72, 0.69, 0.66];

  /* Maiúsculas das seções primárias (NBR 6024), sem estragar siglas de grafia própria. */
  function maiusculas(s) {
    return String(s).toUpperCase().replace(/SIBCS/g, "SiBCS").replace(/SOILGRIDS/g, "SoilGrids").replace(/\bPH\b/g, "pH");
  }

  /* Trechos de estilo de um texto ou de [{t, negrito, italico}]; as expressões latinas saem em itálico (NBR 6023 e 10520). */
  function trechosDe(s, base) {
    var lista = Array.isArray(s) ? s : [{ t: s }], out = [];
    lista.forEach(function (p) {
      String(p.t === null || p.t === undefined ? "" : p.t).split(LATIM).forEach(function (t, i) {
        if (t) out.push({ t: t, negrito: !!(p.negrito || (base && base.negrito)), italico: !!(p.italico || i % 2 === 1), inteiro: i % 2 === 1 });
      });
    });
    return out;
  }

  /* Palavras (blocos que não se separam), cada uma com os seus pedaços de estilo e a largura. */
  function palavrasDe(doc, trechos, tam) {
    var palavras = [], atual = null;
    trechos.forEach(function (tr) {
      (tr.inteiro ? [tr.t] : tr.t.split(/( +|\n)/)).forEach(function (parte) {
        if (parte === "") return;
        if (parte === "\n") { atual = null; palavras.push({ quebra: true }); return; }
        if (parte.charAt(0) === " ") { atual = null; return; }
        if (!atual) { atual = { pecas: [], w: 0 }; palavras.push(atual); }
        var w = doc.largura(parte, tam, tr.negrito);
        atual.pecas.push({ t: parte, negrito: tr.negrito, italico: tr.italico, w: w, espacos: tr.inteiro ? parte.split(" ").length - 1 : 0 });
        atual.w += w;
        atual.espacos = (atual.espacos || 0) + (tr.inteiro ? parte.split(" ").length - 1 : 0);
      });
    });
    return palavras;
  }

  /* Palavra de um estilo só mais larga que a linha (um endereço longo, por exemplo): parte como doc.quebrar. */
  function partirPalavra(doc, p, tam, largura) {
    if (p.quebra || p.w <= largura + 0.01 || p.pecas.length !== 1 || p.espacos) return [p];
    var pc = p.pecas[0];
    return doc.quebrar(pc.t, largura, tam, pc.negrito).map(function (t) {
      var w = doc.largura(t, tam, pc.negrito);
      return { pecas: [{ t: t, negrito: pc.negrito, italico: pc.italico, w: w, espacos: 0 }], w: w, espacos: 0 };
    });
  }

  function linhasDe(doc, palavras, tam, largura, recuo1) {
    var esp = doc.largura(" ", tam), linhas = [], atual = [], w = 0, util = largura - (recuo1 || 0);
    function fechar(ultima) {
      linhas.push({ palavras: atual, w: w, ultima: ultima, recuo: linhas.length === 0 ? recuo1 || 0 : 0 });
      atual = []; w = 0;
    }
    palavras = [].concat.apply([], palavras.map(function (p) { return partirPalavra(doc, p, tam, util); }));
    palavras.forEach(function (p) {
      if (p.quebra) { fechar(true); return; }
      var disp = largura - (linhas.length === 0 ? recuo1 || 0 : 0), novo = atual.length ? w + esp + p.w : p.w;
      if (atual.length && novo > disp + 0.01) { fechar(false); novo = p.w; }
      atual.push(p); w = novo;
    });
    if (atual.length || !linhas.length) fechar(true);
    else linhas[linhas.length - 1].ultima = true;
    return linhas;
  }

  /* Uma linha de texto com estilos misturados; justificada pelo espaço entre as palavras. */
  function desenharLinha(doc, linha, x, y, tam, o) {
    var esp = doc.largura(" ", tam), n = linha.palavras.length, extra = 0, livre = o.largura - linha.recuo - linha.w;
    var vaos = n - 1;
    linha.palavras.forEach(function (p) { vaos += p.espacos || 0; });
    if (o.justificar && !linha.ultima && vaos > 0) {
      extra = livre / vaos;
      if (extra > tam * 0.8 || extra < 0) extra = 0;
    } else if (o.alinhar === "centro") x += livre / 2;
    else if (o.alinhar === "direita") x += livre;
    x += linha.recuo;
    var trecho = null;
    function soltar() {
      if (trecho) doc.texto(trecho.x, y, trecho.t, { tam: tam, negrito: trecho.negrito, italico: trecho.italico, cor: o.cor, entrePalavras: extra || undefined });
      trecho = null;
    }
    linha.palavras.forEach(function (p, i) {
      p.pecas.forEach(function (pc, j) {
        var t = pc.t + (j === p.pecas.length - 1 && i < n - 1 ? " " : "");
        if (trecho && trecho.negrito === pc.negrito && trecho.italico === pc.italico) trecho.t += t;
        else { soltar(); trecho = { x: x, t: t, negrito: pc.negrito, italico: pc.italico }; }
        x += pc.w + extra * (pc.espacos || 0);
      });
      if (i < n - 1) x += esp + extra;
    });
    soltar();
  }

  /* Nome comum (de cultura, por exemplo) no meio da frase: "Milho" -> "milho". */
  function nomeComum(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  /* Texto de alínea (NBR 6024): começa em minúscula e termina em ponto e vírgula; a última, em ponto. */
  var NOMES_PROPRIOS = /^(Latossolo|Argissolo|Nitossolo|Neossolo|Cambissolo|Luvissolo|Plintossolo|Gleissolo|Planossolo|Vertissolo|Chernossolo|Espodossolo|Organossolo|Caatinga|Cerrado|Amazônia|Mata|Pampa|Pantanal|Embrapa|Munsell|Brasil|Monte)/;
  function alinea(t, ultima) {
    t = String(t).trim().replace(/[.;]+$/, "");
    var p = t.split(/\s/)[0], artigo = /^[AOÉ] (?!(moderado|chernozêmico|húmico|proeminente|fraco|antrópico|hístico) )/.test(t);   // "A chuva…", mas não "N em cobertura" nem "A moderado"
    if (artigo || (/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-záéíóúâêôãõç]+[,:]?$/.test(p) && !NOMES_PROPRIOS.test(p))) t = nomeComum(t);
    return t + (ultima ? "." : ";");
  }
  /* Vários itens numa só frase: "Primeiro; segundo; terceiro." */
  function emFrase(lista) {
    return lista.map(function (t, i) {
      var a = alinea(t, i === lista.length - 1);
      return i === 0 ? a.charAt(0).toUpperCase() + a.slice(1) : a;
    }).join(" ");
  }

  function Diagramacao(doc) {
    var M = ABNT.esquerda, W = doc.L - ABNT.esquerda - ABNT.direita, TOPO = ABNT.superior, BASE = doc.A - ABNT.inferior;
    var T = ABNT.corpo, P = ABNT.menor, LH = T * ABNT.entrelinha, LHP = P * ABNT.entrelinha, SOBE = 0.9;
    var self = { M: M, W: W, y: TOPO, TOPO: TOPO, BASE: BASE, T: T, P: P, LH: LH, LHP: LHP, sumario: [], primeiraTextual: null,
      contagem: { Tabela: 0, Quadro: 0, Figura: 0 } };
    var nivel = [0, 0, 0], lugarSumario = null, soltos = null;   // soltos: títulos seguidos, ainda sem nada depois deles

    function nova() { doc.pagina(); self.y = TOPO; }
    self.nova = nova;
    function titulosSoltos() { return soltos && soltos.pagina === doc.paginaAtual() && Math.abs(soltos.fim - self.y) < 0.01 ? soltos : null; }
    /* Muda de página se faltar altura. Títulos que ficariam sozinhos no pé da página vão junto com o que eles anunciam. */
    self.garantir = function (h) {
      if (self.y + h <= BASE + 0.01) return;
      var v = titulosSoltos(), leva = v && v.inicio > TOPO + 1 && v.fim - v.inicio + h <= BASE - TOPO;
      if (leva) { doc.retirar(v.marca); self.sumario.length = v.sumario; self.primeiraTextual = v.primeira; }
      soltos = null;
      nova();
      if (leva) v.titulos.forEach(escreverTitulo);
    };
    self.espaco = function (h) { self.y += h; };
    self.pagina = function () { return doc.paginaAtual() + 1; };

    /* op: {tam, negrito, cor, justificar, recuo1 (entrada da 1ª linha), recuo (margem do bloco), marcador, depois, alinhar} */
    function fluir(s, op) {
      op = op || {};
      var tam = op.tam || T, lh = tam * ABNT.entrelinha, recuo = op.recuo || 0, larg = W - recuo;
      var linhas = linhasDe(doc, palavrasDe(doc, trechosDe(s, op), tam), tam, larg, op.recuo1 || 0), n = linhas.length;
      linhas.forEach(function (l, i) {
        // nem a primeira linha fica só no pé da página, nem a última só no alto da seguinte
        self.garantir(lh * (i === 0 ? Math.min(n, n === 3 ? 3 : 2) : i === n - 2 ? 2 : 1));
        if (op.marcador && i === 0) doc.texto(M + (op.recuoMarcador || 0), self.y + tam * SOBE, op.marcador, { tam: tam, cor: op.cor });
        desenharLinha(doc, l, M + recuo, self.y + tam * SOBE, tam, { justificar: op.justificar, largura: larg, cor: op.cor, alinhar: op.alinhar });
        self.y += lh;
      });
      self.y += op.depois || 0;
      return linhas.length;
    }
    /* Parágrafo do texto: fonte 12, justificado, com entrada de 1,25 cm. */
    self.paragrafo = function (s, op) {
      fluir(s, Object.assign({ justificar: true, recuo1: ABNT.paragrafo, depois: 6 }, op || {}));
    };
    /* Texto no tamanho menor (notas e avisos), alinhado à esquerda. */
    self.nota = function (s, op) { fluir(s, Object.assign({ tam: P, depois: 6 }, op || {})); };
    self.linhas = fluir;
    /* Alíneas a), b), c) da NBR 6024. */
    self.alineas = function (lista, op) {
      lista.forEach(function (t, i) {
        var letra = String.fromCharCode(97 + (i % 26)) + ") ";
        fluir(alinea(t, i === lista.length - 1), Object.assign({ justificar: true, recuo: ABNT.paragrafo + 18, recuoMarcador: ABNT.paragrafo, marcador: letra, depois: 2 }, op || {}));
      });
      self.y += 4;
    };

    // ---- títulos: numeração progressiva (NBR 6024) ----
    function tituloNumerado(n, s, estilo, reserva) {
      var num = n.join("."), wn = doc.largura(num + " ", T, estilo.negrito), ls = doc.quebrar(s, W - wn, T, estilo.negrito);
      // o título não fica sozinho no pé da página: leva junto 3 linhas de texto ou a figura que vem em seguida
      self.garantir(estilo.antes + ls.length * LH + estilo.depois + Math.max(3 * LH, Math.min(reserva || 0, BASE - TOPO - 4 * LH)));
      escreverTitulo({ nivel: n.length, numero: num, titulo: s, wn: wn, linhas: ls, estilo: estilo });
    }
    function escreverTitulo(t) {
      var estilo = t.estilo;
      if (!titulosSoltos()) soltos = { pagina: doc.paginaAtual(), inicio: self.y, marca: doc.marca(), sumario: self.sumario.length, primeira: self.primeiraTextual, titulos: [] };
      if (self.y > TOPO + 1) self.y += estilo.antes;
      if (self.primeiraTextual === null) self.primeiraTextual = doc.paginaAtual();
      self.sumario.push({ nivel: t.nivel, numero: t.numero, titulo: t.titulo, pagina: self.pagina() });
      t.linhas.forEach(function (l, i) {
        if (i === 0) doc.texto(M, self.y + T * SOBE, t.numero, { tam: T, negrito: estilo.negrito, italico: estilo.italico });
        doc.texto(M + t.wn, self.y + T * SOBE, l, { tam: T, negrito: estilo.negrito, italico: estilo.italico });
        self.y += LH;
      });
      self.y += estilo.depois;
      soltos.titulos.push(t);
      soltos.fim = self.y;
    }
    self.secao = function (s, reserva) { nivel = [nivel[0] + 1, 0, 0]; tituloNumerado([nivel[0]], maiusculas(s), { negrito: true, antes: LH, depois: LH / 2 }, reserva); };
    self.subsecao = function (s, reserva) { nivel[1]++; nivel[2] = 0; tituloNumerado([nivel[0], nivel[1]], s, { negrito: true, antes: LH / 2, depois: LH / 2 }, reserva); };
    self.subsubsecao = function (s, reserva) { nivel[2]++; tituloNumerado(nivel.slice(), s, { italico: true, antes: LH / 3, depois: LH / 3 }, reserva); };
    /* Título sem indicativo numérico, centralizado (RESUMO, SUMÁRIO, REFERÊNCIAS...). */
    self.tituloCentral = function (s, op) {
      op = op || {};
      if (op.novaPagina !== false && self.y > TOPO + 1) nova();
      else if (self.y > TOPO + 1) self.y += LH;
      self.garantir(4 * LH);
      if (op.sumario) self.sumario.push({ nivel: 0, numero: "", titulo: s, pagina: self.pagina() });
      doc.texto(M + W / 2, self.y + T * SOBE, s, { tam: T, negrito: true, alinhar: "centro" });
      self.y += 2 * LH;
    };
    self.centrado = function (s, op) {
      op = op || {};
      doc.quebrar(s, W, op.tam || T, op.negrito).forEach(function (l) {
        self.garantir(LH);
        doc.texto(M + W / 2, self.y + (op.tam || T) * SOBE, l, { tam: op.tam || T, negrito: op.negrito, cor: op.cor, alinhar: "centro" });
        self.y += (op.tam || T) * ABNT.entrelinha;
      });
      self.y += op.depois || 0;
    };
    self.reservarSumario = function () {
      self.tituloCentral("SUMÁRIO");
      lugarSumario = { pagina: doc.paginaAtual(), y: self.y };
    };
    /* NBR 6027: indicativos alinhados à esquerda, títulos alinhados pelo indicativo mais extenso, página à direita. Cada entrada
       recebe a linha e a folha do sumário em que cai: ele ocupa quantas páginas precisar. */
    function paginarSumario() {
      var y = lugarSumario.y, folha = 0, wp = doc.largura("000", T, true) + 8, wNum = 0;
      self.sumario.forEach(function (e) { wNum = Math.max(wNum, doc.largura(e.numero + "  ", T, true)); });
      var itens = self.sumario.map(function (e) {
        var ls = doc.quebrar(e.titulo, W - wNum - wp - 12, T, e.nivel <= 2), h = ls.length * LH;
        if (y + h > BASE + 0.01) { folha++; y = TOPO; }
        var item = { e: e, linhas: ls, y: y, folha: folha };
        y += h + (e.nivel <= 1 ? 3 : 1);
        return item;
      });
      return { itens: itens, folhas: folha + 1, wNum: wNum, wp: wp };
    }
    /* Páginas do documento pronto: as de agora e as que o sumário ainda vai pedir. */
    self.totalDePaginas = function () { return doc.numeroDePaginas() + (lugarSumario ? paginarSumario().folhas - 1 : 0); };

    // ---- tabelas e quadros (IBGE, Normas de apresentação tabular) ----
    /* Tabela: dados numéricos, aberta nas laterais, com fios só no cabeçalho e no fecho. Quadro: texto, fechado.
       Título acima; fonte e notas abaixo; "continua", "continuação" e "conclusão" quando passa de uma página.
       colunas: [{t, w: fração da largura, a: 'e'|'c'|'d'}]; células: texto ou {t, negrito, cor, fundo, barra: 0..1, corBarra}.
       o: {tipo, titulo, fonte, notas: [..], cabecalho, tam, depois} */
    self.tabela = function (colunas, linhas, o) {
      o = o || {};
      var tipo = o.tipo || "Tabela", quadro = tipo === "Quadro", tam = o.tam || P, lh = tam * ABNT.entrelinha, pad = 3;
      var ws = colunas.map(function (c) { return c.w * W; }), temCab = o.cabecalho !== false;
      var numero = self.contagem[tipo] + 1, legenda = o.titulo ? tipo + " " + numero + " – " + o.titulo : null;
      var partes = 0, cap = null, yParte = 0;
      function celula(c) { return c !== null && typeof c === "object" ? c : { t: c === null || c === undefined ? "" : String(c) }; }
      function alinhamento(i) { var a = colunas[i].a; return a === "d" ? "direita" : a === "c" ? "centro" : "esquerda"; }
      function xTexto(i, x) { var a = colunas[i].a; return a === "d" ? x + ws[i] - pad : a === "c" ? x + ws[i] / 2 : x + pad; }
      var hs = temCab ? colunas.map(function (c, i) { return doc.quebrar(c.t, ws[i] - 2 * pad, tam, true); }) : [];
      var hCab = temCab ? Math.max.apply(null, hs.map(function (l) { return l.length; })) * lh + 2 * pad : 0;
      var ls = [];
      function linhasRodape() {
        var n = o.fonte ? doc.quebrar("Fonte: " + o.fonte, W, P).length : 0;
        (o.notas || []).forEach(function (t) { n += doc.quebrar("Nota 1: " + t, W, P).length; });
        return n;
      }
      function titulo() {
        partes++;
        if (!legenda) return;
        cap = { pagina: doc.paginaAtual(), y: self.y + P * SOBE };
        ls.forEach(function (l) { doc.texto(M, self.y + P * SOBE, l, { tam: P }); self.y += LHP; });
        self.y += 3;
      }
      function marcar(txt) {
        if (!cap) return;
        var atual = doc.paginaAtual();
        doc.irParaPagina(cap.pagina);
        doc.texto(M + W, cap.y, txt, { tam: P, alinhar: "direita" });
        doc.irParaPagina(atual);
      }
      function abrir() {
        titulo();
        yParte = self.y;
        if (!quadro) doc.linha(M, self.y, M + W, self.y, { cor: FIO, espessura: 0.9 });
        if (!temCab) return;
        var x = M;
        hs.forEach(function (linhasCab, i) {
          linhasCab.forEach(function (l, j) {
            doc.texto(xTexto(i, x), self.y + pad + tam * SOBE + j * lh, l, { tam: tam, negrito: true, alinhar: alinhamento(i) });
          });
          x += ws[i];
        });
        self.y += hCab;
        doc.linha(M, self.y, M + W, self.y, { cor: FIO, espessura: 0.5 });
      }
      function fechar(final) {
        if (quadro) {
          doc.retangulo(M, yParte, W, self.y - yParte, { contorno: FIO, espessura: 0.6 });
          var x = M;
          for (var i = 0; i < ws.length - 1; i++) { x += ws[i]; doc.linha(x, yParte, x, self.y, { cor: FIO_CLARO, espessura: 0.4 }); }
        } else if (final) doc.linha(M, self.y, M + W, self.y, { cor: FIO, espessura: 0.9 });
      }
      var celulas = linhas.map(function (linha) { return linha.map(celula); });
      var textos = celulas.map(function (cs) {
        return cs.map(function (c, i) { return c.barra !== undefined ? [c.t || ""] : doc.quebrar(c.t, ws[i] - 2 * pad, tam, c.negrito); });
      });
      var alturas = textos.map(function (t) { return Math.max.apply(null, t.map(function (l) { return l.length; })) * lh + 2 * pad; });
      var hRodape = 3 + linhasRodape() * LHP, hCorpo = hCab + alturas.reduce(function (a, b) { return a + b; }, 0), acima = titulosSoltos();
      var hLegenda = legenda ? doc.quebrar(legenda, W, P).length * LHP + 3 : 0, hTotal = hLegenda + hCorpo + hRodape;
      // Linhas que vêm logo abaixo do cabeçalho: quatro, ou menos quando já enchem um sexto da página (assim o começo cabe em 40% dela).
      function primeiras() {
        var h = 0;
        for (var i = 0; i < alturas.length && i < 4 && h < (BASE - TOPO) / 6; i++) h += alturas[i];
        return h;
      }
      // IBGE: a tabela fica numa só página sempre que couber, com o título da seção que a anuncia; se não couber, começa com as primeiras linhas.
      // O quadro, que é texto, também se divide quando mudar de página deixaria quase meia página em branco.
      var inteira = hTotal <= BASE - TOPO - (acima ? acima.fim - acima.inicio : 0) && !(quadro && hTotal > BASE - self.y && BASE - self.y > VAZIO_MAX * (BASE - TOPO));
      var hInicio = inteira ? hLegenda + hCorpo + hRodape : hLegenda + LHP + hCab + primeiras();
      if (legenda) self.contagem[tipo] = numero;
      self.garantir(hInicio);
      // só reserva o canto do título para "(continua)" quando a tabela passa de uma página
      ls = legenda ? doc.quebrar(legenda, inteira ? W : W - 72, P) : [];
      abrir();
      celulas.forEach(function (cs, n) {
        var h = alturas[n], ultima = n === celulas.length - 1;
        // a última linha leva junto a fonte e as notas
        if (self.y + h + (ultima ? hRodape : 0) > BASE + 0.01) {
          fechar(false);
          marcar(partes === 1 ? "(continua)" : "(continuação)");
          nova();
          abrir();
        }
        var x = M;
        cs.forEach(function (c, i) {
          if (c.fundo) doc.retangulo(x + 1, self.y + 1, ws[i] - 2, h - 2, { preencher: c.fundo });
          if (c.barra !== undefined) {
            var wb = ws[i] - 2 * pad - 40, bw = Math.max(0, Math.min(1, c.barra)) * wb;
            doc.retangulo(x + pad, self.y + pad + 1.5, wb, lh - 3, { preencher: [0.9, 0.87, 0.83] });
            doc.retangulo(x + pad, self.y + pad + 1.5, Math.max(0.5, bw), lh - 3, { preencher: c.corBarra || MARCA });
            doc.texto(x + ws[i] - pad, self.y + pad + tam * SOBE, c.t || "", { tam: tam, negrito: c.negrito, cor: c.cor || TINTA, alinhar: "direita" });
          } else {
            textos[n][i].forEach(function (l, j) {
              doc.texto(xTexto(i, x), self.y + pad + tam * SOBE + j * lh, l, { tam: tam, negrito: c.negrito, cor: c.cor || TINTA, alinhar: alinhamento(i) });
            });
          }
          x += ws[i];
        });
        self.y += h;
        if (quadro && n < celulas.length - 1) doc.linha(M, self.y, M + W, self.y, { cor: FIO_CLARO, espessura: 0.4 });
      });
      fechar(true);
      if (partes > 1) marcar("(conclusão)");
      self.y += 3;
      if (o.fonte) fluir("Fonte: " + o.fonte, { tam: P });
      (o.notas || []).forEach(function (t, i) { fluir((o.notas.length > 1 ? "Nota " + (i + 1) + ": " : "Nota: ") + t, { tam: P }); });
      self.y += o.depois === undefined ? 10 : o.depois;
    };
    /* Quadro de pares rótulo → valor. */
    self.pares = function (lista, o) {
      o = o || {};
      var w1 = o.w1 || 0.34;
      return self.tabela([{ t: "", w: w1 }, { t: "", w: 1 - w1 }],
        lista.filter(function (p) { return p; }).map(function (p) { return [{ t: p[0], negrito: true }, p[1]]; }),
        Object.assign({ tipo: "Quadro", cabecalho: false }, o));
    };
    /* Figura: título acima, desenho e fonte abaixo. desenhar(x, y, largura) devolve a altura usada. */
    self.figura = function (titulo, altura, desenhar, o) {
      o = o || {};
      var ls = doc.quebrar("Figura " + (++self.contagem.Figura) + " – " + titulo, W, P);
      var nFonte = o.fonte ? doc.quebrar("Fonte: " + o.fonte, W, P).length : 0;
      (o.notas || []).forEach(function (t) { nFonte += doc.quebrar("Nota 1: " + t, W, P).length; });
      self.garantir(ls.length * LHP + 3 + altura + 4 + nFonte * LHP);
      ls.forEach(function (l) { doc.texto(M, self.y + P * SOBE, l, { tam: P }); self.y += LHP; });
      self.y += 3;
      var h = desenhar(M, self.y, W);
      self.y += (h === undefined ? altura : h) + 4;
      if (o.fonte) fluir("Fonte: " + o.fonte, { tam: P });
      (o.notas || []).forEach(function (t, i) { fluir((o.notas.length > 1 ? "Nota " + (i + 1) + ": " : "Nota: ") + t, { tam: P }); });
      self.y += o.depois === undefined ? 10 : o.depois;
    };
    /* Lista de referências (NBR 6023): espaço simples, alinhadas à esquerda, separadas por uma linha em branco, título em destaque. */
    self.referencias = function (refs) {
      refs.forEach(function (r) {
        var n = linhasDe(doc, palavrasDe(doc, trechosDe([{ t: r.partes[0] }, { t: r.partes[1], negrito: true }, { t: r.partes[2] }]), T), T, W, 0).length;
        if (n <= 4) self.garantir(n * LH);
        fluir([{ t: r.partes[0] }, { t: r.partes[1], negrito: true }, { t: r.partes[2] }], { depois: LH });
      });
    };

    /* Paginação: as páginas pré-textuais são contadas, mas não numeradas; o número fica no canto superior direito, a 2 cm da
       borda (NBR 10719). op: {cabeca, pe, capa: a 1ª página é a folha de rosto (sem cabeça nem pé)} */
    self.finalizar = function (op) {
      op = op || {};
      if (lugarSumario) {
        var mais = paginarSumario().folhas - 1;
        for (var k = 0; k < mais; k++) doc.inserirPagina(lugarSumario.pagina + 1);
        self.sumario.forEach(function (e) { e.pagina += mais; });
        if (self.primeiraTextual !== null) self.primeiraTextual += mais;
      }
      var n = doc.numeroDePaginas(), primeira = self.primeiraTextual === null ? 0 : self.primeiraTextual, yCab = ABNT.direita + P * 0.75;
      for (var i = 0; i < n; i++) {
        if (i === 0 && op.capa) continue;
        doc.irParaPagina(i);
        if (op.cabeca) doc.texto(M, yCab, op.cabeca, { tam: P, cor: CINZA });
        if (i >= primeira) doc.texto(M + W, yCab, String(i + 1), { tam: P, alinhar: "direita" });
        if (op.pe) {
          doc.linha(M, BASE + 12, M + W, BASE + 12, { cor: FIO_CLARO, espessura: 0.4 });
          doc.texto(M, BASE + 12 + P * 1.25, op.pe, { tam: P, cor: CINZA });
        }
      }
      if (!lugarSumario) return;
      var s = paginarSumario();
      s.itens.forEach(function (item) {
        var e = item.e, negrito = e.nivel <= 2;
        doc.irParaPagina(lugarSumario.pagina + item.folha);
        item.linhas.forEach(function (l, j) {
          var y = item.y + j * LH + T * SOBE;
          if (j === 0 && e.numero) doc.texto(M, y, e.numero, { tam: T, negrito: negrito });
          var fim = M + s.wNum + doc.texto(M + s.wNum, y, l, { tam: T, negrito: negrito, italico: e.nivel === 3 });
          if (j < item.linhas.length - 1) return;
          doc.linha(fim + 4, y - 1, M + W - s.wp, y - 1, { cor: FIO, espessura: 0.6, tracejado: [0.6, 3] });
          doc.texto(M + W, y, String(e.pagina), { tam: T, negrito: negrito, alinhar: "direita" });
        });
      });
    };
    nova();
    return self;
  }

  /* Seta do norte e escala gráfica sobre um mapa (convenções cartográficas do IBGE). metrosPorPonto: escala do desenho. */
  function norteEEscala(doc, x, y, w, h, metrosPorPonto) {
    var cx = x + w - 13, cy = y + 6;
    doc.retangulo(cx - 8, cy - 3, 16, 27, { preencher: [1, 1, 1], contorno: [0.6, 0.6, 0.6], espessura: 0.3 });
    doc.caminho([[[cx, cy], [cx - 4.5, cy + 13], [cx, cy + 9.5], [cx + 4.5, cy + 13]]], { preencher: [0.1, 0.1, 0.1] });
    doc.texto(cx, cy + 21.5, "N", { tam: 7, negrito: true, alinhar: "centro" });
    if (!metrosPorPonto) return;
    var alvo = metrosPorPonto * w * 0.32, p = Math.pow(10, Math.floor(Math.log(alvo) / Math.LN10)), m = alvo / p;
    var metros = (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p, wb = metros / metrosPorPonto, bx = x + 8, by = y + h - 12;
    var rotulo = metros >= 1000 ? (metros % 1000 ? fmt(metros / 1000, 1) : milhar(metros / 1000)) + " km" : fmt(metros, 0) + " m";
    doc.retangulo(bx - 5, by - 11, wb + 10 + doc.largura(rotulo, 7) / 2 + 4, 20, { preencher: [1, 1, 1], contorno: [0.6, 0.6, 0.6], espessura: 0.3 });
    doc.retangulo(bx, by, wb / 2, 3.5, { preencher: [0.1, 0.1, 0.1], contorno: [0.1, 0.1, 0.1], espessura: 0.4 });
    doc.retangulo(bx + wb / 2, by, wb / 2, 3.5, { preencher: [1, 1, 1], contorno: [0.1, 0.1, 0.1], espessura: 0.4 });
    doc.texto(bx, by - 2.5, "0", { tam: 7, alinhar: "centro" });
    doc.texto(bx + wb, by - 2.5, rotulo, { tam: 7, alinhar: "centro" });
  }

  // ------------------------------------------------ desenhos do laudo --
  function amostraDeCor(doc, x, y, rotulo, m) {
    doc.retangulo(x, y, 52, 36, { preencher: rgb255(m.rgb), contorno: [0.7, 0.67, 0.63], espessura: 0.5 });
    doc.texto(x + 60, y + 14, munsell(m.notacao), { tam: ABNT.menor, negrito: true });
    doc.texto(x + 60, y + 28, rotulo, { tam: ABNT.menor });
  }

  /* Triângulo textural com os limites de argila dos grupamentos texturais (150, 350 e 600 g/kg) e o ponto estimado. */
  function trianguloTextural(doc, x, y, lado, comp) {
    var h = lado * Math.sqrt(3) / 2, topo = [x + lado / 2, y], esq = [x, y + h], dir = [x + lado, y + h];
    function ponto(argila, silte, areia) {
      var s = argila + silte + areia;
      return [(argila * topo[0] + areia * esq[0] + silte * dir[0]) / s, (argila * topo[1] + areia * esq[1] + silte * dir[1]) / s];
    }
    doc.caminho([[topo, esq, dir]], { preencher: [0.98, 0.96, 0.92], contorno: [0.45, 0.4, 0.36], espessura: 0.8 });
    [[15, "arenosa / média"], [35, "média / argilosa"], [60, "argilosa / muito argilosa"]].forEach(function (l) {
      var a = ponto(l[0], 0, 100 - l[0]), b = ponto(l[0], 100 - l[0], 0);
      doc.linha(a[0], a[1], b[0], b[1], { cor: [0.6, 0.55, 0.5], espessura: 0.5, tracejado: [2, 2] });
      doc.texto(b[0] + 4, b[1] + 3, 10 * l[0] + " g/kg", { tam: 7, cor: CINZA });
    });
    doc.texto(topo[0], topo[1] - 4, "Argila", { tam: 7, negrito: true, alinhar: "centro" });
    doc.texto(esq[0], esq[1] + 11, "Areia", { tam: 7, negrito: true, alinhar: "centro" });
    doc.texto(dir[0], dir[1] + 11, "Silte", { tam: 7, negrito: true, alinhar: "centro" });
    var ar = comp.argila, si = comp.silte.est, ae = Math.max(0, 100 - ar.est - si);
    var p1 = ponto(ar.min, si, Math.max(0, 100 - ar.min - si)), p2 = ponto(ar.max, si, Math.max(0, 100 - ar.max - si));
    doc.linha(p1[0], p1[1], p2[0], p2[1], { cor: MARCA, espessura: 2.2 });
    var p = ponto(ar.est, si, ae);
    doc.circulo(p[0], p[1], 4.5, { preencher: [1, 1, 1] });
    doc.circulo(p[0], p[1], 3.2, { preencher: MARCA });
    return h + 16;
  }

  function barraGranulometrica(doc, x, y, w, comp) {
    var ar = comp.argila.est, si = comp.silte.est, ae = Math.max(0, 100 - ar - si), t = ar + si + ae;
    var partes = [["Argila", ar, [0.55, 0.23, 0.11], [1, 1, 1]], ["Silte", si, [0.65, 0.48, 0.32], [1, 1, 1]], ["Areia", ae, [0.79, 0.64, 0.15], TINTA]];
    var cx = x;
    partes.forEach(function (p) {
      var pw = w * p[1] / t;
      doc.retangulo(cx, y, pw, 20, { preencher: p[2] });
      var rotulo = p[0] + " " + fmt(10 * p[1], 0) + " g/kg";
      if (pw > doc.largura(rotulo, ABNT.menor, true) + 6) doc.texto(cx + pw / 2, y + 14, rotulo, { tam: ABNT.menor, negrito: true, cor: p[3], alinhar: "centro" });
      cx += pw;
    });
  }

  function recomendacoes(res, analise, prnt) {
    return res.culturas.map(function (c) {
      return { apt: c, rec: Motor.recomendar(res, c.nome, analise, prnt, 20) };
    });
  }

  function infoAnalise(a) {
    a = a || {};
    function camada(nome, itens) {
      itens = itens.filter(function (x) { return x[1] !== null && x[1] !== undefined && x[1] !== ""; });
      return itens.length ? [nome + ": " + itens.map(function (x) { return x[0] + " " + fmt(P.numero(x[1]), 1); }).join(" · ")] : [];
    }
    return camada("de 0 a 20 cm", [["pH (água)", a.ph], ["V%", a.v_pct], ["CTC (T)", a.ctc_t], ["Argila (%)", a.argila], ["m%", a.m_pct]])
      .concat(camada("camada de baixo", [["CTC (T)", a.t_b], ["V%", a.v_b], ["m%", a.m_b], ["Ca", a.ca_b]])).join("; ");
  }

  // ------------------------------------------------ normas do conteúdo --
  var ND = "...", NA = "..";   // sinais convencionais do IBGE: dado não disponível; não se aplica
  var NOTA_SINAIS = "sinais convencionais utilizados: ... dado numérico não disponível; .. não se aplica dado numérico.";
  var MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

  /* Classe na grafia do SiBCS: 1º e 2º níveis categóricos em maiúsculas, seguidos do símbolo. */
  function nomeSiBCS(c, semSimbolo) {
    var n = String(c.nome).toUpperCase();
    return semSimbolo ? n : n + " (" + c.codigo + ")";
  }
  /* Percentagem em massa → g/kg, a unidade dos métodos de análise de solo da Embrapa. */
  function gKg(p) { return p === null || p === undefined || !isFinite(p) ? ND : fmt(10 * p, 0) + " g/kg"; }
  function faixaGKg(a, b) { return fmt(10 * a, 0) + "–" + fmt(10 * b, 0) + " g/kg"; }
  /* Coordenadas geográficas na forma usada pelo IBGE, com o sistema geodésico de referência. */
  function coordenadas(lat, lon) {
    return { decimal: fmt(lat, 5) + "°, " + fmt(lon, 5) + "°", gms: grausMinSeg(lat, "N", "S") + ", " + grausMinSeg(lon, "E", "W"),
      datum: "WGS 84, compatível com o SIRGAS 2000 na precisão deste trabalho" };
  }
  function dataExtenso(iso) { var d = new Date(iso); return d.getDate() + " de " + MESES[d.getMonth()] + " de " + d.getFullYear(); }
  /* Dia da coleta por extenso, no fuso em que a foto foi feita (sem ele, no do aparelho). */
  function diaDaColeta(col) {
    if (typeof col.deslocamento_min !== "number") return dataExtenso(col.data_hora_utc);
    var d = new Date(new Date(col.data_hora_utc).getTime() + col.deslocamento_min * 60000);
    return d.getUTCDate() + " de " + MESES[d.getUTCMonth()] + " de " + d.getUTCFullYear();
  }
  /* Código de identificação (NBR 10719): sigla, categoria (LT = laudo de triagem), data e sequência (início do SHA-256 da foto). */
  function codigoLaudo(ctx) {
    var d = new Date(ctx.data || Date.now()), z = function (n) { return ("0" + n).slice(-2); };
    var seq = ctx.sha256 ? String(ctx.sha256).slice(0, 8).toUpperCase() : z(d.getHours()) + z(d.getMinutes()) + z(d.getSeconds());
    return "GMS-LT-" + d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + "-" + seq;
  }
  function temCoordenadas(e) { return e.lat !== null && e.lat !== undefined && e.lon !== null && e.lon !== undefined; }
  function territorioDe(ctx) { return ctx.territorio && ctx.territorio.lev && temCoordenadas(ctx.res.entrada) ? ctx.territorio : null; }
  function textoCalagem(cal) {
    return cal.dose_t_ha > 0 ? fmt(cal.dose_t_ha, 1) + " t/ha de calcário" : null;
  }

  /* Resumo informativo (NBR 6028): um só parágrafo, de 150 a 500 palavras, com objetivo, método, resultados e conclusão. */
  function resumo(ctx) {
    var res = ctx.res, e = res.entrada, app = ctx.app || {}, ix = P.indices(res), inc = res.incerteza, top = res.classes[0];
    var dom = res.grupos[0], cp = res.composicao, data = ctx.data || new Date().toISOString(), tl = territorioDe(ctx);
    var cultura = ctx.cultura || res.culturas[0].nome, rec = Motor.recomendar(res, cultura, ctx.analise || {}, P.numero(ctx.prnt) || 80, 20);
    var apt = res.culturas.filter(function (c) { return c.nome === cultura; })[0], mun = tl ? tl.lev.municipio : null, s = [];
    var col = coletaDe(ctx), analise = dataExtenso(data), foto = col && col.data_hora_utc ? diaDaColeta(col) : null;
    s.push("Este laudo apresenta a triagem " + (ctx.amostra ? "da amostra de solo " + ctx.amostra : "de uma amostra de solo") + ", " +
      (foto ? "fotografada em " + foto : "") + (foto && foto !== analise ? " e " : "") + (foto === analise ? "" : "analisada em " + analise) +
      (mun ? ", no município de " + mun.nome + " (" + mun.uf + ")" : "") +
      (temCoordenadas(e) ? ", nas coordenadas " + coordenadas(e.lat, e.lon).gms : "") + ", com o aplicativo " + (app.app || "GeoMaker Solo") +
      (app.versao ? ", versão " + app.versao : "") + ".");
    s.push("O objetivo é indicar a classe provável do solo no segundo nível categórico do Sistema Brasileiro de Classificação de Solos (SiBCS) " +
      "e orientar o planejamento da coleta de campo e da correção do solo.");
    s.push(SecaoSolo.fraseMetodo(res));
    s.push(inc ? "A incerteza foi avaliada por simulação de Monte Carlo do erro de medição da cor, com " + milhar(inc.n) + " repetições" +
      (ctx.sensibilidade ? ", e por análise de sensibilidade às informações." : ".") : "A simulação de Monte Carlo da incerteza foi desligada nesta análise.");
    s.push("A cor predominante da amostra " + (e.umidade === "umido" ? "úmida" : "seca") + " é " + munsell(dom.medida.notacao) +
      (e.umidade === "umido" ? "." : ", estimada em " + munsell(dom.umida.notacao) + " quando úmida."));
    s.push("A classe mais provável é " + nomeSiBCS(top) + ", com probabilidade de " + pct(top.prob) + " e confiança " + res.confianca +
      (res.classes[1] ? ", seguida de " + nomeSiBCS(res.classes[1]) + ", com " + pct(res.classes[1].prob) : "") +
      (res.classes[2] ? ", e de " + nomeSiBCS(res.classes[2]) + ", com " + pct(res.classes[2].prob) : "") + ".");
    s.push(SecaoSolo.fraseAcerto(res));
    if (inc) s.push("Nas simulações, essa classe se manteve em primeiro lugar em " + pct(inc.estabilidade, 1) +
      " das repetições (intervalo de confiança de 95%: " + ic(ix.ic95_estabilidade, 1) + ").");
    s.push("A composição provável é de " + gKg(cp.argila.est) + " de argila, " + gKg(cp.silte.est) + " de silte e " + gKg(cp.areia.est) +
      " de areia, no grupamento textural " + cp.grupo_textural + ".");
    if (apt) s.push("Para a cultura de referência (" + nomeComum(cultura) + "), a aptidão agrícola é " + apt.final.toLowerCase() +
      (textoCalagem(rec.calagem) ? " e a calagem estimada é de " + textoCalagem(rec.calagem) + "." : " e não há necessidade estimada de calagem."));
    var agua = SecaoAgua.fraseResumo(ctx, temCoordenadas(e));
    if (agua) s.push(agua);
    var imovel = SecaoImovel.fraseResumo(ctx, temCoordenadas(e));
    if (imovel) s.push(imovel);
    var cruza = SecaoCruza.fraseResumo(ctx);
    if (cruza) s.push(cruza);
    var horta = SecaoHorta.fraseResumo(ctx);
    if (horta) s.push(horta);
    if (tl) {
      var ok = tl.lev.resultados.filter(function (r) { return r.situacao !== "falhou"; }).length, al = tl.lev.resultados.filter(function (r) { return r.alerta; }).length;
      s.push("O levantamento automático obteve resposta de " + ok + " das " + tl.lev.resultados.length + " camadas públicas consultadas no ponto" +
        (al ? ", das quais " + al + " pede" + (al > 1 ? "m" : "") + " atenção." : ", sem alertas."));
    }
    s.push("O resultado é uma triagem por imagem: não substitui a descrição morfológica do perfil no campo nem as análises físicas e químicas de " +
      "laboratório, necessárias à classificação definitiva do solo e à recomendação de corretivos e fertilizantes.");
    return { texto: s.join(" "), palavras: ["solos", "classificação de solos", "SiBCS", "cor Munsell", "triagem por imagem"] };
  }

  // -------------------------------------- levantamento automático do ponto --
  /* ctx.territorio: { lev (GeoTerritorio.levantar), terreno, imagens: { id: { titulo, fonte, jpeg, largura, altura,
   *   legenda: { jpeg, largura, altura } | null } } }. Sem ele o laudo sai só com o roteiro do ONR. */
  function situacaoCamada(r) {
    if (r.situacao === "sem_dados") return { t: "sem valor", cor: CINZA };
    if (r.situacao !== "ok") return { t: "sem resposta", negrito: true, cor: AMBAR };
    if (r.alerta) return { t: "atenção", negrito: true, cor: VERMELHO, fundo: [0.99, 0.9, 0.88] };
    if (r.grupo === "Meio físico" || r.grupo === "Vegetação e biomassa") return { t: "dado", cor: CINZA };
    return r.n ? { t: "consta", negrito: true } : { t: "nada", cor: VERDE };
  }

  function textoQuando(iso) { return iso ? dataLocal(iso) : ND; }
  /* A camada que a última consulta não trouxe sai com a resposta da anterior e a data dela (M9), como os mapas (M7). */
  function textoCamada(r) {
    return r.texto + (r.consulta_em ? " Resposta da consulta de " + textoQuando(r.consulta_em) + "; a consulta seguinte não trouxe esta camada." : "");
  }

  var ALTURA_MAPA = 300;   // figura de mapa com título, fonte e nota
  /* Mapa do levantamento como figura: seta do norte e escala gráfica sobre a imagem; legenda recortada ao lado. */
  function figuraMapa(d, doc, im, titulo, fonte, largura_m, nota) {
    var lado = 215, altIm = lado * im.altura / im.largura, leg = im.legenda, wl = d.W - lado - 14;
    var escL = leg ? Math.min(wl / leg.largura, 0.8, altIm / leg.altura) : 0, km = fmt(largura_m / 1000, 0);
    d.figura(titulo, altIm, function (x, y) {
      doc.imagemJPEG(im.jpeg, x, y, lado, altIm);
      doc.retangulo(x, y, lado, altIm, { contorno: [0.4, 0.38, 0.36], espessura: 0.6 });
      norteEEscala(doc, x, y, lado, altIm, largura_m / lado);
      if (leg) doc.imagemJPEG(leg.jpeg, x + lado + 14, y, leg.largura * escL, leg.altura * escL);
      return altIm;
    }, { fonte: fonte, notas: [nota || "janela de " + km + " km × " + km + " km centrada no ponto da amostra (marcado no mapa); coordenadas geográficas, datum SIRGAS 2000."]
      .concat(im.consulta_em ? ["imagem da consulta de " + textoQuando(im.consulta_em) + "; a consulta seguinte não trouxe este mapa."] : []) });
  }

  function secoesTerritorio(d, doc, tl, top, cit, fig) {
    var W = d.W, lev = tl.lev, ims = tl.imagens || {}, mun = lev.municipio, cfg = Territorio.config().mapas;
    var janela_m = 2 * cfg.janela_graus * 111320, terreno_m = 2 * cfg.terreno.raio_m;
    var servicos = cit.c("anm", "ibama", "ibgebdia", "sfb");
    d.subsecao("Levantamento automático das camadas no ponto");
    d.paragrafo("O aplicativo consultou, em " + textoQuando(lev.quando) + ", os serviços públicos que publicam as camadas do mapa do ONR e o " +
      "meio físico " + servicos + "; só as coordenadas saíram do aparelho" + (mun ? ". Município: " + mun.nome + " – " + mun.uf + " (IBGE " + mun.ibge + ")" : "") +
      ". " + Territorio.resumo(lev) + " O Quadro " + (d.contagem.Quadro + 1) + " traz o resultado de cada camada.");
    d.tabela([{ t: "Camada", w: 0.25 }, { t: "Situação", w: 0.15, a: "c" }, { t: "Resultado no ponto ou no raio indicado", w: 0.6 }],
      lev.resultados.map(function (r) {
        var sit = situacaoCamada(r);
        return [{ t: r.camada, negrito: true, cor: r.alerta ? VERMELHO : TINTA }, sit, { t: textoCamada(r), fundo: sit.fundo }];
      }), { tipo: "Quadro", titulo: "Situação das camadas públicas no ponto da amostra, em " + textoQuando(lev.quando),
        fonte: "serviços públicos consultados pelo aplicativo " + servicos + ".",
        notas: ["os serviços oficiais mudam e podem estar desatualizados ou fora do ar. O levantamento orienta a vistoria e não substitui a certidão de " +
          "matrícula, o mapa do ONR nem a consulta formal aos órgãos (INCRA, SICAR, IBAMA, IPHAN, ANM, FUNAI, ICMBio)."] });

    var cruz = Territorio.cruzarPedologia(lev.pedologia, top.codigo), sg = lev.soilgrids;
    if (ims.pedologia || cruz || sg) {
      d.subsecao("Solos: mapa do IBGE e SoilGrids", ims.pedologia ? ALTURA_MAPA : 0);
      if (ims.pedologia) figuraMapa(d, doc, ims.pedologia, ims.pedologia.titulo + " no entorno do ponto", ims.pedologia.fonte + " " + cit.c("ibgebdia") + ".", janela_m);
      if (cruz) d.paragrafo(cruz.texto);
      if (lev.pedologia && lev.pedologia.textura !== "—") d.paragrafo("Textura da unidade de mapeamento: " + lev.pedologia.textura + "; relevo: " + lev.pedologia.relevo + ".");
      if (sg) d.paragrafo(sg.texto + " Os valores vêm do SoilGrids " + cit.c("poggio") + ".");
    }

    if (ims.geologia || lev.geologia) {
      d.subsecao("Geologia do ponto", ims.geologia ? ALTURA_MAPA : 0);
      if (ims.geologia) figuraMapa(d, doc, ims.geologia, ims.geologia.titulo + " no entorno do ponto", ims.geologia.fonte + " " + cit.c("ibgebdia") + ".", janela_m);
      var g = lev.geologia;
      if (g) d.paragrafo("Unidade " + g.unidade + " (" + g.sigla + ")" + (g.litos.length ? ": " + g.litos.join(", ") : "; litologia não informada na carta") + ". Idade: " + g.tempo + ".");
      var geom = lev.resultados.filter(function (r) { return r.id === "geomorfologia" && r.situacao === "ok" && r.n; })[0];
      if (geom) d.paragrafo("Geomorfologia: " + geom.itens[0] + ".");
    }

    if (tl.terreno || ims.topografia || ims.declive) {
      d.subsecao("Relevo: mapa topográfico e mapa de declive", ims.topografia && ims.declive ? ALTURA_MAPA + 60 : ims.topografia || ims.declive ? ALTURA_MAPA : 0);
      var t = tl.terreno, larg = (W - 12) / 2;
      if (ims.topografia && ims.declive) {
        d.figura("Relevo no entorno do ponto: mapa topográfico (A) e mapa de declive (B)", larg + 44, function (x, y) {
          [ims.topografia, ims.declive].forEach(function (im, i) {
            var xi = x + i * (larg + 12), hi = larg * im.altura / im.largura;
            doc.imagemJPEG(im.jpeg, xi, y, larg, hi);
            doc.retangulo(xi, y, larg, hi, { contorno: [0.4, 0.38, 0.36], espessura: 0.6 });
            norteEEscala(doc, xi, y, larg, hi, terreno_m / larg);
            doc.texto(xi, y + larg + 12, (i ? "B – " : "A – ") + im.titulo, { tam: d.P, negrito: true });
            doc.texto(xi, y + larg + 23, i ? "classes de relevo pela declividade" : "altitude em cores, sombreado e curvas de nível", { tam: d.P });
          });
          var xs = x, yl = y + larg + 32, relevo = cfg.relevo;
          relevo.forEach(function (c, i) {
            var faixa = c.classe + " " + (i ? fmt(relevo[i - 1].ate, 0) : "0") + (c.ate === null ? "% ou mais" : "–" + fmt(c.ate, 0) + "%");
            var wf = 13 + doc.largura(faixa, 7.5) + 9;
            if (xs + wf > x + W) { xs = x; yl += 11; }
            doc.retangulo(xs, yl, 10, 8, { preencher: rgb255(c.cor), contorno: [0.5, 0.5, 0.5], espessura: 0.3 });
            doc.texto(xs + 13, yl + 7, faixa, { tam: 7.5 });
            xs += wf;
          });
          return yl + 12 - y;
        }, { fonte: ims.topografia.fonte + " " + cit.c("terrain") + "; declive pelo método de " + cit.n("horn") + ".",
          notas: ["janela de " + fmt(terreno_m / 1000, 0) + " km × " + fmt(terreno_m / 1000, 0) + " km centrada no ponto da amostra (marcado nos mapas). " +
            "O pixel do modelo digital de elevação é de dezenas de metros: microrrelevo, voçorocas e terraços não aparecem."] });
      } else if (ims.topografia || ims.declive) {
        var so = ims.topografia || ims.declive;   // um dos dois não chegou: o que chegou entra sozinho
        figuraMapa(d, doc, so, so.titulo + " no entorno do ponto", so.fonte + " " + cit.c("terrain") + (ims.topografia ? "." : "; declive pelo método de " + cit.n("horn") + "."), terreno_m);
      }
      if (t) {
        d.paragrafo(t.texto + (t.celulas_trocadas ? " Vale a regra do acabamento do SRTM: sai o ponto a mais de 100 m das oito vizinhas, e com ele o que a falha contaminou " +
          cit.c("slater2006") + "." : "") + " A posição na paisagem segue o índice de posição topográfica " + cit.c("weiss") + ". Confira o relevo na vistoria.");
        d.pares([
          ["Altitude no ponto", milhar(t.altitude_m) + " m (mínima de " + milhar(t.min_m) + " m e máxima de " + milhar(t.max_m) + " m na janela)"],
          ["Declive", fmt(t.declive_ponto_pct, 1) + "% no ponto; " + fmt(t.declive_medio_pct, 1) + "% de média num raio de " + fmt(cfg.terreno.raio_media_m, 0) + " m"],
          ["Classe de relevo (SiBCS)", t.classe_relevo],
          ["Orientação da vertente", t.orientacao],
          ["Posição na paisagem", t.posicao + "; índice de posição topográfica de " + fmt(t.tpi_m, 1) + " m"]
        ], { titulo: "Atributos do relevo no ponto da amostra", fonte: "calculado pelo aplicativo a partir do modelo digital de elevação " + cit.c("claro", "terrain") + "." });
      }
    }

    var bio = lev.biomassa, veg = lev.resultados.filter(function (r) { return r.id === "vegetacao" && r.n; })[0];
    if (ims.vegetacao || ims.ndvi || bio) {
      d.subsecao("Vegetação e biomassa", ims.vegetacao || ims.ndvi ? ALTURA_MAPA : 0);
      if (ims.vegetacao) figuraMapa(d, doc, ims.vegetacao, ims.vegetacao.titulo + " no entorno do ponto", ims.vegetacao.fonte + " " + cit.c("ibgebdia") + ".", janela_m);
      if (veg) d.paragrafo(veg.texto);
      if (ims.ndvi) figuraMapa(d, doc, ims.ndvi, ims.ndvi.titulo + " no entorno do ponto", ims.ndvi.fonte + " " + cit.c(refModis("didan", ims.ndvi.fonte)) + ".", janela_m);
      if (bio && bio.ndvi) d.paragrafo(bio.ndvi.texto);
      if (bio && bio.npp) d.paragrafo(bio.npp.texto);
      var temNdvi = !!(ims.ndvi || bio && bio.ndvi), temNpp = !!(bio && bio.npp);
      var rNdvi = bio && bio.ndvi || !ims.ndvi ? refNdvi(tl) : refModis("didan", ims.ndvi.fonte);
      var sobre = temNdvi && temNpp ? "O NDVI e a produção primária vêm de satélite (MODIS, com pixels de 250 m e de 500 m) e misturam o que há no pixel " + cit.c(rNdvi, refNpp(tl)) + "." :
        temNdvi ? "O NDVI vem de satélite (MODIS, com pixel de 250 m) e mistura o que há no pixel " + cit.c(rNdvi) + "." :
          temNpp ? "A produção primária vem de satélite (MODIS, com pixel de 500 m) e mistura o que há no pixel " + cit.c(refNpp(tl)) + "." : "";
      if (temNpp) sobre += " A biomassa anual é estimada pela produção primária líquida dividida pela fração de carbono da matéria seca, de 0,47 " + cit.c("ipcc") + ".";
      if (sobre) d.paragrafo(sobre);
    }
    if (tl.geo) secoesGeociencias(d, doc, tl, cit);
  }

  /* Geociências do ponto (GeoCiencias.levantar, com o IGRF na altitude do relevo): bacia e drenagem, campo magnético e índices
   * espectrais. Fonte sem resposta entra como limitação, com o motivo (docs/GEOCIENCIAS_FONTES.md). */
  var INDICES_LAUDO = [["ndvi", "NDVI", "(NIR − V)/(NIR + V), da banda oficial", "rouse"], ["evi", "EVI", "da banda oficial", "huete2002"],
    ["savi", "SAVI", "1,5 (NIR − V)/(NIR + V + 0,5)", "huete1988"], ["msavi", "MSAVI", "[2 NIR + 1 − √((2 NIR + 1)² − 8 (NIR − V))]/2", "qi"],
    ["nbr", "NBR", "(NIR − SWIR)/(NIR + SWIR), SWIR de 2,1 µm", "key"]];
  function dataDia(iso) { var p = String(iso || "").slice(0, 10).split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ND; }
  function secoesGeociencias(d, doc, tl, cit) {
    var g = tl.geo, ims = tl.imagens || {}, b = g.bacia || {}, m = g.magnetismo || {}, c = g.campo || {}, e = g.espectral || {};
    var cfg = Territorio.config().mapas, terreno_m = 2 * cfg.terreno.raio_m, km = fmt(terreno_m / 1000, 0);

    d.subsecao("Bacia hidrográfica e drenagem", ims.drenagem ? ALTURA_MAPA : 0);
    if (ims.drenagem) {
      figuraMapa(d, doc, ims.drenagem, "Drenagem da Base Hidrográfica Ottocodificada sobre o relevo, no entorno do ponto",
        ims.drenagem.fonte + " " + cit.c("ana_bho", "terrain") + ".", terreno_m,
        "janela de " + km + " km × " + km + " km centrada no ponto da amostra (cruz vermelha). Os trechos são mais espessos quanto maior a ordem " +
        "de Strahler; o que drena a ottobacia do ponto está em azul mais forte.");
    }
    if (b.situacao === "ok") {
      d.paragrafo(textoCamada(b) + " A divisão hidrográfica, a ottobacia e os atributos dos trechos vêm da Base Hidrográfica Ottocodificada " + cit.c("ana_bho") +
        ", e a ordem dos cursos d'água segue " + cit.n("strahler") + ". A base tem escala de 1:50.000 a 1:25.000: nascentes e canais menores podem faltar.");
    } else d.paragrafo(textoCamada(b) + (b.situacao === "falhou" ? " A bacia pode ser conferida no portal do SNIRH (ANA)." : ""));

    var largMag = ims.magnetismo ? ims.magnetismo.largura_m : 0;
    d.subsecao("Campo magnético", ims.magnetismo ? ALTURA_MAPA : 0);
    if (ims.magnetismo) {
      figuraMapa(d, doc, ims.magnetismo, "Anomalia magnética a 4 km de altitude na região do ponto", ims.magnetismo.fonte + " " + cit.c("emag2v3") + ".",
        largMag, "janela de cerca de " + fmt(largMag / 1000, 0) + " km centrada no ponto da amostra (círculo), na projeção de Mercator do serviço da " +
        "NOAA; escala gráfica válida no centro. A grade de 2 minutos de arco mostra estruturas regionais da crosta, não o ponto." +
        (ims.magnetismo.nota ? " " + ims.magnetismo.nota : ""));
    }
    d.paragrafo(textoCamada(m) + (m.situacao === "ok" ? " A anomalia vem da grade EMAG2v3 " + cit.c("emag2v3", "meyer2017") +
      ", que combina levantamentos de satélite, de navio e aéreos; ela descreve a crosta da região e não substitui um levantamento magnético no campo." : ""));
    d.paragrafo(c.texto + (c.situacao === "ok" ? " O campo principal foi calculado pelo aplicativo com o modelo IGRF-14 " + cit.c("igrf14") + "." : ""));

    d.subsecao("Índices espectrais da vegetação");
    if (e.situacao === "ok") {
      var linhas = INDICES_LAUDO.filter(function (x) { return e.medias && typeof e.medias[x[0]] === "number"; });
      var rEsp = refEspectral(tl), produto = rEsp === "didan" ? "MYD13Q1" : "MOD13Q1";
      d.paragrafo(textoCamada(e) + " As composições de 16 dias são do produto " + produto + ", do satélite " + (rEsp === "didan" ? "Aqua " : "Terra ") + cit.c(rEsp) +
        ", obtidas pelo serviço do ORNL DAAC " + cit.c("ornl") +
        "; a Tabela " + (d.contagem.Tabela + 1) + " traz cada índice com a fórmula e a referência.");
      d.tabela([{ t: "Índice", w: 0.12 }, { t: "Fórmula e referência", w: 0.46 }, { t: "Média", w: 0.14, a: "d" }, { t: "Mínimo", w: 0.14, a: "d" },
        { t: "Máximo", w: 0.14, a: "d" }],
      linhas.map(function (x) {
        return [{ t: x[1], negrito: true }, x[2] + " " + cit.c(x[3]), fmt(e.medias[x[0]], 2), fmt(e.minimos[x[0]], 2), fmt(e.maximos[x[0]], 2)];
      }), { titulo: "Índices espectrais do MODIS no pixel do ponto, de " + dataDia(e.de) + " a " + dataDia(e.ate),
        fonte: "calculado pelo aplicativo a partir do " + produto + " " + cit.c(rEsp, "ornl") + ".",
        notas: [e.n + (e.n === 1 ? " composição" : " composições") + " de 16 dias" + (e.sem_controle_qualidade ?
          ", sem a conferência de qualidade do pixel (a banda de confiabilidade não veio)" : " com confiabilidade boa ou marginal") +
          "; pixel de 250 m, que mistura o que há no entorno do ponto. V: vermelho; NIR: infravermelho próximo; SWIR: infravermelho médio."] });
    } else d.paragrafo(textoCamada(e));
    d.paragrafo("O WDVI " + cit.c("clevers") + " não foi calculado: ele exige a inclinação da linha do solo, medida no solo nu do próprio talhão, " +
      "e uma inclinação genérica daria um número sem base.");
  }

  // ------------------------------------------- condições meteorológicas --
  /* ctx.meteo: { coleta (GeoMeteo.coleta), revisao: { numero, resumo, criada_em, aprovada_em, produtos, auditoria } }, só com a
   * revisão aprovada pelo engenheiro (GeoMeteo.podeEmitir). ctx.coleta: a coleta sem consulta meteorológica. */
  var ORIGEM_HORA = { exif: "EXIF da fotografia", arquivo: "hora do arquivo da fotografia", informada: "informada por quem coletou",
    analise: "hora da análise no aparelho" };
  var ROT_ESTADO = { ok: "obtido", indisponivel: "indisponível", nao_conferida: "imagem não conferida", nao_cobre: "fora da cobertura",
    historico_nao_verificavel: "histórico não verificável", fora_da_area: "fora da área monitorada" };
  var ROT_VERIFICACAO = { localizacao: "Localização", cronologia: "Cronologia", unidade: "Unidade", cobertura: "Cobertura", procedencia: "Procedência" };
  var ROT_PRODUTO = { consulta: "Consulta", satelite: "Satélite", chuva: "Chuva", chuva_modelo: "Chuva estimada", avisos: "Avisos", seca: "Seca regional",
    agua_solo: "Água no solo" };
  var COR_AUDITORIA = { ok: VERDE, alerta: AMBAR, bloqueio: VERMELHO };
  function semToken(x) { return String(x === null || x === undefined ? "" : x).replace(/\{token\}/g, "[token pessoal omitido]"); }
  function coletaDe(ctx) { return (ctx.meteo && ctx.meteo.coleta) || ctx.coleta || null; }
  function meteoDe(ctx) { return ctx.meteo && ctx.meteo.revisao && ctx.meteo.revisao.produtos && ctx.meteo.coleta ? ctx.meteo : null; }
  function textoHoraColeta(col) {
    return Meteo.horaLocal(col.data_hora_utc, col.deslocamento_min) + " (" + Meteo.horaUTC(col.data_hora_utc) + ")";
  }
  function bytesDeDataURL(u) {
    var b = atob(String(u).slice(String(u).indexOf(",") + 1)), out = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
    return out;
  }
  function periodoChuva(w) { return Meteo.horaUTC(w.inicio) + " a " + Meteo.horaUTC(w.fim); }

  function secaoMeteo(d, doc, ctx, cit) {
    var mt = meteoDe(ctx), col = coletaDe(ctx);
    d.subsecao("Condições meteorológicas na coleta");
    if (!mt) {
      d.paragrafo("As condições meteorológicas na coleta não foram consultadas (sem internet ou consulta não feita no aplicativo)" +
        (col ? "; a coleta foi registrada em " + textoHoraColeta(col) : "") + ". Este laudo não faz afirmação sobre o tempo no momento da coleta.");
      return;
    }
    var rv = mt.revisao, p = rv.produtos, s = p.satelite || {}, ch = p.chuva || {}, av = p.avisos || {}, se = p.seca || {}, desl = col.deslocamento_min;
    var cm = p.chuva_modelo || null, ag = p.agua_solo || null;
    var fontes = cm || ag ? cit.c("ana", "inmet", "inpe", "nasa_power", "noaa") : cit.c("ana", "inmet", "inpe", "noaa"), nQ = d.contagem.Quadro;
    d.paragrafo("As condições meteorológicas foram consultadas no ponto da amostra e para o instante da coleta, " + textoHoraColeta(col) +
      ", em fontes oficiais " + fontes + ". A consulta gerou a revisão " + rv.numero + ", conferida pela auditoria automática e aprovada pelo " +
      "engenheiro responsável antes da emissão. O Quadro " + (nQ + 1) + " identifica a revisão e o Quadro " + (nQ + 2) +
      " traz cada produto com o lugar, o período e a fonte.");
    d.pares([
      ["Instante de referência (coleta)", textoHoraColeta(col) + (col.fuso ? "; fuso " + col.fuso : "")],
      ["Origem da hora da coleta", ORIGEM_HORA[col.origem_hora] || "não registrada"],
      ["Ponto consultado", coordenadas(col.lat, col.lon).gms + " (" + fmt(col.lat, 5) + ", " + fmt(col.lon, 5) + ")"],
      ["Consulta às fontes", Meteo.horaUTC(p.consultado_em)],
      ["Revisão", rv.numero + (rv.aprovada_em ? ", aprovada em " + Meteo.horaUTC(rv.aprovada_em) : ", não aprovada")],
      ["Resumo SHA-256 das evidências", rv.resumo]
    ], { titulo: "Revisão das condições meteorológicas usada neste laudo", fonte: "registro da consulta no aplicativo " + cit.c("claro") + "." });

    if (s.estado === "ok" && s.imagem && s.imagem.recorte) {
      var jpeg = bytesDeDataURL(s.imagem.recorte), dim = GeoPDF.dimensoesJPEG ? GeoPDF.dimensoesJPEG(jpeg) : { largura: 1, altura: 1 };
      var lado = 230, alt = lado * dim.altura / dim.largura;
      d.figura("Imagem infravermelha do GOES-19 (canal 13) no entorno do ponto, cena de " + Meteo.horaUTC(s.cena.inicio) + " a " +
        Meteo.horaUTC(s.cena.fim).slice(11), alt, function (x, y) {
        doc.imagemJPEG(jpeg, x, y, lado, alt);
        doc.retangulo(x, y, lado, alt, { contorno: [0.4, 0.38, 0.36], espessura: 0.6 });
        var xt = x + lado + 14, wt = d.W - lado - 14, yy = y + 10;
        [["Cena (S3 da NOAA)", s.cena.chave], ["Imagem (CPTEC/INPE)", s.imagem.url], ["Georreferência", s.imagem.perfil + "; pixel " + fmt(s.imagem.px.x, 1) + ", " + fmt(s.imagem.px.y, 1)]]
          .forEach(function (par) {
            doc.texto(xt, yy, par[0], { tam: d.P, negrito: true }); yy += d.LHP;
            doc.quebrar(par[1], wt, d.P).forEach(function (l) { doc.texto(xt, yy, l, { tam: d.P }); yy += d.LHP; });
            yy += 4;
          });
        return Math.max(alt, yy - y);
      }, { fonte: "imagem realçada do canal 13 " + cit.c("inpe") + " para a cena GOES-19 ABI " + cit.c("noaa") + "; recorte e marcação pelo aplicativo " + cit.c("claro") + ".",
        notas: ["recorte de ±" + fmt(s.imagem.retangulo.meia_graus, 0) + "° em torno do ponto da amostra (círculo vermelho); temperatura de brilho em °C na faixa abaixo da imagem. " +
          "Nuvens frias indicam topo de nuvem alto; a imagem não sustenta, sozinha, afirmação de tempo severo no talhão."] });
    }

    var linhas = [];
    linhas.push([{ t: "Imagem de satélite", negrito: true }, ROT_ESTADO[s.estado] || s.estado || ND,
      s.cena ? Meteo.textoSatelite(s) : "Consulta indisponível (" + (s.motivo || "sem motivo") + ").",
      semToken((s.fontes || []).join(" "))]);
    if (ch.estado === "ok") {
      [["h24", "24 h"], ["h72", "72 h"]].forEach(function (k) {
        var w = ch[k[0]];
        linhas.push([{ t: "Chuva nas " + k[1] + " anteriores", negrito: true }, w.completa ? "série completa" : "série incompleta",
          "Estação " + ch.estacao.codigo + " – " + ch.estacao.nome + " (" + ch.estacao.uf + "), a " + fmt(ch.estacao.distancia_km, 1) + " km do ponto; " +
          Meteo.origemChuva(ch) + "; " + periodoChuva(w) + ": " + w.texto + " (" + w.recebidas + " de " + w.esperadas + " leituras horárias, em " + ch.unidade + ")." +
          (ch.nota ? " Observação: " + semToken(ch.nota) + "." : ""),
          semToken((ch.fontes || []).join(" "))]);
      });
    } else {
      linhas.push([{ t: "Chuva antes da coleta", negrito: true }, ROT_ESTADO[ch.estado] || ND, Meteo.textoChuva(ch), semToken((ch.fontes || []).join(" "))]);
    }
    if (cm && cm.estado === "ok") {
      [["h24", "24 h"], ["h72", "72 h"]].forEach(function (k) {
        var w = cm[k[0]];
        linhas.push([{ t: "Chuva estimada nas " + k[1] + " anteriores", negrito: true }, w.completa ? "estimativa, série completa" : "estimativa, série incompleta",
          "Modelo " + (cm.modelos && cm.modelos.length ? cm.modelos.join("/") : "GEOS-IT/MERRA-2") + " pela NASA POWER (" + cm.produto + ") na célula de " + cm.resolucao +
          " que contém o ponto; não é medição no talhão; " + periodoChuva(w) + ": " + w.texto + " (" + w.recebidas + " de " + w.esperadas + " horas, em " + cm.unidade + ").",
          (cm.fontes || []).join(" ")]);
      });
    } else if (cm) {
      linhas.push([{ t: "Chuva estimada (modelo)", negrito: true }, ROT_ESTADO[cm.estado] || ND, Meteo.textoChuvaModelo(cm), (cm.fontes || []).join(" ")]);
    }
    if (ag) {
      linhas.push([{ t: "Água no solo (série POWER)", negrito: true }, ag.estado === "ok" ? "série obtida" : ROT_ESTADO[ag.estado] || ND,
        ag.estado === "ok" ? Meteo.textoAguaSolo(ag) + " O balanço está na seção da água no solo." : (ag.motivo || "Consulta indisponível."), semToken((ag.fontes || []).join(" "))]);
    }
    linhas.push([{ t: "Avisos do INMET", negrito: true }, ROT_ESTADO[av.estado] || ND,
      av.estado === "ok" && !(av.aplicaveis || []).length ? "Nenhum aviso válido no horário da coleta cobria o ponto (histórico do feed desde " +
        (av.cobertura && av.cobertura.inicio_mais_antigo ? Meteo.horaUTC(av.cobertura.inicio_mais_antigo) : ND) + ")." :
        (av.aplicaveis || []).length ? (av.aplicaveis.length + (av.aplicaveis.length > 1 ? " avisos aplicáveis: " : " aviso aplicável: ") +
          av.aplicaveis.map(function (a) { return a.evento + " (" + a.severidade + "), válido de " + Meteo.horaUTC(a.inicio) + " a " + Meteo.horaUTC(a.fim) + ", " + a.identificador; }).join("; ") + "." +
          (av.estado !== "ok" ? " " + (av.motivo || "") + "; a ausência de outros avisos não é afirmada." : "")) :
        "A ausência de aviso não é afirmada (" + (av.motivo || "consulta indisponível") + ").",
      semToken((av.fontes || []).join(" "))]);
    linhas.push([{ t: "Seca regional", negrito: true }, ROT_ESTADO[se.estado] || ND,
      se.estado === "ok" ? se.rotulo + " no ponto (condição regional do mês de referência), edição de " + se.edicao.nome + " publicada em " +
        Meteo.horaUTC(se.edicao.publicada_em).slice(0, 10) + "." : Meteo.textoSeca(se), semToken((se.fontes || []).join(" "))]);
    d.tabela([{ t: "Produto", w: 0.17 }, { t: "Situação", w: 0.135, a: "c" }, { t: "Resultado no ponto e período", w: 0.335 }, { t: "Fonte e identificadores", w: 0.36 }],
      linhas, { tipo: "Quadro", titulo: "Condições meteorológicas no ponto e no instante da coleta (revisão " + rv.numero + ")",
        fonte: (cm || ag ? "NOAA, CPTEC/INPE, INMET, NASA POWER e ANA " : "NOAA, CPTEC/INPE, INMET e ANA ") + fontes + ", consultados pelo aplicativo " + cit.c("claro") + ".",
        notas: ["horários em UTC; a hora local da coleta está no quadro anterior. A previsão do tempo não entra no laudo." +
          (cm ? " A chuva estimada é de modelo, em célula de cerca de 55 km × 70 km; só a chuva medida na estação sustenta afirmação sobre o talhão." : "")] });

    if ((av.aplicaveis || []).length) {
      d.subsubsecao("Avisos oficiais aplicáveis no horário da coleta");
      av.aplicaveis.forEach(function (a) {
        d.paragrafo("Aviso " + a.identificador + " do INMET: " + a.evento + " (" + a.severidade + "), emitido em " + Meteo.horaLocal(a.emitido, desl) +
          ", válido de " + Meteo.horaLocal(a.inicio, desl) + " a " + Meteo.horaLocal(a.fim, desl) + ". Área: " + a.area + ". Texto oficial: " + a.texto +
          " Fonte: " + a.url + " " + cit.c("inmet") + ".");
      });
    }
    if (se.estado === "ok" && se.texto_uf) {
      d.paragrafo("Texto do Monitor de Secas para a unidade da federação, como publicado pela ANA " + cit.c("ana") + ": " + se.texto_uf.replace(/\s+/g, " ").trim());
    }

    var aud = rv.auditoria || [];
    d.subsubsecao("Auditoria automática e interpretação");
    var nb = aud.filter(function (a) { return a.resultado === "bloqueio"; }).length, na = aud.filter(function (a) { return a.resultado === "alerta"; }).length;
    d.paragrafo("A auditoria conferiu localização, cronologia, unidade, cobertura e procedência de cada produto: " + aud.length + " verificações, " +
      nb + " bloqueio" + (nb === 1 ? "" : "s") + " e " + na + " alerta" + (na === 1 ? "" : "s") + " (Quadro " + (d.contagem.Quadro + 1) + "). " +
      "A imagem de satélite não sustenta, sozinha, afirmação de tempo severo no talhão: nuvens frias são uma condição da nuvem, não um evento no local. " +
      "Tornado, granizo ou temporal só são citados quando um aviso oficial aplicável os cita. A classe de seca é regional, do mês de referência do Monitor, e não uma medição no talhão.");
    d.tabela([{ t: "Verificação", w: 0.17 }, { t: "Produto", w: 0.15 }, { t: "Resultado", w: 0.13, a: "c" }, { t: "Mensagem", w: 0.55 }],
      aud.map(function (a) {
        return [ROT_VERIFICACAO[a.verificacao] || a.verificacao, ROT_PRODUTO[a.produto] || a.produto,
          { t: a.resultado, negrito: true, cor: COR_AUDITORIA[a.resultado] || TINTA }, a.mensagem];
      }), { tipo: "Quadro", titulo: "Auditoria automática da revisão " + rv.numero, fonte: "verificações do aplicativo " + cit.c("claro") + "." });
    var lim = Meteo.limitacoes(p);
    d.subsubsecao("Limitações");
    if (lim.length) d.alineas(lim.map(function (l) { return semToken(l); }));
    else d.paragrafo("Nenhuma fonte ficou indisponível nesta revisão.");
  }

  // ------------------------------------------------- seções em módulos próprios --
  var UTIL = { fmt: fmt, pct: pct, dataDia: dataDia, NA: NA, ND: ND, MESES: MESES, MESES_ABNT: MESES_ABNT,
    VERDE: VERDE, AMBAR: AMBAR, VERMELHO: VERMELHO, CINZA: CINZA, ic: ic, munsell: munsell, matizMunsell: matizMunsell, nomeSiBCS: nomeSiBCS, emFrase: emFrase,
    dados: function () { return Motor.dados(); }, desempenho: Motor.desempenhoMedido, refNdvi: refNdvi };
  var SecaoAgua = LaudoAgua.criar(UTIL), SecaoSolo = LaudoSolo.criar(UTIL), SecaoCruza = LaudoCruzamentos.criar(UTIL), SecaoHorta = LaudoHortalicas.criar(UTIL);
  function correcaoDe(ctx) { return Motor.recomendar(ctx.res, ctx.cultura || ctx.res.culturas[0].nome, ctx.analise || {}, P.numero(ctx.prnt) || 80, 20); }
  var SecaoImovel = LaudoImovel.criar(Object.assign({ agua: SecaoAgua, rgb255: rgb255, nomeComum: nomeComum, norteEEscala: norteEEscala, correcao: correcaoDe }, UTIL));
  var SecaoCriterios = LaudoCriterios.criar(Object.assign({ motor: Motor }, UTIL));
  var SecaoMemorial = LaudoMemorial.criar(Object.assign({ cruzamentos: SecaoCruza, hortalicas: SecaoHorta, correcao: correcaoDe, contraprova: SecaoCriterios.contraprova }, UTIL));

  /* Quadro dos oito mapas do território: no laudo ou ausente, com o motivo (docs/AGUA_SOLO_ESPEC.md, M4 e L4).
   * ctx.mapas é a situação calculada pelo app (Territorio.situacaoMapas); sem ela, vale o levantamento que veio no ctx. */
  var TEXTO_MAPAS = {
    ok: "Os oito mapas do território estão neste laudo.",
    parcial: "Parte dos mapas do território está neste laudo; os demais não chegaram.",
    tempo_esgotado: "O laudo esperou o levantamento por até dois minutos e saiu com os mapas que chegaram até ali.",
    sem_internet: "Os mapas do território dependem de internet, que faltou no levantamento deste ponto.",
    falhou: "Os serviços públicos de mapas não responderam no levantamento deste ponto.",
    sem_coordenadas: "Sem coordenadas não há mapa do território: registre a posição na próxima coleta.",
    nao_levantado: "O levantamento automático das camadas e dos mapas do território não foi feito para este ponto. Com internet, o aplicativo consulta os serviços públicos pela posição da " +
      "amostra e inclui o resultado no laudo."
  };
  function quadroMapas(d, ctx, cit, temPonto) {
    var m = ctx.mapas || Territorio.situacaoMapas(ctx.territorio ? Object.assign({ situacao: "pronto" }, ctx.territorio) : null,
      { coordenadas: temPonto, online: true, automatico: true });
    var faltam = {};
    m.faltam.forEach(function (f) { faltam[f.chave] = f.motivo; });
    d.subsecao("Mapas do território");
    d.paragrafo(TEXTO_MAPAS[m.estado] + (m.origem === "salvo" && m.salvo_em ? " Eles foram restaurados do banco do aparelho, salvos em " + dataLocal(m.salvo_em) + "." : "") +
      (m.faltam.length && m.presentes.length ? " Para completar, abra a análise com internet e emita o laudo de novo." : ""));
    d.tabela([{ t: "Mapa", w: 0.5 }, { t: "Situação", w: 0.14, a: "c" }, { t: "Motivo da ausência", w: 0.36 }],
      Territorio.ORDEM_MAPAS.map(function (k) {
        var fora = Object.prototype.hasOwnProperty.call(faltam, k);
        return [{ t: Territorio.TITULOS_MAPAS[k] || k, negrito: !fora }, fora ? { t: "ausente", cor: AMBAR, negrito: true } : { t: "no laudo", cor: VERDE, negrito: true }, fora ? faltam[k] : "–"];
      }), { tipo: "Quadro", titulo: "Mapas do território no laudo e motivo de cada ausência", tam: 9, fonte: "registro do levantamento no aplicativo " + cit.c("claro") + "." });
  }

  // ----------------------------------------------------------- laudo PDF --
  /*
   * Laudo de triagem no formato de relatório técnico da ABNT NBR 10719: folha de rosto, resumo, sumário, introdução,
   * desenvolvimento, considerações finais, referências (NBR 6023) e formulário de identificação. Tabelas, quadros e
   * figuras seguem as normas de apresentação tabular do IBGE; classes e unidades, o SiBCS e os métodos da Embrapa.
   * ctx: {res, cultura, analise, prnt, amostra, observacao, data (ISO), sha256, precisao_gps_m,
   *       sensibilidade (GeoPesquisa.sensibilidade), foto: {jpeg, largura, altura}, app (autor.json), territorio,
   *       mapas (Territorio.situacaoMapas), agua: { resultado (GeoAgua.avaliar), revisao: {numero, resumo}, produto (série que entrou) } }
   */
  function laudoPDF(ctx) {
    var res = ctx.res, e = res.entrada, app = ctx.app || {}, ix = P.indices(res), inc = res.incerteza;
    var top = res.classes[0], dom = res.grupos[0], cp = res.composicao, q = res.quimica, b = res.bioma, conf = res.confianca;
    var data = ctx.data || new Date().toISOString(), prnt = P.numero(ctx.prnt) || 80, analise = ctx.analise || {};
    var cultura = ctx.cultura || res.culturas[0].nome, rec = Motor.recomendar(res, cultura, analise, prnt, 20);
    var amostra = ctx.amostra || "sem identificação", nomeApp = app.app || "GeoMaker Solo", versao = app.versao || "";
    var temPonto = temCoordenadas(e), tl = territorioDe(ctx), mun = tl ? tl.lev.municipio : null;
    var codigo = codigoLaudo(ctx), rs = resumo(ctx), cit = Citador(app, data, letrasModis(tl)), ano = new Date(data).getFullYear();
    var umida = e.umidade === "umido", co = temPonto ? coordenadas(e.lat, e.lon) : null;
    var doc = GeoPDF.documento({ titulo: "Laudo de triagem de solo – " + amostra, autor: app.autor, data: data,
      assunto: "Classe provável (SiBCS): " + nomeSiBCS(top) + " · " + codigo, palavras: rs.palavras.join("; "), criador: nomeApp + " " + versao });
    var d = Diagramacao(doc), M = d.M, W = d.W, LH = d.LH;
    function doApp(complemento) { return "resultado do aplicativo " + nomeApp + " " + cit.c("claro") + (complemento ? ", " + complemento : "") + "."; }
    function proximo(tipo, n) { return tipo + " " + (d.contagem[tipo] + (n || 1)); }
    var solo = { d: d, ctx: ctx, res: res, ix: ix, cit: cit, doApp: doApp, proximo: proximo, amostra: amostra };

    // ---- folha de rosto (NBR 10719: entidade, projeto, título, subtítulo, código, autor, local e ano) ----
    d.centrado((app.entidade || "GeoMaker").toUpperCase(), { negrito: true });
    if (app.site) d.centrado(app.site);
    d.espaco(LH);
    d.centrado("Projeto " + nomeApp + ": triagem de solos por imagem");
    d.y = Math.max(d.y, 290);
    d.centrado("LAUDO DE TRIAGEM DE SOLO:", { negrito: true });
    d.centrado("amostra " + amostra + ", classe provável " + nomeSiBCS(top));
    d.espaco(LH);
    d.centrado("Código de identificação: " + codigo);
    d.y = Math.max(d.y, 470);
    if (app.autor) d.centrado(app.autor, { negrito: true });
    d.centrado("Autor do método e do aplicativo " + nomeApp);
    if (app.orcid) d.centrado("ORCID: " + (app.orcid_url || app.orcid));
    if (app.whatsapp) d.centrado("WhatsApp: " + app.whatsapp);
    d.y = d.BASE - (mun ? 2 : 1) * LH;
    if (mun) d.centrado(mun.nome + " – " + mun.uf);
    d.centrado(String(ano));

    // ---- resumo (NBR 6028) e sumário (NBR 6027) ----
    d.tituloCentral("RESUMO");
    d.linhas(rs.texto, { justificar: true, depois: LH });
    d.linhas("Palavras-chave: " + rs.palavras.join("; ") + ".");
    d.reservarSumario();
    d.nova();

    // ---- 1 introdução ----
    d.secao("Introdução");
    d.paragrafo("Este laudo registra a triagem da amostra de solo " + amostra + " pelo aplicativo " + nomeApp + ", versão " + versao + " " + cit.c("claro") +
      ". O objetivo é indicar a classe provável do solo no segundo nível categórico do Sistema Brasileiro de Classificação de Solos (SiBCS) " +
      cit.c("santos2025") + ", a partir da cor medida em fotografia e dos dados de campo, e orientar o planejamento da correção do solo para as culturas de interesse.");
    d.paragrafo("A triagem serve a quem precisa decidir, ainda no campo, onde descrever perfis, onde coletar amostras para o laboratório e que áreas " +
      "priorizar. Ela não substitui a descrição morfológica do perfil " + cit.c("santos2015") + " nem as análises físicas e químicas de laboratório " +
      cit.c("teixeira") + ", exigidas para a classificação definitiva e para a recomendação de corretivos e fertilizantes.");
    d.paragrafo("O documento segue a estrutura de relatório técnico da ABNT NBR 10719 " + cit.c("abnt10719") + ", com referências, citações, resumo, " +
      "sumário e numeração das seções conforme as normas correspondentes " + cit.c("abnt6023", "abnt10520", "abnt6028", "abnt6027", "abnt6024") +
      ". As tabelas seguem as normas de apresentação tabular do " + cit.n("ibge1993") + ", e a nomenclatura das classes de solo é a do SiBCS.");

    // ---- 2 material e métodos ----
    d.secao("Material e métodos");
    d.subsecao("Amostra e proveniência");
    d.paragrafo("O " + proximo("Quadro") + " reúne a identificação da amostra e as condições da coleta" +
      (ctx.foto && ctx.foto.jpeg ? ", e a " + proximo("Figura") + " mostra a fotografia analisada." : "."));
    d.pares([].concat([
      ["Amostra", amostra],
      ["Código do laudo", codigo],
      ctx.observacao ? ["Observações de campo", ctx.observacao] : null,
      coletaDe(ctx) ? ["Data e hora da coleta", textoHoraColeta(coletaDe(ctx)) + "; origem: " + (ORIGEM_HORA[coletaDe(ctx).origem_hora] || "não registrada")] : null,
      [coletaDe(ctx) ? "Data e hora da análise" : "Data e hora da fotografia", dataLocal(data) + " (" + dataUTC(data) + ")"],
      ["Coordenadas geográficas", co ? co.gms + " (" + co.decimal + ")" : "não informadas"],
      co ? ["Sistema geodésico", co.datum] : null,
      ["Precisão da posição", !co ? NA : ctx.precisao_gps_m !== null && ctx.precisao_gps_m !== undefined ?
        "± " + fmt(ctx.precisao_gps_m, 0) + " m (GNSS do aparelho)" : "não informada (coordenada digitada)"],
      mun ? ["Município", mun.nome + " – " + mun.uf + " (código IBGE " + mun.ibge + ")"] : null,
      ["Bioma", b.nome ? b.nome + (b.dentro ? "" : " (ponto a " + fmt(b.distancia_km, 0) + " km do limite)") + " " + cit.c("ibge2004") : "não identificado"],
      ["Estado de umidade", umida ? "amostra úmida" : "amostra seca"],
      ["Horizonte e profundidade", (ROT_HORIZONTE[e.horizonte] || "não informado") + (e.profundidade_cm !== null && e.profundidade_cm !== undefined ? "; " + fmt(e.profundidade_cm, 0) + " cm" : "")]
    ], SecaoSolo.respostas(res), [
      res.perfil ? ["Argila nos horizontes A e B", gKg(res.perfil.argila_a) + " e " + gKg(res.perfil.argila_b) + (e.transicao_abrupta ? "; transição em até 7,5 cm" : "")] :
        e.argila_a !== null || e.argila_b !== null ? ["Argila no horizonte " + (e.argila_a !== null ? "A" : "B"), gKg(e.argila_a !== null ? e.argila_a : e.argila_b)] : null,
      ["Correção de cor", SecaoSolo.correcaoDeCor(res)],
      ["Área analisada", pct(e.area) + " central da fotografia; " + milhar(res.pixels.validos) + " de " + milhar(res.pixels.total) + " pixels válidos (" + pct(ix.pixels_validos) + ")"],
      ["Método da classificação", "frequências medidas em perfis e modelo de árvores de decisão treinado neles" + (e.modelo_treinado ? ", com um modelo de fotos (TensorFlow) como mais uma informação" : "")],
      ["SHA-256 da fotografia", ctx.sha256 || ND],
      ["Versão", nomeApp + " " + versao + "; motor " + res.versao_motor]
    ]), { titulo: "Identificação e proveniência da amostra " + amostra, fonte: "dados informados no aplicativo por quem coletou a amostra e registros do aparelho." });

    if (ctx.foto && ctx.foto.jpeg) {
      var fw = ctx.foto.largura, fh = ctx.foto.altura, esc_ = Math.min(185 / fw, 185 / fh), pw = fw * esc_, ph = fh * esc_;
      d.figura("Fotografia da amostra " + amostra + ", área analisada e cores medidas", Math.max(ph, 150), function (x, y) {
        doc.imagemJPEG(ctx.foto.jpeg, x, y, pw, ph);
        doc.retangulo(x, y, pw, ph, { contorno: [0.4, 0.38, 0.36], espessura: 0.6 });
        var lado = Math.sqrt(e.area);
        doc.retangulo(x + pw * (1 - lado) / 2, y + ph * (1 - lado) / 2, pw * lado, ph * lado, { contorno: [1, 1, 1], espessura: 1 });
        var xc = x + pw + 18, wc = W - pw - 18;
        amostraDeCor(doc, xc, y + 2, "cor " + (umida ? "úmida" : "seca") + " (medida)", dom.medida);
        amostraDeCor(doc, xc, y + 46, "cor " + (umida ? "seca" : "úmida") + " (estimada)", umida ? dom.seca : dom.umida);
        doc.texto(xc, y + 102, "Grupos de cor da área analisada", { tam: d.P, negrito: true });
        var bx = xc;
        res.grupos.forEach(function (g) {
          doc.retangulo(bx, y + 108, wc * g.prop, 18, { preencher: rgb255(g.rgb) });
          bx += wc * g.prop;
        });
        doc.retangulo(xc, y + 108, wc, 18, { contorno: [0.4, 0.38, 0.36], espessura: 0.4 });
        doc.quebrar(res.grupos.map(function (g) { return pct(g.prop) + " " + munsell(g.medida.notacao); }).join("; "), wc, d.P).forEach(function (l, i) {
          doc.texto(xc, y + 138 + i * d.LHP, l, { tam: d.P });
        });
        return Math.max(ph, 150);
      }, { fonte: "fotografia feita por quem coletou a amostra; cores medidas pelo aplicativo " + nomeApp + " " + cit.c("claro") + ".",
        notas: ["o retângulo branco delimita a área de " + pct(e.area) + " da imagem usada na análise."] });
    }

    SecaoSolo.procedimento(solo);
    SecaoSolo.calibracoes(solo);

    // ---- 3 caracterização do local ----
    d.secao("Caracterização do local");
    d.subsecao("Localização e bioma");
    if (temPonto) {
      d.paragrafo("A amostra foi coletada em " + co.gms + " (" + co.decimal + ")" + (mun ? ", no município de " + mun.nome + " – " + mun.uf : "") +
        (b.nome ? (b.dentro ? ", no bioma " + b.nome : ", a " + fmt(b.distancia_km, 0) + " km do limite do bioma " + b.nome) : "") + " (" + proximo("Figura") +
        "). As coordenadas estão no sistema " + co.datum + ". A frequência das classes de solo em cada bioma entra na classificação.");
      d.figura("Localização da amostra " + amostra + " nos biomas do Brasil", 330, function (x, y) {
        var caixa = Mapa.desenharPDF(doc, x, y, W, 290, [{ lat: e.lat, lon: e.lon, cor: [0.75, 0.08, 0.08], rotulo: amostra }]);
        norteEEscala(doc, caixa.x, caixa.y, caixa.largura, caixa.altura, caixa.ptPorGrau ? 111320 / caixa.ptPorGrau : 0);
        return caixa.altura + 16 + Mapa.legendaPDF(doc, x, y + caixa.altura + 22, W);
      }, { fonte: cit.n("ibge2004") + "; ponto da amostra registrado no aplicativo.",
        notas: ["projeção cilíndrica equidistante; coordenadas geográficas, datum SIRGAS 2000; escala gráfica válida ao longo dos meridianos."] });
    } else d.paragrafo("As coordenadas não foram informadas: o mapa e o bioma não puderam ser usados, e a classificação usou só a imagem e os dados de campo. " +
      "Registre a posição pelo GNSS do aparelho na próxima coleta.");

    d.subsecao("Mapa do Registro de Imóveis (ONR): camadas a conferir");
    if (temPonto) {
      var onr = coordenadasONR(e.lat, e.lon);
      d.paragrafo("Antes de abrir trincheira, recomendar corretivo ou usar este laudo para crédito, convém conferir o ponto no mapa público do " +
        "registro de imóveis " + cit.c("onr") + ", que cruza o registro com camadas oficiais. A busca é por latitude e longitude (" + onr.decimal +
        "), e as camadas do " + proximo("Quadro") + " ficam em Temas complementares e Base cadastral.");
      d.tabela([{ t: "Camada (fonte)", w: 0.27 }, { t: "O que conferir no ponto", w: 0.3 }, { t: "Por que importa para esta amostra", w: 0.43 }],
        CAMADAS_ONR.map(function (c) {
          return [{ t: c[0], negrito: true }, c[1], c[2].replace(/ \(Lei ([\d.]+)\/(\d{4})\)/g, function (_, n, a) { return ", conforme a Lei nº " + n + " " + cit.c("brasil" + a); })];
        }), { tipo: "Quadro", titulo: "Camadas do mapa do registro de imóveis a conferir no ponto da amostra", fonte: "elaborado a partir de " + cit.n("onr") + " e da legislação citada.",
          notas: ["o ONR não responde pelas camadas de terceiros: confirme na fonte (INCRA, SICAR, IBAMA, IPHAN, ANM, FUNAI, ICMBio). A consulta não substitui a certidão de matrícula."] });
    } else d.paragrafo("Sem coordenadas não há como conferir o ponto no mapa do registro de imóveis " + cit.c("onr") + ". Registre a posição na próxima coleta.");
    quadroMapas(d, ctx, cit, temPonto);
    if (tl) secoesTerritorio(d, doc, tl, top, cit);
    if (temPonto || meteoDe(ctx)) secaoMeteo(d, doc, ctx, cit);

    // ---- 4 resultados ----
    d.secao("Resultados");
    d.subsecao("Cor do solo");
    d.paragrafo("A " + proximo("Tabela") + " traz a cor Munsell do grupo de cor predominante, e a " + proximo("Tabela", 2) + ", os grupos de cor da área analisada. " +
      "Os índices derivados da cor estão no " + proximo("Quadro") + ".");
    var cores = umida ? [["Medida (úmida)", dom.medida], ["Seca (estimada)", dom.seca]] : [["Medida (seca)", dom.medida], ["Úmida (estimada)", dom.umida]];
    d.tabela([{ t: "Estado", w: 0.3 }, { t: "Notação Munsell", w: 0.22 }, { t: "Matiz", w: 0.1, a: "d" }, { t: "Valor", w: 0.1, a: "d" }, { t: "Croma", w: 0.1, a: "d" }, { t: "Amostra de cor", w: 0.18, a: "c" }],
      cores.map(function (c) {
        return [c[0], { t: munsell(c[1].notacao), negrito: true }, matizMunsell(c[1].h), fmt(c[1].v, 1), fmt(c[1].c, 1), { t: "", fundo: rgb255(c[1].rgb) }];
      }), { titulo: "Cor Munsell do grupo de cor predominante da amostra " + amostra, fonte: doApp("a partir da fotografia"),
        notas: ["matiz, valor e croma antes do arredondamento para a ficha mais próxima da carta, que dá a notação."] });
    d.tabela([{ t: "Grupo", w: 0.12, a: "c" }, { t: "Área (%)", w: 0.13, a: "d" }, { t: "Munsell medida", w: 0.2 }, { t: "Munsell úmida", w: 0.2 }, { t: "L*", w: 0.11, a: "d" }, { t: "a*", w: 0.12, a: "d" }, { t: "b*", w: 0.12, a: "d" }],
      res.grupos.map(function (g, i) {
        return [{ t: String(i + 1), fundo: rgb255(g.rgb), cor: g.lab[0] < 50 ? [1, 1, 1] : TINTA }, fmt(100 * g.prop, 0), munsell(g.medida.notacao), munsell(g.umida.notacao),
          fmt(g.lab[0], 1), fmt(g.lab[1], 1), fmt(g.lab[2], 1)];
      }), { titulo: "Grupos de cor da área analisada, com a cor Munsell e as coordenadas CIELAB", fonte: doApp("a partir da fotografia") });
    d.pares([
      ["Índice de avermelhamento", fmt(res.indice_avermelhamento.valor, 1) + ": " + alinea(res.indice_avermelhamento.interpretacao, true)],
      ["Matéria orgânica pela cor", res.materia_organica_cor],
      ["Mosqueados", res.mosqueado ? "sim: cores variegadas (favorece Plintossolos e Gleissolos)" : "não detectados"],
      ["Diferença entre a cor medida e a ficha", fmt(ix.delta_e2000_ficha, 2) + " (CIEDE2000 até a ficha Munsell mais próxima; abaixo de 3 é muito boa)"]
    ], { titulo: "Índices derivados da cor", fonte: doApp() });

    SecaoSolo.classificacao(solo);
    SecaoCriterios.secao(solo);
    SecaoSolo.incerteza(solo);
    SecaoSolo.sensibilidade(solo);

    d.subsecao("Composição provável do solo");
    d.paragrafo("A " + proximo("Figura") + " e a " + proximo("Tabela") + " apresentam a composição granulométrica e os atributos químicos prováveis. " + SecaoSolo.textoComposicao(solo));
    d.figura("Composição granulométrica provável: frações e posição no triângulo textural", 200, function (x, y) {
      barraGranulometrica(doc, x, y, W, cp);
      var h = trianguloTextural(doc, x + (W - 190) / 2, y + 44, 190, cp);
      return 44 + h + 6;
    }, { fonte: doApp(), notas: [(cp.argila.min === cp.argila.max ? "a argila é a informada para o horizonte" : "o traço sobre o triângulo é a faixa provável de argila") +
      "; as linhas tracejadas são os limites dos grupamentos texturais (150, 350 e 600 g/kg de argila)."] });
    // com laboratório da mesma camada, o valor medido fica ao lado da estimativa
    var med = SecaoCriterios.medidas(ctx), COR_FAIXA = { abaixo: AMBAR, dentro: VERDE, acima: AMBAR };
    var linhaComp = function (nome, estimativa, faixa, unidade, id, casas, vezes) {
      var l = med && med[id], celulas = [nome, estimativa, faixa, unidade];
      return !med ? celulas : celulas.concat(l ? [fmt(vezes * l.valor, casas), { t: SecaoCriterios.NA_FAIXA[l.situacao], negrito: true, cor: COR_FAIXA[l.situacao] }] : [ND, NA]);
    };
    d.tabela(med ? [{ t: "Atributo", w: 0.29 }, { t: "Estimativa", w: 0.14, a: "d" }, { t: "Faixa provável", w: 0.16, a: "d" }, { t: "Unidade", w: 0.14, a: "c" }, { t: "Laboratório", w: 0.15, a: "d" }, { t: "Situação", w: 0.12, a: "c" }] :
      [{ t: "Atributo", w: 0.38 }, { t: "Estimativa", w: 0.18, a: "d" }, { t: "Faixa provável", w: 0.22, a: "d" }, { t: "Unidade", w: 0.22, a: "c" }],
      [linhaComp("Argila", fmt(10 * cp.argila.est, 0), cp.argila.min === cp.argila.max ? "informada" : fmt(10 * cp.argila.min, 0) + "–" + fmt(10 * cp.argila.max, 0), "g/kg", "argila", 0, 10),
        linhaComp("Silte", fmt(10 * cp.silte.est, 0), fmt(10 * cp.silte.min, 0) + "–" + fmt(10 * cp.silte.max, 0), "g/kg"),
        linhaComp("Areia", fmt(10 * cp.areia.est, 0), fmt(10 * cp.areia.min, 0) + "–" + fmt(10 * cp.areia.max, 0), "g/kg"),
        linhaComp("Grupamento textural", { t: cp.grupo_textural, negrito: true }, NA, NA),
        linhaComp("Matéria orgânica", ND, fmt(10 * cp.mo.min, 0) + "–" + fmt(10 * cp.mo.max, 0), "g/kg", "mo", 0, 10),
        linhaComp("pH em água", ND, fmt(q.ph.min, 1) + "–" + fmt(q.ph.max, 1), NA, "ph", 1, 1),
        linhaComp("Saturação por bases (V)", fmt(q.v_pct.est, 0), fmt(q.v_pct.min, 0) + "–" + fmt(q.v_pct.max, 0), "%", "v_pct", 0, 1),
        linhaComp("Capacidade de troca de cátions (T)", fmt(q.ctc_t.est, 1), fmt(q.ctc_t.min, 1) + "–" + fmt(q.ctc_t.max, 1), "cmolc/dm³", "ctc_t", 1, 1),
        linhaComp("Saturação por alumínio (m)", fmt(q.m_pct.est, 0), fmt(q.m_pct.min, 0) + "–" + fmt(q.m_pct.max, 0), "%", "m_pct", 0, 1)],
      { titulo: "Composição granulométrica e atributos químicos prováveis do solo da amostra " + amostra, fonte: doApp("com as análises de laboratório reunidas em " + cit.n("bdsolos")),
        notas: [NOTA_SINAIS].concat(med ? ["laboratório: análise informada da camada de 0 a 20 cm; a CTC e a matéria orgânica vêm por dm³ de solo e a faixa é por kg, com folga de " + pct(Motor.dados().criterios_sibcs.aplicativo.folga_t) + " na comparação."] : []) });
    d.paragrafo(SecaoCriterios.fraseCamadas(res) + (med ? " " + SecaoCriterios.fraseMedidas(med) : ""));

    var mi = Territorio.mineralogia(top.codigo, tl ? tl.lev.pedologia : null, tl ? tl.lev.geologia : null, res.indice_avermelhamento.interpretacao);
    if (mi) {
      var colMi = [{ t: "Base da inferência", w: 0.3 }, { t: "Mineralogia provável", w: 0.7 }];
      var linMi = mi.itens.map(function (i) { return [{ t: i.base, negrito: true }, i.texto]; });
      var opMi = { tipo: "Quadro", titulo: "Mineralogia provável do solo da amostra " + amostra,
        fonte: "inferência do aplicativo " + nomeApp + " com base em " + cit.n("ker") + " e em " + cit.n("melo") + ".", notas: [mi.nota] };
      d.subsecao("Mineralogia provável");
      d.tabela(colMi, linMi, opMi);
    }

    // ---- 5 aptidão agrícola e correção do solo ----
    d.secao("Aptidão agrícola e correção do solo");
    d.subsecao("Aptidão agrícola");
    d.paragrafo("Em cada classe possível, a aptidão final da cultura é a menor entre a do solo e a do clima do bioma" + (b.nome ? " " + b.nome : "") + ". O " + proximo("Quadro") +
      " reúne todas as classes, cada uma com a sua chance: o nível é o que tem pelo menos metade da chance nele ou acima dele, e a coluna Chance soma as classes em que a aptidão é média ou alta." +
      (e.drenagem || e.profundidade_solo || e.textura ? " A drenagem, a profundidade e a textura informadas no campo valem no lugar das típicas de cada classe." : ""));
    d.tabela([{ t: "Cultura", w: 0.19 }, { t: "Solo", w: 0.1, a: "c" }, { t: "Clima", w: 0.1, a: "c" }, { t: "Final", w: 0.1, a: "c" }, { t: "Chance (%)", w: 0.1, a: "d" }, { t: "Restrições", w: 0.41 }],
      res.culturas.map(function (c) {
        return [{ t: c.nome, negrito: c.nome === cultura }, c.solo, c.clima || ND, { t: c.final, negrito: true, cor: COR_NIVEL[c.final] }, fmt(100 * c.chance, 0),
          c.motivos.join("; ").replace(/\(chance de (\d+%)\)/g, "($1)") || "sem restrição apontada"];
      }), { tipo: "Quadro", titulo: "Aptidão agrícola de " + res.culturas.length + " culturas para o solo e o clima do local", tam: 9, fonte: doApp(),
        notas: ["a porcentagem ao lado de uma restrição é a chance de ela existir, somada nas classes possíveis em que aparece; sem número, aparece em todas."].concat(
          b.nome ? [] : ["sinal convencional utilizado: ... dado não disponível (sem coordenadas, não há clima do bioma)."]) });

    d.subsecao("Correção do solo para " + nomeComum(cultura));
    var cal = rec.calagem;
    d.paragrafo("O " + proximo("Quadro") + " traz a correção e a adubação estimadas para " + nomeComum(cultura) + ". As doses servem para planejamento: a recomendação final " +
      "segue a análise química do solo e o boletim de recomendação do estado.");
    d.pares([
      ["Calagem", cal.dose_t_ha > 0 ? fmt(cal.dose_t_ha, 1) + " t/ha de calcário" + (cal.faixa_t_ha ? " (faixa provável de " + fmt(cal.faixa_t_ha[0], 1) + " a " + fmt(cal.faixa_t_ha[1], 1) + " t/ha)" : "") : "não necessária"],
      ["Como aplicar", cal.texto],
      ["Método", cal.formula + " (saturação por bases)"],
      ["Valores usados", "V1 = " + fmt(cal.v1, 0) + "%; V2 = " + cal.v2 + "%; T = " + fmt(cal.ctc_t, 1) + " cmolc/dm³; PRNT = " + fmt(cal.prnt, 0) + "%; profundidade de " + cal.profundidade_cm + " cm"],
      ["Origem dos dados", cal.origem + (infoAnalise(analise) ? " (" + infoAnalise(analise) + ")" : "")],
      ["Gessagem", rec.gessagem ? rec.gessagem.texto : "não indicada: " + rec.gessagem_motivo],
      ["pH ideal", fmt(rec.ph_ideal[0], 1) + " a " + fmt(rec.ph_ideal[1], 1)],
      ["N (kg/ha)", String(rec.npk.N)],
      ["P₂O₅ (kg/ha)", String(rec.npk.P2O5)],
      ["K₂O (kg/ha)", String(rec.npk.K2O)],
      ["Micronutrientes", rec.micronutrientes.join(", ")],
      ["Observação", rec.observacao]
    ], { titulo: "Correção do solo e adubação estimadas para " + nomeComum(cultura), fonte: doApp("com base em " + cit.n("raij") + " e em " + cit.n("sousa")) });
    SecaoCriterios.paragrafoCalagem(solo, rec);
    if (rec.manejo.length) {
      d.paragrafo("Manejo recomendado:", { depois: 3 });
      d.alineas(rec.manejo);
    }

    d.subsecao("Correção para as demais culturas aptas");
    var aptas = recomendacoes(res, analise, prnt).filter(function (x) { return x.apt.final === "Alta" || x.apt.final === "Média"; });
    if (aptas.length) {
      d.paragrafo("A " + proximo("Tabela") + " resume a correção estimada para as culturas de aptidão alta ou média.");
      d.tabela([{ t: "Cultura", w: 0.19 }, { t: "Aptidão", w: 0.1, a: "c" }, { t: "Calcário (t/ha)", w: 0.13, a: "d" }, { t: "Gesso (t/ha)", w: 0.12, a: "d" },
        { t: "N (kg/ha)", w: 0.18, a: "c" }, { t: "P₂O₅ (kg/ha)", w: 0.14, a: "c" }, { t: "K₂O (kg/ha)", w: 0.14, a: "c" }],
      aptas.map(function (x) {
        return [{ t: x.apt.nome, negrito: x.apt.nome === cultura }, { t: x.apt.final, cor: COR_NIVEL[x.apt.final] }, fmt(x.rec.calagem.dose_t_ha, 1),
          x.rec.gessagem ? fmt(x.rec.gessagem.dose_t_ha, 1) : NA, String(x.rec.npk.N), String(x.rec.npk.P2O5), String(x.rec.npk.K2O)];
      }), { titulo: "Correção do solo e adubação estimadas para as culturas de aptidão alta ou média", fonte: doApp(),
        notas: ["sinal convencional utilizado: .. não se aplica dado numérico (gessagem não indicada)."] });
    } else d.paragrafo("Nenhuma cultura tem aptidão alta ou média para esta classe de solo e este bioma.");

    // ---- 6 água no solo, evaporação e irrigação ----
    SecaoAgua.secao(d, doc, ctx, cit, temPonto);

    // ---- 7 imóvel, mapa síntese e divisão da área por melhor uso ----
    SecaoImovel.secao(d, doc, ctx, cit, temPonto);

    // ---- 8 análise integrada do solo ----
    SecaoCruza.secao(d, doc, ctx, cit);

    // ---- 9 hortaliças para horta escolar e agricultura familiar ----
    SecaoHorta.secao(d, doc, ctx, cit);

    // ---- 10 considerações finais ----
    var memorial = SecaoMemorial.preparar(ctx, cit);   // antes das referências: o apêndice vem depois delas
    d.secao("Considerações finais");
    d.paragrafo("A triagem indica " + nomeSiBCS(top) + " como a classe mais provável do solo da amostra " + amostra + ", com probabilidade de " + pct(top.prob) +
      " e confiança " + conf + (inc ? "; a classe se manteve em " + pct(inc.estabilidade, 1) + " das simulações de Monte Carlo" : "") + ". " +
      "Para " + nomeComum(cultura) + ", " + (cal.dose_t_ha > 0 ? "a calagem estimada é de " + fmt(cal.dose_t_ha, 1) + " t/ha de calcário." : "não há necessidade estimada de calagem."));
    d.paragrafo(SecaoCriterios.fraseFinal(ctx));
    d.paragrafo(SecaoAgua.fraseFinal(ctx, temPonto));
    d.paragrafo(SecaoImovel.fraseFinal(ctx, temPonto));
    d.paragrafo(SecaoCruza.fraseFinal(ctx));
    d.paragrafo(SecaoHorta.fraseFinal(ctx));
    d.paragrafo([{ t: SecaoMemorial.fraseFinal(memorial.r), negrito: memorial.r.falhas.length > 0 }]);
    if (res.alertas.length) {
      d.paragrafo("Alertas desta análise:", { depois: 3 });
      d.alineas(res.alertas);
    }
    d.paragrafo("Limites desta triagem: a fotografia mostra só a cor. As respostas de campo ajudam, mas a mineralogia, a atividade da argila, a saturação por bases e o contato com a rocha só se " +
      "confirmam no perfil e no laboratório. A classificação definitiva exige a descrição do perfil " + cit.c("santos2015") + " e a análise de laboratório " + cit.c("teixeira") +
      ". O acerto citado neste laudo foi medido com perfis descritos por pedólogos; quem não é da área tende a errar mais nas respostas de campo. As doses de corretivos e de adubos servem para planejamento.");
    d.paragrafo("O " + nomeApp + " é um projeto independente, sem vínculo com a Embrapa. " + (tl ? "O laudo foi gerado no aparelho; as camadas do ponto foram " +
      "consultadas em serviços públicos em " + textoQuando(tl.lev.quando) + ", e só as coordenadas" + (tl.geo ? " e a data da coleta" : "") +
      " saíram do aparelho." : "O laudo foi gerado no aparelho, sem internet."));

    // ---- referências (NBR 6023) ----
    d.tituloCentral("REFERÊNCIAS", { sumario: true });
    d.referencias(cit.lista());

    // ---- apêndice A: memorial de cálculo e verificação ----
    SecaoMemorial.desenhar(d, memorial, doApp());

    // ---- formulário de identificação (NBR 10719) ----
    d.tituloCentral("FORMULÁRIO DE IDENTIFICAÇÃO", { sumario: true });
    d.pares([
      ["Título e subtítulo", "Laudo de triagem de solo: amostra " + amostra + ", classe provável " + nomeSiBCS(top)],
      ["Código de identificação", codigo],
      ["Tipo de relatório", "Laudo técnico de triagem de solo por imagem"],
      ["Data", dataExtenso(data)],
      ["Projeto", "Projeto " + nomeApp + ": triagem de solos por imagem" + (app.projeto ? " (" + app.projeto + ")" : "")],
      ["Autor", (app.autor || "") + ", autor do método e do aplicativo " + nomeApp + (app.orcid ? "; ORCID " + app.orcid : "")],
      ["Entidade executora", (app.entidade || "GeoMaker") + (app.site ? "; " + app.site : "") + (app.whatsapp ? "; WhatsApp " + app.whatsapp : "")],
      ["Resumo", "Ver a página 2."],
      ["Palavras-chave", rs.palavras.join("; ") + "."],
      ["Número de páginas", String(d.totalDePaginas())],
      ["Integridade", "SHA-256 da fotografia: " + (ctx.sha256 || "não registrado")],
      ["Como citar o aplicativo", cit.lista(["claro"])[0].partes.join("")],
      ["Observações", "Triagem por imagem: não substitui a descrição do perfil no campo nem a análise de laboratório. Projeto independente, sem vínculo com a Embrapa."]
    ], { w1: 0.3 });

    d.finalizar({ capa: true, cabeca: nomeApp + " · Laudo " + codigo,
      pe: (app.autor || "") + (app.orcid ? " · ORCID " + app.orcid : "") + " · " + nomeApp + " " + versao });
    return doc.bytes();
  }

  // --------------------------------------------------- laudo em texto --
  /* Versão curta do laudo para mensagem (WhatsApp, Telegram, e-mail): autoria no início e no fim, código do laudo,
   * classes na grafia do SiBCS e granulometria em g/kg. O asterisco é o negrito do WhatsApp. */
  function laudoTexto(ctx) {
    var res = ctx.res, e = res.entrada, app = ctx.app || {}, ix = P.indices(res), inc = res.incerteza;
    var dom = res.grupos[0], cp = res.composicao, q = res.quimica, prnt = P.numero(ctx.prnt) || 80;
    var data = ctx.data || new Date().toISOString(), nomeApp = app.app || "GeoMaker Solo", temPonto = temCoordenadas(e);
    var cultura = ctx.cultura || res.culturas[0].nome, rec = Motor.recomendar(res, cultura, ctx.analise || {}, prnt, 20), L = [];
    var autoria = (app.autor || "") + (app.orcid ? " · ORCID " + app.orcid : "");
    L.push("*LAUDO DE TRIAGEM DE SOLO* – " + nomeApp + (app.versao ? " " + app.versao : ""));
    if (autoria) L.push("Autor do método e do aplicativo: " + autoria);
    L.push("Código do laudo: " + codigoLaudo(ctx));
    L.push("Amostra: " + (ctx.amostra || "sem identificação") + (ctx.observacao ? " · " + ctx.observacao : ""));
    L.push("Data: " + dataLocal(data));
    L.push("Local: " + (temPonto ? coordenadas(e.lat, e.lon).gms + " (" + fmt(e.lat, 5) + ", " + fmt(e.lon, 5) + "; SIRGAS 2000)" : "não informado") +
      (ctx.precisao_gps_m !== null && ctx.precisao_gps_m !== undefined ? " (GPS ±" + fmt(ctx.precisao_gps_m, 0) + " m)" : "") +
      " · Bioma: " + (res.bioma.nome || "não identificado") + " (IBGE)");
    L.push("Amostra " + (e.umidade === "umido" ? "úmida" : "seca") + " · textura " + (ROT_TEXTURA[e.textura] || "não informada") +
      " · horizonte " + (ROT_HORIZONTE[e.horizonte] || "não informado") + (e.profundidade_cm !== null && e.profundidade_cm !== undefined ? " · " + fmt(e.profundidade_cm, 0) + " cm" : ""));
    L.push("", "*Cor Munsell*");
    L.push("Predominante: " + munsell(dom.medida.notacao) + " (" + pct(dom.prop) + " da área) · úmida " + munsell(dom.umida.notacao) + " · seca " + munsell(dom.seca.notacao));
    L.push("Índice de avermelhamento " + fmt(res.indice_avermelhamento.valor, 1) + " – " + res.indice_avermelhamento.interpretacao);
    L.push("", "*Classe provável (SiBCS)*");
    res.classes.slice(0, 3).forEach(function (c, i) { L.push((i + 1) + ". " + nomeSiBCS(c) + " – " + pct(c.prob)); });
    L.push("Confiança: " + res.confianca);
    L.push.apply(L, SecaoSolo.linhasTexto(res));
    L.push(SecaoCriterios.linhaTexto(ctx));
    if (res.conjunto) L.push(res.conjunto.texto);
    if (res.perfil) L.push(res.perfil.texto);
    if (inc) {
      L.push("Monte Carlo (" + milhar(inc.n) + " simulações): estabilidade " + pct(inc.estabilidade, 1) + " (IC 95% " + ic(ix.ic95_estabilidade, 1) +
        "); probabilidade " + ic(inc.prob_intervalo) + "; entropia " + fmt(ix.entropia, 2));
    }
    if (ctx.sensibilidade) L.push("Sensibilidade: mesma classe em " + pct(ctx.sensibilidade.concordancia) + " dos " + ctx.sensibilidade.cenarios.length + " cenários (uma informação trocada ou retirada por vez)");
    L.push("", "*Composição provável*");
    L.push("Argila ~" + gKg(cp.argila.est) + " (" + faixaGKg(cp.argila.min, cp.argila.max) + ") · silte ~" + gKg(cp.silte.est) +
      " · areia ~" + gKg(cp.areia.est) + " · grupo " + cp.grupo_textural);
    L.push("MO " + faixaGKg(cp.mo.min, cp.mo.max) + " · pH " + fmt(q.ph.min, 1) + "–" + fmt(q.ph.max, 1) + " · V ~" + fmt(q.v_pct.est, 0) +
      "% · CTC ~" + fmt(q.ctc_t.est, 1) + " cmolc/dm³ · m ~" + fmt(q.m_pct.est, 0) + "%");
    L.push("", "*Culturas mais aptas:* " + res.culturas.slice(0, 6).map(function (c) { return c.nome + " (" + c.final + ")"; }).join(", "));
    L.push("", "*Correção para " + rec.cultura + "*");
    L.push("Calagem: " + rec.calagem.texto);
    L.push("Gessagem: " + (rec.gessagem ? rec.gessagem.texto : "não indicada: " + rec.gessagem_motivo + "."));
    L.push("NPK (kg/ha): N " + rec.npk.N + " · P₂O₅ " + rec.npk.P2O5 + " · K₂O " + rec.npk.K2O);
    L.push("Micronutrientes: " + rec.micronutrientes.join(", "));
    var tl = territorioDe(ctx);
    var mi = Territorio.mineralogia(res.classes[0].codigo, tl ? tl.lev.pedologia : null, tl ? tl.lev.geologia : null, null);
    if (mi) {
      L.push("", "*Mineralogia provável*");
      mi.itens.forEach(function (i) { L.push("- " + i.base + ": " + i.texto); });
    }
    if (tl) {
      var lev = tl.lev, cruz = Territorio.cruzarPedologia(lev.pedologia, res.classes[0].codigo);
      L.push("", "*Levantamento automático do ponto* (" + textoQuando(lev.quando) + ")");
      if (lev.municipio) L.push("Município: " + lev.municipio.nome + " – " + lev.municipio.uf + " (IBGE " + lev.municipio.ibge + ")");
      L.push(Territorio.resumo(lev));
      lev.resultados.filter(function (r) { return r.alerta; }).forEach(function (r) { L.push("- " + r.camada + ": " + textoCamada(r)); });
      if (cruz) L.push("Solos: " + cruz.texto);
      if (lev.soilgrids) L.push(lev.soilgrids.texto);
      if (tl.terreno) L.push("Relevo: " + tl.terreno.texto);
      if (lev.biomassa) L.push("Vegetação e biomassa: " + lev.biomassa.texto);
      if (tl.geo) {
        L.push("Bacia: " + textoCamada(tl.geo.bacia));
        L.push("Magnetismo: " + textoCamada(tl.geo.magnetismo));
        L.push("Campo principal: " + tl.geo.campo.texto);
        L.push("Índices espectrais: " + textoCamada(tl.geo.espectral));
      }
    }
    var mt = meteoDe(ctx);
    if (mt) {
      var rv = mt.revisao, pm = rv.produtos, col = mt.coleta;
      L.push("", "*Condições meteorológicas na coleta* (revisão " + rv.numero + (rv.aprovada_em ? ", aprovada" : "") + "; resumo " + rv.resumo.slice(0, 16) + "…)");
      L.push("Coleta: " + textoHoraColeta(col) + (col.origem_hora ? " · hora: " + ORIGEM_HORA[col.origem_hora] : ""));
      if (pm.satelite) L.push("Satélite: " + Meteo.textoSatelite(pm.satelite));
      if (pm.chuva) L.push("Chuva: " + semToken(Meteo.textoChuva(pm.chuva)));
      if (pm.chuva_modelo) L.push("Chuva estimada: " + Meteo.textoChuvaModelo(pm.chuva_modelo));
      if (pm.avisos) L.push("Avisos: " + Meteo.textoAvisos(pm.avisos, col.deslocamento_min));
      if (pm.seca) L.push(Meteo.textoSeca(pm.seca));
      Meteo.limitacoes(pm).forEach(function (l) { L.push("- " + semToken(l)); });
      L.push("Fontes: NOAA (GOES-19), CPTEC/INPE, INMET" + (pm.chuva_modelo || pm.agua_solo ? ", NASA POWER" : "") + " e ANA (Monitor de Secas).");
    }
    var linhaAgua = SecaoAgua.linhaTexto(ctx, temPonto);
    if (linhaAgua) L.push("", linhaAgua);
    var linhaImovel = SecaoImovel.linhaTexto(ctx, temPonto);
    if (linhaImovel) L.push("", linhaImovel);
    var linhasCruza = SecaoCruza.linhasTexto(ctx);
    if (linhasCruza.length) L.push.apply(L, [""].concat(linhasCruza));
    var linhasHorta = SecaoHorta.linhasTexto(ctx);
    if (linhasHorta.length) L.push.apply(L, [""].concat(linhasHorta));
    L.push("", SecaoMemorial.linhaTexto(ctx));
    if (temPonto) {
      L.push("", "*Registro de imóveis (ONR)*");
      L.push("Confira o ponto em mapa.onr.org.br (busca por latitude e longitude: " + coordenadasONR(e.lat, e.lon).decimal +
        "): CAR, Reserva Legal e APP, embargos, sítios arqueológicos, terras indígenas e UCs, antes de cavar ou corrigir o solo.");
    }
    if (res.alertas.length) {
      L.push("", "*Alertas*");
      res.alertas.forEach(function (a) { L.push("- " + a); });
    }
    L.push("", "Triagem por imagem: não substitui a descrição de campo nem a análise de laboratório. Projeto independente, sem vínculo com a Embrapa.");
    L.push("Como citar: " + Citador(app, data).lista(["claro"])[0].partes.join(""));
    L.push(nomeApp + " · " + (app.autor || "") + " · ORCID " + (app.orcid || "") + " · WhatsApp " + (app.whatsapp || ""));
    return L.join("\n");
  }

  // ---------------------------------------------- relatório de validação --
  /* Mesma apresentação do laudo (ABNT NBR 10719 e normas tabulares do IBGE), sem folha de rosto.
   * ctx: {metricas (GeoPesquisa.avaliar), registros, erros: [[arquivo, mensagem]], data, app} */
  function validacaoPDF(ctx) {
    var met = ctx.metricas, regs = ctx.registros || [], app = ctx.app || {}, data = ctx.data || new Date().toISOString();
    var nomeApp = app.app || "GeoMaker Solo", versao = app.versao || "", cit = Citador(app, data), c = met.classificacao;
    var doc = GeoPDF.documento({ titulo: "Relatório de validação – " + nomeApp, autor: app.autor, data: data,
      assunto: "Validação contra a classificação de referência", palavras: "validação; classificação de solos; SiBCS; exatidão; cor Munsell",
      criador: nomeApp + " " + versao });
    var d = Diagramacao(doc), W = d.W, LH = d.LH;
    var motor = regs.length ? regs[0].motor_versao : Motor.VERSAO_MOTOR;
    var nsim = regs.length && regs[0].n_simulacoes !== undefined ? regs[0].n_simulacoes : null;
    function doApp(complemento) { return "resultado do aplicativo " + nomeApp + " " + cit.c("claro") + (complemento ? ", " + complemento : "") + "."; }
    function proximo(tipo, n) { return tipo + " " + (d.contagem[tipo] + (n || 1)); }

    d.centrado((app.entidade || "GeoMaker").toUpperCase(), { negrito: true });
    d.espaco(LH / 2);
    d.centrado("RELATÓRIO DE VALIDAÇÃO:", { negrito: true });
    d.centrado("desempenho do aplicativo " + nomeApp + " contra a classificação de referência e a carta Munsell");
    d.espaco(LH / 2);
    if (app.autor) d.centrado(app.autor + (app.orcid ? " · ORCID " + app.orcid : ""), { negrito: true });
    d.centrado(dataExtenso(data), { depois: LH / 2 });

    d.secao("Lote avaliado");
    d.paragrafo("Este relatório compara os resultados do aplicativo " + nomeApp + " " + cit.c("claro") + " com a classificação de referência das amostras " +
      "(descrição de campo e análise de laboratório) e com a leitura da carta de cores, informadas na planilha do lote. O " + proximo("Quadro") + " identifica o lote.");
    d.pares([
      ["Amostras processadas", String(met.n_amostras)],
      ["Com classe de referência", c ? String(c.n) : "0"],
      ["Fotos não processadas", String((ctx.erros || []).length)],
      ["Data", dataLocal(data) + " (" + dataUTC(data) + ")"],
      ["Versão", nomeApp + " " + versao + "; motor " + motor + (nsim ? "; Monte Carlo com " + milhar(nsim) + " simulações por amostra" : "")]
    ], { titulo: "Identificação do lote de validação", fonte: "planilha do lote e registros do aplicativo." });

    d.secao("Classificação (SiBCS, 2º nível categórico)");
    if (c) {
      d.paragrafo("O " + proximo("Quadro") + " resume os índices de exatidão da classe mais provável do aplicativo frente à classe de referência " + cit.c("santos2025") +
        ". A " + proximo("Tabela") + " traz a matriz de confusão, e a " + proximo("Tabela", 2) + ", a exatidão por classe.");
      d.pares([
        ["Acurácia top-1", pct(c.acuracia_top1, 1) + " (IC 95% de Wilson: " + ic(c.ic95_top1, 1) + ")"],
        ["Acurácia top-3", pct(c.acuracia_top3, 1) + " (IC 95% de Wilson: " + ic(c.ic95_top3, 1) + ")"],
        ["Kappa de Cohen", fmt(c.kappa, 3) + ": concordância " + nivelKappa(c.kappa) + " " + cit.c("landis")],
        ["Acurácia no 1º nível (ordem)", pct(c.acuracia_ordem, 1) + " (IC 95% de Wilson: " + ic(c.ic95_ordem, 1) + ")"],
        ["Acurácia ponderada", pct(c.acuracia_ponderada, 1) + " (distância taxonômica: 1 mesma classe, 0,5 mesma ordem, 0 ordens diferentes)"],
        ["Kappa ponderado", fmt(c.kappa_ponderado, 3) + ": concordância " + nivelKappa(c.kappa_ponderado) + " " + cit.c("rossiter")],
        ["Escore de Brier", fmt(c.brier, 3) + " (1ª, 2ª, 3ª classe e demais; 0 = perfeito, 2 = pior; n = " + c.n_brier + ")"],
        ["ECE (calibração)", fmt(c.calibracao.ece, 3) + " (diferença média entre a probabilidade dada e a acurácia observada)"],
        ["Estabilidade média (Monte Carlo)", "acertos " + pct(c.estabilidade_media_acertos, 1) + "; erros " + pct(c.estabilidade_media_erros, 1)]
      ], { titulo: "Índices de exatidão da classificação", fonte: doApp("comparado à classe de referência do lote") });
      d.subsecao("Matriz de confusão");
      var rot = c.rotulos, wl = Math.min(0.12, 0.8 / rot.length), Dd = Motor.dados();
      d.tabela([{ t: "Referência", w: 1 - wl * rot.length }].concat(rot.map(function (r) { return { t: r, w: wl, a: "c" }; })),
        rot.map(function (r) {
          return [{ t: r, negrito: true }].concat(rot.map(function (p) {
            var v = c.matriz[r][p];
            return { t: String(v), negrito: r === p && v > 0, fundo: v ? (r === p ? [0.82, 0.93, 0.84] : [0.98, 0.86, 0.83]) : null };
          }));
        }), { titulo: "Matriz de confusão: classe de referência (linhas) e classe do aplicativo (colunas), em número de amostras",
          fonte: doApp("comparado à classe de referência do lote"), tam: rot.length > 10 ? 8 : undefined });
      d.subsecao("Exatidão por classe");
      d.tabela([{ t: "Símbolo", w: 0.11 }, { t: "Classe (SiBCS)", w: 0.35 }, { t: "n (ref.)", w: 0.1, a: "d" }, { t: "Exatidão do usuário (%)", w: 0.17, a: "d" },
        { t: "Exatidão do produtor (%)", w: 0.17, a: "d" }, { t: "F1", w: 0.1, a: "d" }],
      rot.map(function (r) {
        var pc = c.por_classe[r];
        return [{ t: r, negrito: true }, Dd && Dd.classes[r] ? String(Dd.classes[r].nome).toUpperCase() : r, String(pc.n_ref),
          pc.precisao === null || pc.precisao === undefined ? ND : fmt(100 * pc.precisao, 1),
          pc.revocacao === null || pc.revocacao === undefined ? ND : fmt(100 * pc.revocacao, 1),
          pc.f1 === null || pc.f1 === undefined ? ND : fmt(pc.f1, 2)];
      }), { titulo: "Exatidão do usuário (precisão), exatidão do produtor (revocação) e F1 por classe", fonte: doApp("comparado à classe de referência do lote"),
        notas: ["sinal convencional utilizado: ... dado numérico não disponível (classe sem amostras de referência ou nunca indicada pelo aplicativo)."] });
      var faixas = c.calibracao.faixas.filter(function (f) { return f.n; });
      if (faixas.length) {
        d.subsecao("Calibração (confiabilidade)");
        d.tabela([{ t: "Faixa de confiança (%)", w: 0.3 }, { t: "n", w: 0.14, a: "d" }, { t: "Confiança média (%)", w: 0.28, a: "d" }, { t: "Acurácia (%)", w: 0.28 }],
          faixas.map(function (f) { return [fmt(100 * f.de, 0) + "–" + fmt(100 * f.ate, 0), String(f.n), fmt(100 * f.confianca_media, 1), { t: fmt(100 * f.acuracia, 1), barra: f.acuracia }]; }),
          { titulo: "Calibração: confiança média e acurácia observada por faixa de probabilidade da classe mais provável", fonte: doApp(),
            notas: ["num classificador bem calibrado, a acurácia de cada faixa fica próxima da confiança média " + cit.c("guo") + "."] });
      }
    } else {
      d.paragrafo("Nenhuma amostra com classe_ref na planilha: só os resultados foram registrados. Preencha classe_ref (símbolo do SiBCS, como LV, PVA, RQ) para medir a acurácia.");
    }

    var estados = Object.keys(met.cor || {});
    if (estados.length) {
      d.secao("Cor Munsell comparada à carta");
      estados.forEach(function (estado) {
        var m = met.cor[estado], nome = estado === "umida" ? "úmida" : "seca";
        d.pares([
          ["Amostras com referência", String(m.n)],
          ["Acerto da página de matiz", pct(m.acerto_pagina_matiz, 1)],
          ["Erro médio", "matiz " + paginasDeMatiz(m) + "; valor " + fmt(m.erro_valor_medio, 2) + "; croma " + fmt(m.erro_croma_medio, 2)],
          ["Diferença CIEDE2000 (cor medida e ficha)", "média " + fmt(m.delta_e2000_medio, 2) + "; mediana " + fmt(m.delta_e2000_mediano, 2)]
        ], { titulo: "Cor Munsell (" + nome + ") do aplicativo comparada à leitura da carta", fonte: doApp("comparado à leitura da carta de cores " + cit.c("munsell")) });
      });
    }

    var comCoord = regs.filter(function (r) { return r.latitude !== null && r.latitude !== undefined && r.longitude !== null && r.longitude !== undefined; });
    if (comCoord.length) {
      d.secao("Mapa das amostras");
      var codigos = [];
      comCoord.forEach(function (r) { if (codigos.indexOf(r.classe_1) < 0) codigos.push(r.classe_1); });
      d.figura("Mapa das amostras do lote nos biomas do Brasil, com a classe indicada pelo aplicativo", 350, function (x, y) {
        var caixa = Mapa.desenharPDF(doc, x, y, W, 290, comCoord.map(function (r) {
          return { lat: Number(r.latitude), lon: Number(r.longitude), cor: Mapa.corDaClasse(r.classe_1, codigos), rotulo: comCoord.length <= 12 ? r.amostra : "" };
        }), { raio: comCoord.length > 30 ? 2 : 3 });
        norteEEscala(doc, caixa.x, caixa.y, caixa.largura, caixa.altura, caixa.ptPorGrau ? 111320 / caixa.ptPorGrau : 0);
        var yl = y + caixa.altura + 22;
        yl += Mapa.legendaPDF(doc, x, yl, W);
        var cx = x;
        codigos.forEach(function (cod) {
          var t = cod + " (classe do aplicativo)", w = 14 + doc.largura(t, 7.5) + 12;
          if (cx + w > x + W) { cx = x; yl += 12; }
          doc.circulo(cx + 4, yl - 2.5, 3.5, { preencher: Mapa.hexParaRGB(Mapa.corDaClasse(cod, codigos)) });
          doc.texto(cx + 11, yl, t, { tam: 7.5 });
          cx += w;
        });
        return yl + 6 - y;
      }, { fonte: cit.n("ibge2004") + "; coordenadas das amostras informadas na planilha do lote.",
        notas: ["projeção cilíndrica equidistante; coordenadas geográficas, datum SIRGAS 2000; escala gráfica válida ao longo dos meridianos."] });
    }

    d.secao("Amostras");
    d.tabela([{ t: "Amostra", w: 0.17 }, { t: "App", w: 0.08, a: "c" }, { t: "Prob. (%)", w: 0.09, a: "d" }, { t: "Estab. (%)", w: 0.09, a: "d" },
      { t: "Ref.", w: 0.08, a: "c" }, { t: "Certo?", w: 0.09, a: "c" }, { t: "Munsell úmida", w: 0.15 }, { t: "Ref. úmida", w: 0.13 }, { t: "Bioma", w: 0.12 }],
    regs.map(function (r) {
      var ref = String(r.classe_ref || "").trim().toUpperCase(), ok = ref ? r.classe_1 === ref : null;
      return [r.amostra || r.arquivo, r.classe_1, r.prob_1 === null || r.prob_1 === undefined ? ND : fmt(100 * r.prob_1, 0),
        r.estabilidade === null || r.estabilidade === undefined || r.estabilidade === "" ? ND : fmt(100 * r.estabilidade, 0), ref || ND,
        { t: ok === null ? NA : ok ? "sim" : "não", negrito: true, cor: ok === null ? CINZA : ok ? VERDE : VERMELHO },
        r.munsell_umida ? munsell(r.munsell_umida) : ND, r.munsell_umida_ref || ND, r.bioma || ND];
    }), { titulo: "Resultado do aplicativo e referência de cada amostra do lote", fonte: doApp("e planilha do lote"), tam: 9, notas: [NOTA_SINAIS] });

    if ((ctx.erros || []).length) {
      d.secao("Fotos não processadas");
      d.alineas(ctx.erros.map(function (x) { return x[0] + ": " + x[1]; }));
    }
    if (met.referencias_invalidas) {
      d.secao("Leituras da carta Munsell não reconhecidas");
      d.alineas(met.referencias_invalidas.map(function (x) { return (x[0] || "(sem nome)") + ", " + x[1] + ": " + x[2]; }));
    }
    d.secao("Método");
    d.paragrafo("A acurácia top-1 é a fração das amostras em que a classe mais provável do aplicativo é a de referência; na top-3, a referência está entre as " +
      "três primeiras. Os intervalos de confiança de 95% seguem o método de " + cit.n("wilson") + ", adequado a amostras pequenas. O kappa de " + cit.n("cohen") +
      " mede a concordância além do acaso e é interpretado pelas faixas de " + cit.n("landis") + ".");
    d.paragrafo("A precisão, a revocação e o F1 por classe saem da matriz de confusão. A exatidão do usuário é a precisão (das amostras que o aplicativo chamou " +
      "de X, quantas são X); a exatidão do produtor é a revocação (das amostras X da referência, quantas o aplicativo acertou). A acurácia no 1º nível é o acerto " +
      "da ordem do SiBCS " + cit.c("santos2025") + ". A acurácia e o kappa ponderados dão crédito parcial ao erro dentro da mesma ordem " + cit.c("rossiter") +
      ". O escore de Brier e o erro de calibração esperado (ECE) medem se as probabilidades do aplicativo são honestas " + cit.c("guo") + ".");
    d.paragrafo("Para estimar a acurácia sem viés, a validação deve usar amostragem probabilística, de preferência aleatória estratificada " + cit.c("brus") +
      ". Na cor, comparam-se a página de matiz, o valor e o croma da cor úmida estimada com os lidos na carta, e calcula-se a diferença CIEDE2000 " + cit.c("sharma") +
      " entre a cor medida e a ficha de referência quando a fotografia foi feita no mesmo estado de umidade. As tabelas seguem as normas de apresentação tabular do " +
      cit.n("ibge1993") + ", e o relatório, a ABNT NBR 10719 " + cit.c("abnt10719") + ".");
    d.tituloCentral("REFERÊNCIAS", { novaPagina: false });
    d.referencias(cit.lista());
    d.finalizar({ cabeca: nomeApp + " · Relatório de validação",
      pe: (app.autor || "") + (app.orcid ? " · ORCID " + app.orcid : "") + " · " + nomeApp + " " + versao + " · motor " + motor });
    return doc.bytes();
  }

  function validacaoMarkdown(ctx) {
    var met = ctx.metricas, c = met.classificacao, data = ctx.data || new Date().toISOString(), L = [];
    var motor = ctx.registros && ctx.registros.length ? ctx.registros[0].motor_versao : Motor.VERSAO_MOTOR;
    L.push("# Validação do GeoMaker Solo", "", "Motor " + motor + " · " + dataLocal(data) + " · " + met.n_amostras + " amostras", "");
    if (c) {
      L.push("## Classificação (SiBCS, 2º nível)", "",
        "- Amostras com classe de referência: **" + c.n + "**",
        "- Acurácia top-1: **" + pct(c.acuracia_top1, 1) + "** (IC 95% Wilson: " + ic(c.ic95_top1, 1) + ")",
        "- Acurácia top-3: **" + pct(c.acuracia_top3, 1) + "** (IC 95%: " + ic(c.ic95_top3, 1) + ")",
        "- Kappa de Cohen: **" + fmt(c.kappa, 3) + "**",
        "- Acurácia no 1º nível (ordem): **" + pct(c.acuracia_ordem, 1) + "** (IC 95%: " + ic(c.ic95_ordem, 1) + ")",
        "- Acurácia ponderada pela distância taxonômica: **" + pct(c.acuracia_ponderada, 1) + "**; Kappa ponderado: **" + fmt(c.kappa_ponderado, 3) +
          "** (similaridade pela hierarquia do SiBCS: 1 mesma classe, 0,5 mesma ordem, 0 ordens diferentes; Rossiter, Zeng & Zhang, 2017)",
        "- Escore de Brier (1ª, 2ª, 3ª classe e demais; 0 = perfeito, 2 = pior): **" + fmt(c.brier, 3) + "** (n = " + c.n_brier + ")",
        "- Erro de calibração esperado (ECE, 10 faixas de confiança): **" + fmt(c.calibracao.ece, 3) + "**",
        "- Estabilidade média (Monte Carlo) nos acertos: " + pct(c.estabilidade_media_acertos, 1) + "; nos erros: " + pct(c.estabilidade_media_erros, 1), "",
        "### Matriz de confusão (linhas = referência, colunas = app)", "");
      L.push("| ref \\ app | " + c.rotulos.join(" | ") + " |", "|---|" + c.rotulos.map(function () { return "---|"; }).join(""));
      c.rotulos.forEach(function (r) { L.push("| **" + r + "** | " + c.rotulos.map(function (p) { return c.matriz[r][p]; }).join(" | ") + " |"); });
      L.push("", "### Por classe", "", "| Classe | n (ref.) | Exatidão do usuário (precisão) | Exatidão do produtor (revocação) | F1 |", "|---|---|---|---|---|");
      c.rotulos.forEach(function (r) {
        var pc = c.por_classe[r];
        L.push("| " + r + " | " + pc.n_ref + " | " + pct(pc.precisao, 1) + " | " + pct(pc.revocacao, 1) + " | " + fmt(pc.f1, 2) + " |");
      });
      var faixasMd = c.calibracao.faixas.filter(function (f) { return f.n; });
      if (faixasMd.length) {
        L.push("", "### Calibração (confiabilidade)", "",
          "Em cada faixa de probabilidade da 1ª classe, a acurácia observada deveria ser parecida com a confiança média.", "",
          "| Faixa de confiança | n | Confiança média | Acurácia |", "|---|---|---|---|");
        faixasMd.forEach(function (f) { L.push("| " + pct(f.de) + "–" + pct(f.ate) + " | " + f.n + " | " + pct(f.confianca_media, 1) + " | " + pct(f.acuracia, 1) + " |"); });
      }
      L.push("", "Exatidão do usuário: das amostras que o app chamou de X, quantas são X (erro de comissão = 1 − ela). Exatidão do produtor: das amostras X " +
        "de referência, quantas o app acertou (erro de omissão = 1 − ela). Para estimar a acurácia sem viés, a validação deve usar amostragem probabilística, " +
        "de preferência aleatória estratificada (Brus, Kempen & Heuvelink, 2011).", "");
    }
    Object.keys(met.cor || {}).forEach(function (estado) {
      var m = met.cor[estado];
      L.push("## Cor Munsell (" + (estado === "umida" ? "úmida" : "seca") + ") × carta", "", "- Amostras: " + m.n,
        "- Acerto da página de matiz: **" + pct(m.acerto_pagina_matiz, 1) + "**",
        "- Erro médio: matiz " + paginasDeMatiz(m) + "; valor " + fmt(m.erro_valor_medio, 2) + "; croma " + fmt(m.erro_croma_medio, 2),
        "- ΔE2000 (cor medida × ficha de referência): média " + fmt(m.delta_e2000_medio, 2) + ", mediana " + fmt(m.delta_e2000_mediano, 2), "");
    });
    if (met.referencias_invalidas) {
      L.push("## Referências Munsell não reconhecidas", "");
      met.referencias_invalidas.forEach(function (x) { L.push("- " + (x[0] || "(sem nome)") + " · " + x[1] + ": `" + x[2] + "`"); });
      L.push("");
    }
    if ((ctx.erros || []).length) {
      L.push("## Fotos não processadas", "");
      ctx.erros.forEach(function (x) { L.push("- " + x[0] + ": " + x[1]); });
      L.push("");
    }
    if (!c && !met.cor) L.push("Sem colunas de referência (classe_ref, munsell_umida_ref, munsell_seca_ref): só os resultados foram gerados.");
    return L.join("\n");
  }

  return { laudoPDF: laudoPDF, laudoTexto: laudoTexto, validacaoPDF: validacaoPDF, validacaoMarkdown: validacaoMarkdown,
    nomeArquivo: nomeArquivo, nivelKappa: nivelKappa, fmt: fmt, pct: pct, CAMADAS_ONR: CAMADAS_ONR, URL_ONR: URL_ONR,
    coordenadasONR: coordenadasONR, coordenadas: coordenadas, resumo: resumo, nomeSiBCS: nomeSiBCS, matizMunsell: matizMunsell, gKg: gKg,
    ROT_VERIFICACAO: ROT_VERIFICACAO, ROT_PRODUTO: ROT_PRODUTO,
    codigoLaudo: codigoLaudo, referencias: referencias, ABNT: ABNT, Diagramacao: Diagramacao, Citador: Citador, dataABNT: dataABNT,
    dataExtenso: dataExtenso, ND: ND, NA: NA, NOTA_SINAIS: NOTA_SINAIS, MESES: MESES, MESES_ABNT: MESES_ABNT, agua: SecaoAgua, imovel: SecaoImovel, cruzamentos: SecaoCruza, hortalicas: SecaoHorta,
    memorial: SecaoMemorial, criterios: SecaoCriterios };
});
