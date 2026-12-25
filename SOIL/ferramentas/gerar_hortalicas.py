"""Gera dados/hortalicas.json (docs/HORTALICAS_ESPEC.md): época, temperatura, solo, adubo e água de 48 hortaliças.

    python ferramentas/gerar_hortalicas.py EcoCrop_DB.csv

O CSV é a cópia pública da base EcoCrop da FAO (https://github.com/OpenCLIM/ecocrop). As outras tabelas estão
transcritas abaixo, cada uma com a publicação de onde saiu; tests/test_hortalicas.py confere a coerência entre elas.
"""
import csv
import json
import pathlib
import sys

RAIZ = pathlib.Path(__file__).resolve().parents[1]
REGIOES = ["S", "SE", "NE", "CO", "N"]
UFS = {"S": "PR SC RS", "SE": "SP RJ ES MG", "NE": "AL BA CE MA PB PE PI RN SE", "CO": "DF GO MT MS",
       "N": "AC AM AP PA RO RR TO"}

# id | nome | nome científico | família | grupo | código EcoCrop | clima (Puiatti, 2019, Tabela 4.2; "-" fora da tabela)
ESPECIES = """
abobora|Abóbora|Cucurbita moschata|Cucurbitaceae|fruto|820|quente
abobrinha|Abobrinha|Cucurbita pepo|Cucurbitaceae|fruto|821|ameno
acelga|Acelga|Beta vulgaris var. cicla|Amaranthaceae|folha|2474|frio
agriao|Agrião|Nasturtium officinale|Brassicaceae|folha|1522|ameno
alface|Alface|Lactuca sativa|Asteraceae|folha|1313|ameno
alho|Alho|Allium sativum|Amaryllidaceae|raiz|367|frio
almeirao|Almeirão|Cichorium intybus|Asteraceae|folha|694|ameno
batata|Batata|Solanum tuberosum|Solanaceae|raiz|1971|ameno
batata_doce|Batata-doce|Ipomoea batatas|Convolvulaceae|raiz|1265|quente
berinjela|Berinjela|Solanum melongena|Solanaceae|fruto|1965|quente
bertalha|Bertalha|Basella alba|Basellaceae|folha|504|-
beterraba|Beterraba|Beta vulgaris|Amaranthaceae|raiz|3712|frio
brocolis|Brócolis|Brassica oleracea var. italica|Brassicaceae|folha|556|frio
cebola|Cebola|Allium cepa|Amaryllidaceae|raiz|551|frio
cebolinha|Cebolinha|Allium fistulosum|Amaryllidaceae|folha|365|frio
cenoura|Cenoura|Daucus carota|Apiaceae|raiz|871|ameno
chicoria|Chicória (escarola)|Cichorium endivia|Asteraceae|folha|693|ameno
chuchu|Chuchu|Sechium edule|Cucurbitaceae|fruto|1930|quente
coentro|Coentro|Coriandrum sativum|Apiaceae|folha|784|quente
couve|Couve|Brassica oleracea var. acephala|Brassicaceae|folha|3867|frio
couve_chinesa|Couve-chinesa|Brassica rapa subsp. pekinensis|Brassicaceae|folha|3878|frio
couve_flor|Couve-flor|Brassica oleracea var. botrytis|Brassicaceae|folha|553|frio
ervilha|Ervilha|Pisum sativum|Fabaceae|fruto|1721|frio
espinafre|Espinafre-da-nova-zelândia|Tetragonia tetragonioides|Aizoaceae|folha|10370|quente
feijao_vagem|Feijão-vagem|Phaseolus vulgaris|Fabaceae|fruto|1668|quente
gengibre|Gengibre|Zingiber officinale|Zingiberaceae|raiz|2177|-
inhame|Inhame (cará)|Dioscorea alata|Dioscoreaceae|raiz|936|quente
jilo|Jiló|Solanum aethiopicum|Solanaceae|fruto|9825|quente
mandioquinha|Mandioquinha-salsa|Arracacia xanthorrhiza|Apiaceae|raiz|3386|ameno
maxixe|Maxixe|Cucumis anguria|Cucurbitaceae|fruto|5008|quente
melancia|Melancia|Citrullus lanatus|Cucurbitaceae|fruto|708|quente
melao|Melão|Cucumis melo|Cucurbitaceae|fruto|815|quente
milho_verde|Milho-verde|Zea mays|Poaceae|fruto|2175|quente
moranga|Moranga|Cucurbita maxima|Cucurbitaceae|fruto|819|quente
morango|Morango|Fragaria × ananassa|Rosaceae|fruto|1112|frio
mostarda|Mostarda|Brassica juncea|Brassicaceae|folha|548|frio
nabo|Nabo|Brassica rapa var. rapa|Brassicaceae|raiz|3881|frio
pepino|Pepino|Cucumis sativus|Cucurbitaceae|fruto|817|quente
pimenta|Pimenta|Capsicum frutescens|Solanaceae|fruto|621|quente
pimentao|Pimentão|Capsicum annuum|Solanaceae|fruto|618|quente
quiabo|Quiabo|Abelmoschus esculentus|Malvaceae|fruto|289|quente
rabanete|Rabanete|Raphanus sativus|Brassicaceae|raiz|11291|frio
repolho|Repolho|Brassica oleracea var. capitata|Brassicaceae|folha|554|frio
rucula|Rúcula|Eruca sativa|Brassicaceae|folha|5794|ameno
salsa|Salsa|Petroselinum crispum|Apiaceae|folha|1661|ameno
taioba|Taioba|Xanthosoma sagittifolium|Araceae|folha|2168|quente
taro|Taro (inhame no Centro-Sul)|Colocasia esculenta|Araceae|raiz|758|quente
tomate|Tomate|Solanum lycopersicum|Solanaceae|fruto|1379|quente
"""

# id | tipo de cultivar | meses de plantio em S | SE | NE | CO | N | dias até a colheita. "*" = não recomendável.
# Reyes et al. (2019), Tabela 2 do Anexo, igual ao catálogo de 2010 (Embrapa Hortaliças; Sebrae), menos as linhas de
# DIVERGENCIAS; couve-chinesa, nabo e taro: Clemente (2015), Tabela 8.
EPOCAS = """
abobora||10-2|9-3|3-10|1-12|4-8|90-120
abobrinha||9-5|8-5|3-10|1-12|4-8|45-60
acelga||2-7|2-7|*|*|4-6|60-70
agriao||2-10|2-7|3-9|3-7|4-7|60-70
alface|de inverno|2-10|2-7|3-9|3-9|3-7|60-80
alface|de verão|1-12|1-12|1-12|1-12|1-12|50-70
alho||5-6|3-4|5-5|3-4|*|150-180
almeirao||2-10|2-8|2-8|2-8|4-8|60-70
batata||11-12|4-5|*|4-5|*|90-120
batata_doce||10-12|10-12|1-12|10-12|1-12|120-150
berinjela||8-1|8-3|1-12|8-2|4-8|100-120
bertalha||9-2|9-2|9-2|1-12|1-12|60-70
beterraba||1-12|1-12|4-8|4-8|*|60-70
brocolis|de inverno|2-9|2-7|*|2-5|*|90-100
brocolis|de verão|10-12|9-1|10-2|10-1|4-7|80-100
cebola||7-8|2-5|2-4|2-5|2-5|120-180
cebolinha||1-12|1-12|3-7|4-8|4-10|80-100
cenoura|de inverno|2-8|3-7|*|4-7|*|90-110
cenoura|de verão|11-1|10-3|10-3|10-3|10-3|85-100
chicoria||2-7|2-7|2-8|4-6|3-8|60-70
chuchu||9-10|9-10|1-12|9-10|4-6|100-120
coentro||9-1|8-2|1-12|8-4|4-10|50-60
couve||2-7|2-7|4-8|2-7|4-7|80-90
couve_chinesa||1-12|1-12|3-5|3-5|*|60-70
couve_flor|de inverno|2-6|2-4|2-7|2-7|*|100-110
couve_flor|de verão|12-1|10-2|11-12|10-1|11-2|90-100
ervilha||4-5|4-5|*|4-5|*|60-70
espinafre||2-9|2-9|3-8|3-8|3-5|60-80
feijao_vagem||9-3|8-3|1-12|3-8|4-7|60-70
gengibre||8-12|8-12|1-12|8-12|1-12|240-300
inhame||6-9|6-9|12-1|7-8|6-9|150-180
jilo||9-2|8-3|3-9|4-8|4-8|90-100
mandioquinha||4-5|4-5|*|4-5|*|300-360
maxixe||9-2|9-2|1-12|1-12|1-12|60-70
melancia||9-1|8-3|3-9|9-12|4-8|85-90
melao||*|9-2|3-9|9-12|4-8|80-120
milho_verde||8-2|9-12|10-3|9-1|3-5|80-110
moranga||9-12|9-12|3-6|9-12|1-12|120-150
morango||3-4|3-4|*|2-3|*|70-80
mostarda||7-12|3-8|2-7|3-7|*|45-50
nabo||4-5|1-8|2-7|2-7|4-7|50-60
pepino||9-2|9-2|1-12|7-11|4-9|45-60
pimenta||9-2|8-3|1-12|8-12|7-12|90-120
pimentao||9-2|8-3|5-9|8-12|4-7|100-120
quiabo||10-12|8-3|1-12|8-2|1-12|70-80
rabanete||3-8|3-8|3-7|4-9|3-8|25-30
repolho|de inverno|2-9|2-7|2-7|2-7|*|90-110
repolho|de verão|11-1|10-2|1-12|10-2|3-9|90-110
rucula||3-8|3-8|3-7|3-7|*|40-60
salsa||3-9|3-9|3-8|3-8|*|60-70
taioba||9-11|9-11|1-12|9-2|1-12|70-100
taro||9-10|12-1|1-12|9-10|12-1|150-180
tomate||9-2|1-12|1-12|1-12|3-7|100-120
"""

# As fontes da Embrapa discordam: vale o mês comum às duas; quando uma não recomenda a região, valem os meses da outra,
# com aviso.
DIVERGENCIAS = {
    "batata_doce": {"NE": "o catálogo de 2010 dá o ano todo e o manual de 2019 marca a região como não recomendável",
                    "N": "o catálogo de 2010 dá o ano todo e o manual de 2019 marca a região como não recomendável"},
    "moranga": {"N": "o manual de 2019 dá o ano todo e o catálogo de 2010 marca a região como não recomendável"},
}

# id | entre linhas (m) | entre plantas (m) | plantio | produção por m² | unidade | N | P2O5 | K2O (kg/ha) |
# adubo orgânico (kg/m²)
# Espaçamento e produção: Reyes et al. (2019); couve-chinesa, nabo e taro: Clemente (2015), sem produção publicada.
# Adubo de plantio: Clemente (2015), Tabela 1; adubo orgânico (esterco bovino curtido ou composto): Tabela 6.
PLANTIOS = """
abobora|2.5|2.5|semente na cova|1-1.5|kg|30|200-300|80-100|2-4
abobrinha|1.5|1|semente na cova|1-1.5|kg|40|300-400|100-150|2-4
acelga|0.4|0.3|muda no canteiro|1.5-2|kg|40|150-180|80-100|1-2
agriao|0.2|0.1|estaca na cova|4-5|kg|20-30|200-300|80-100|2-4
alface|0.25|0.25|muda no canteiro|16|pés|30|250-400|80-90|4-6
alho|0.25|0.1|bulbilho no canteiro|0.4-0.6|kg|20|300-500|80-120|1-2
almeirao|0.25|0.25|muda no canteiro|16|pés|30|250-400|80-90|4-6
batata|0.9|0.3|tubérculo no sulco|2-3|kg||||
batata_doce|0.9|0.3|rama na leira|1-1.5|kg|20|80-140|90-110|1-2
berinjela|1.2|1|muda no canteiro|7-8|kg|30-40|200-400|60-80|1-2
bertalha|1|0.4|muda na cova|2-2.5|kg||||
beterraba|0.2|0.1|semente no canteiro|3-4|kg|20|200-350|100-150|3-5
brocolis|0.9|0.5|muda na cova|1-3|kg|80|350-500|150-200|4-6
cebola|0.4|0.1|semente ou muda no canteiro|1-2|kg|30-40|200-300|120-150|1-2
cebolinha|0.25|0.15|muda no canteiro|0.5-0.6|kg|30|200-300|100-120|3-5
cenoura|0.2|0.05|semente no canteiro|2-3|kg|20|250-400|100-130|2-4
chicoria|0.25|0.25|muda no canteiro|16|pés|30|250-400|80-90|4-6
chuchu|6|5|fruto brotado na cova|1.5-2|kg|20|150-200|40-60|1-2
coentro|0.25|0.1|semente no canteiro|0.6|kg|20-30|100-180|60-80|2-4
couve|0.9|0.5|muda na cova|1.6|molhos|40|100-200|50-70|4-5
couve_chinesa|0.5|0.4|muda na cova|||40|100-200|50-70|3-5
couve_flor|0.9|0.5|muda na cova|1-1.2|kg|80|350-500|150-200|4-6
ervilha|0.25|0.07|semente no sulco|0.2-0.3|kg|20|80-130|30-70|2-4
espinafre|0.25|0.1|semente no canteiro|4-5|molhos||||
feijao_vagem|1|0.5|semente na cova|2-2.5|kg|30|200-300|60-80|2-4
gengibre|1.2|0.2|rizoma no sulco|3-4.5|kg||||
inhame|0.9|0.4|tubérculo na cova alta|1-1.5|kg|20|90-120|70-100|1-2
jilo|1|0.7|muda na cova|1.6-2|kg|30-40|160-200|60-80|1-2
mandioquinha|0.8|0.3|muda na leira|1-1.5|kg|10|100-150|70-100|2-4
maxixe|1|0.6|semente na cova|2.5-2.8|kg|30|140|50|1-2
melancia|2|2|semente na cova|3-5|kg|30|200-350|60-90|2-4
melao|2|1.5|semente ou muda na cova|2-3|kg|40|300-400|80-100|2-4
milho_verde|1|0.2|semente no canteiro|5-6|espigas||||
moranga|2|2|semente na cova|1-1.5|kg|30|200-300|80-100|2-4
morango|0.3|0.2|muda na cova|3-4|kg|40|400-800|300-400|1.5-3
mostarda|0.4|0.4|muda no sulco|5-7|pés||||4-5
nabo|0.3|0.1|semente no canteiro|||30-35|100-120||3-5
pepino|1|0.5|semente ou muda na cova|4-5|kg|50|250-400|100-180|2-4
pimenta|1.2|0.6|muda na cova|0.5-1.5|kg|30-40|300-500|120-180|1-2
pimentao|1|0.5|muda na cova|3-4|kg|30-40|300-500|120-180|1-3
quiabo|1|0.4|semente ou muda na cova|1.5-2.2|kg|20|150-350|60-80|1-2
rabanete|0.25|0.05|semente no canteiro|1.5-3|kg|30-35|100-120||2-4
repolho|0.8|0.4|muda na cova|3-6|kg|40|150-300|100-150|4-6
rucula|0.2|0.15|semente na linha|2-2.5|kg||80-100||4-6
salsa|0.25|0.1|semente ou muda na linha|0.5-0.7|kg|20-30|100-180|60-80|3-5
taioba|0.8|0.4|rizoma na cova|2.5-3|kg||||1-2
taro|1|0.3|rizoma no sulco|||20|120-180|60-90|1-2
tomate|1|0.5|muda no sulco|5-10|kg|100-120|300-500|150-200|2-3
"""

# id | Kc ini | meio | fim | raiz (m) | p | limiar (dS/m) | b (%) | classe. FAO 56 (Pereira et al., 2025), Tabelas 6.1,
# 6.2, 8.1, 8.2, 8.8 e 8.9. Só entram as espécies que têm linha própria; a classe "S" da salsa e a "MS" da couve são de
# Puiatti (2019), Tabela 4.3.
AGUA = """
abobora|0.5|0.95|0.7|0.9-1.5|0.4|1.2|13|MS
abobrinha|0.5|1|0.7|0.6-1.1|0.45|4.7-4.9|10-10.5|MT
acelga||||||7|5.7|T
alface|0.7|1.05|1.05|0.3-0.5|0.3|1.3-1.7|12-13|MS
alho|0.7|1.05|0.7|0.3-0.5|0.3|3.9|14.3|MS
almeirao|0.4|0.9|0.85|0.5-0.7|0.4|||
batata|0.5|1.1|0.4|0.4-0.6|0.4|1.7|12|MS
batata_doce|0.5|1.1|0.65|1-1.2|0.45|1.5-2.5|10-11|MS
berinjela|0.6|1.05|0.95|0.4-1|0.4|1.1|6.9|MS
beterraba|0.5|1.05|1|0.45-1|0.45|4|9|MT
brocolis|0.7|1.1|1.1|0.4-0.9|0.4|1.3-2.8|9.2-15.8|MS
cebola|0.7|1.05|0.7|0.3-0.6|0.3|1.2|16|MS
cebolinha|0.7|1|0.9|0.3-0.6|0.3|||
cenoura|0.7|1|0.85|0.3-0.5|0.3|1|14|S
chicoria|0.4|0.9|0.85|0.15-0.3|0.3|||
coentro|0.6|1.1|1.05|0.3-0.5|0.3|||
couve|0.6|0.95|0.9|0.5-0.8|0.4|||MS
couve_chinesa|0.6|1|0.95|0.5-0.8|0.35|3.2|10|MS
couve_flor|0.7|1.05|1|0.4-0.9|0.4|1.5-1.8|6.2-14.4|MS
ervilha|0.7|1.15|1.1|0.6-1|0.4|1.5-3.4|10.6-14|MS
feijao_vagem|0.5|1.05|0.95|0.5-0.9|0.45|1|19|S
gengibre|0.6|1|0.65|0.3-0.5|0.3|||
melancia|0.4|1.05|0.7|0.8-1.5|0.45|||MS
melao|0.5|1|0.8|0.6-1.2|0.4|1|8.4|MS
milho_verde|0.3|1.15|1.05|0.6-1.5|0.5|1.7|12|MS
moranga|0.5|0.95|0.7|0.9-1.5|0.4|1.2|13|MS
morango|0.5|0.8|0.75|0.3-0.5|0.25|0.75-1.5|11-33|S
nabo|0.5|1.05|1|0.5-0.9|0.4|0.9|9|MS
pepino|0.6|1|0.75|0.6-1.2|0.45|1.1-2.5|7-13|MS
pimenta|0.6|1.1|0.8|0.5-1.2|0.4|1.5-1.7|12-14|MS
pimentao|0.6|1.1|1|0.5-1|0.4|1.5-1.7|12-14|MS
quiabo|0.5|0.95|0.8|0.6-0.8|0.4|||MS
rabanete|0.7|0.95|0.85|0.3-0.5|0.3|1.2-2|7.6-13|MS
repolho|0.7|1.05|1|0.3-0.5|0.35|1-1.8|9.8-14|MS
rucula|0.7|1|1|0.3-0.6|0.35|||
salsa|0.6|1|0.9|0.3-0.5|0.3|||S
taro|0.7|1.05|1|0.3-0.4|0.2|||
tomate|0.6|1.1|1|0.6-1.2|0.4|0.9-2.5|9-9.9|MS
"""

# id | pH ideal | V% (Puiatti, 2019, Tabela 4.4) | tolerância à acidez | V% (IAC: Raij et al., 1997, em Costa; Ferreira;
# Araújo, 2008)
ACIDEZ = """
abobora|5.5-6.5|65-70|T|80
abobrinha|5.6-6.7|70|S|80
agriao||||80
alface|6-6.8|70|S|80
alho|5.8-6.8|70|S|
almeirao||||80
batata|5-6|60|MT|60
batata_doce|5.6-6.5|60|MT|60
berinjela|5.5-6.8|70|S|80
beterraba|6-7.2|70|ES|80
brocolis|6-6.8|70|S|80
cebola|6-6.5|70|MS|
cenoura|5.7-6.8|60-70|S|80
chicoria||||80
chuchu|5.5-6.5|70|MT|80
couve|5.5-6.5|70|S|80
couve_flor|6-6.8|70|S|80
ervilha|6-6.8|70|MS|80
feijao_vagem|5.6-6.8|70|MS|80
inhame|5-5.8|60|MT|60
jilo|5.5-6.8|70|S|80
mandioquinha|5.5-6.5|70|T|80
melancia|5-6.2|70|MT|70-80
melao|6.5-7.2|80|ES|70-80
milho_verde|5.5-6.5|70|T|70
moranga|5.5-6.5|70|T|80
morango|5.3-6.2|80|T|
nabo||||80
pepino|5.5-6.8|75|T|
pimenta||||80
pimentao|5.5-6.8|70|MS|80
quiabo|6-6.8|70|ES|80
rabanete|5.5-6.8|70|S|80
repolho|5.5-6.8|70|S|80
rucula||||80
salsa||||80
taro|5.5-6|60|T|50
tomate|5.5-6.5|70-80|T|80
"""

# Solos preferidos e regras que o catálogo da Embrapa e do Sebrae (2010) dá para a espécie, somados aos da FAO.
SOLO_EMBRAPA = {
    "batata": ["arenosa"], "batata_doce": ["arenosa", "media"], "bertalha": ["arenosa"], "gengibre": ["arenosa"],
    "maxixe": ["arenosa"], "milho_verde": ["arenosa", "media", "argilosa"], "moranga": ["arenosa", "media", "argilosa"],
    "nabo": ["argilosa"], "pepino": ["arenosa"], "taro": ["arenosa"],
}
# Espécies que o catálogo descreve como de temperatura amena ("entre 15° e 25 °C" ou "de 25 °C para baixo") ou que pedem
# frio (alho) e cerca de 20 °C (salsa). Nas que têm cultivar de verão, o limite é só da cultivar de inverno.
AMENAS = {"abobrinha", "acelga", "agriao", "alface", "alho", "almeirao", "batata", "beterraba", "brocolis", "cebolinha",
          "cenoura", "chicoria", "chuchu", "couve_chinesa", "couve_flor", "ervilha", "morango", "mostarda", "nabo",
          "repolho", "rucula", "salsa"}
AMENA_MAX = 25
# Profundidade efetiva das raízes (m) nas portarias do ZARC: 454/2025, 3/2024, 437 e 464/2021 (CE, o solo de menor
# valor), 420/2026 e 378/2026. Vale a menor entre ela e a da FAO, como no cálculo da água das outras culturas
# (docs/AGUA_SOLO_ESPEC.md, C3).
RAIZ_ZARC = {"alho": 0.25, "cebola": 0.3, "melancia": 0.4, "melao": 0.4, "tomate": 0.3}
# Nome antigo que a base da FAO ainda usa para o gênero.
GENERO_FAO = {"tomate": "Lycopersicon"}
REGRAS = {
    "batata": {"noite_max": 20, "noite_meses": 2},
    "mandioquinha": {"altitude_min": {"SE": 800, "CO": 800, "S": 500}},
}

# id | cuidado próprio da espécie (Embrapa Hortaliças; Sebrae, 2010)
CUIDADOS = """
abobora|Precisa de abelhas para formar frutos; não resiste a geada.
abobrinha|Não tolera excesso de água no solo; calor forte atrapalha a polinização.
acelga|Prefere de 15 °C a 25 °C; no canteiro, elimine o excesso de plantas.
agriao|Cresce em água ou em terra sempre úmida; permite quatro cortes ou mais.
alface|Colha antes de emitir o pendão, quando a folha amarga; no calor, use cultivar de verão.
alho|Precisa de dias longos e frio para formar o bulbo; em lugar quente, só cultivar precoce.
almeirao|Exige rega frequente; a Embrapa indica muda no canteiro (2019) ou semente no lugar definitivo, porque a raiz sofre no transplante (2010).
batata|Noites acima de 20 °C por mais de 60 dias impedem a formação dos tubérculos.
batata_doce|Rústica, pouco exigente em água e adubo; pede solo bem preparado e colheita com a terra seca.
berinjela|Planta de clima quente; o calor favorece a formação da muda.
bertalha|Trepadeira de sol e calor; deixe a semente 24 horas de molho antes de semear.
beterraba|Não tolera calor com muita umidade; deixe a semente 24 horas de molho.
brocolis|Exige boro e molibdênio; escolha a cultivar pelo clima.
cebola|Não forma bulbo com menos de 10 horas de luz; escolha a cultivar pelo comprimento do dia.
cebolinha|Rebrota e permite várias colheitas; prefere até 25 °C.
cenoura|O solo precisa estar fofo e sem pedras, senão a raiz deforma; escolha a cultivar pela época.
chicoria|Prefere de 15 °C a 25 °C.
chuchu|Trepadeira muito exigente em água; calor com chuva em excesso derruba as flores.
coentro|Pouco exigente em solo e muito tolerante à acidez.
couve|Exige boro e molibdênio; colha as folhas de baixo e a planta continua produzindo.
couve_chinesa|A maioria das cultivares prefere de 15 °C a 25 °C; há cultivares para o calor.
couve_flor|Exige boro e molibdênio; escolha a cultivar pela época; rega sem excesso.
ervilha|Não tolera transplante; chuva na colheita prejudica o grão seco.
espinafre|É o espinafre mais comum no Brasil e resiste ao calor; aceita cortes sucessivos.
feijao_vagem|Calor ou frio extremos derrubam flores e deformam as vagens.
gengibre|Abaixo de 13 °C para de crescer; cubra os rizomas com terra (amontoa).
inhame|Gosta de calor e chuva; plante em leira ou cova alta.
jilo|Não tolera excesso de água no solo; tolera acidez.
mandioquinha|Cultura de altitude: acima de 800 m no Sudeste e no Centro-Oeste e de 500 m no Sul.
maxixe|Suporta calor, tolera acidez e pede pouco adubo; no Norte, chuva demais traz doenças.
melancia|Precisa de abelhas; dias quentes e secos dão fruto mais doce.
melao|Quer calor de dia e de noite e ar seco; temperatura mínima ideal perto de 20 °C.
milho_verde|Boa cultura para rotação; exige zinco e magnésio.
moranga|Tolera menos o excesso de chuva que a abóbora.
morango|Temperatura alta deixa o fruto azedo; precisa de solo bem drenado.
mostarda|Prefere de 15 °C a 25 °C.
nabo|Deixe 10 cm entre plantas; aguenta geada leve.
pepino|Pede adubo orgânico; com suporte, sobe e os frutos ficam limpos.
pimenta|Exige calor; frio derruba os frutos novos.
pimentao|Precisa de tutor; alterne com milho ou outro capim para reduzir doenças.
quiabo|Exige calor e pouca água; tolera acidez; deixe a semente 24 horas de molho.
rabanete|Pronto em cerca de 30 dias; solo sempre úmido, sem excesso, para a raiz não rachar.
repolho|Exige água constante para a cabeça não rachar; no calor, use cultivar de verão.
rucula|Rebrota depois do corte.
salsa|Germina devagar: deixe a semente de molho uma noite; prefere cerca de 20 °C.
taioba|Rústica; quer calor e chuva.
taro|Quer calor e chuva; cubra as fileiras com terra (amontoa).
tomate|Muito exigente em adubo; calor com muita umidade traz doenças.
"""

# Erro (RMSE, °C) da temperatura média mensal da NASA POWER nas estações convencionais do INMET, antes e depois de levar
# o valor à altitude da estação com 6,5 °C por km: todas as estações e as que ficam a mais de 300 m da altitude da
# célula. Saída de ferramentas/conferir_temperatura.py.
TEMPERATURA = {"estacoes": 172, "anos": [1991, 2020], "rmse": [1.31, 1.05],
               "desnivel_m": 300, "rmse_desnivel": [2.80, 0.97]}

TEXTURA_FAO = {"heavy": "argilosa", "medium": "media", "light": "arenosa"}
PROFUNDIDADE_FAO = {"shallow": "curta", "medium": "media", "deep": "funda"}


def linhas(texto):
    """Linhas de uma tabela transcrita, já separadas em campos."""
    return [[c.strip() for c in linha.split("|")] for linha in texto.strip().split("\n")]


def numero(texto):
    """Número da tabela, inteiro quando não tem parte decimal."""
    v = float(texto)
    return int(v) if v == int(v) else v


def faixa(texto):
    """"a-b" vira [a, b]; um número só repete nas duas pontas; vazio vira None."""
    if not texto:
        return None
    partes = [numero(p) for p in texto.split("-")]
    return [partes[0], partes[-1]]


def meses(texto):
    """"10-2" vira [10, 11, 12, 1, 2]; "*" vira []."""
    if texto == "*":
        return []
    ini, fim = [int(p) for p in texto.split("-")]
    n = (fim - ini) % 12 + 1
    return [(ini - 1 + k) % 12 + 1 for k in range(n)]


def ler_ecocrop(caminho):
    """{código: linha} da base EcoCrop."""
    with open(caminho, encoding="latin-1", newline="") as arquivo:
        return {int(r["EcoPortCode"]): r for r in csv.DictReader(arquivo)}


def _termos(texto, mapa):
    """Termos da FAO presentes no campo, traduzidos e na ordem do mapa."""
    achados = {t.strip().split(" ")[0] for t in texto.split(",")}
    return [mapa[t] for t in mapa if t in achados]


def do_ecocrop(r, codigo_hortalica):
    """Temperatura, textura, drenagem e profundidade da espécie; os solos que a Embrapa prefere entram na faixa ótima."""
    otima, aceita = _termos(r["TEXT"], TEXTURA_FAO), _termos(r["TEXTR"], TEXTURA_FAO)
    preferidos = SOLO_EMBRAPA.get(codigo_hortalica, [])
    otima = [t for t in ("arenosa", "media", "argilosa") if t in otima or t in preferidos]
    aceita = [t for t in ("arenosa", "media", "argilosa") if t in aceita or t in otima or not r["TEXTR"].strip()]
    fundos = [r["DEP"], r["DEPR"].strip() or r["DEP"]]
    return {"temp": [numero(r[c]) for c in ("TMIN", "TOPMN", "TOPMX", "TMAX")],
            "textura": {"otima": otima, "aceita": aceita},
            "raiz_solo": [PROFUNDIDADE_FAO[x.split(" ")[0]] for x in fundos], "umido": "poorly" in r["DRA"]}


def montar(ecocrop):
    """Dicionário completo de dados/hortalicas.json."""
    plantios, agua = {t[0]: t for t in linhas(PLANTIOS)}, {t[0]: t for t in linhas(AGUA)}
    acidez, cuidados = {t[0]: t for t in linhas(ACIDEZ)}, {t[0]: t[1] for t in linhas(CUIDADOS)}
    lista = []
    for cod, nome, cientifico, familia, grupo, codigo, clima in linhas(ESPECIES):
        epocas = [t for t in linhas(EPOCAS) if t[0] == cod]
        p, a, h = plantios[cod], agua.get(cod), acidez.get(cod)
        item = {"id": cod, "nome": nome, "cientifico": cientifico, "familia": familia, "grupo": grupo,
                "ecocrop": int(codigo), "clima": None if clima == "-" else clima}
        item.update(do_ecocrop(ecocrop[int(codigo)], cod))
        item["tipos"] = [{"tipo": t[1] or None, "meses": {r: meses(t[2 + i]) for i, r in enumerate(REGIOES)},
                          "ciclo": faixa(t[7]),
                          "amena_max": AMENA_MAX if cod in AMENAS and t[1] != "de verão" else None} for t in epocas]
        if cod in DIVERGENCIAS:
            item["divergencia"] = DIVERGENCIAS[cod]
        item.update(REGRAS.get(cod, {}))
        item["plantio"] = {"linhas": numero(p[1]), "plantas": numero(p[2]), "como": p[3], "producao": faixa(p[4]),
                           "unidade": p[5] or None}
        item["adubo"] = {"n": faixa(p[6]), "p2o5": faixa(p[7]), "k2o": faixa(p[8]), "organico": faixa(p[9])}
        item["kc"] = [numero(a[1]), numero(a[2]), numero(a[3])] if a and a[1] else None
        item["zr"], item["p"] = (faixa(a[4]), numero(a[5])) if a and a[4] else (None, None)
        if cod in RAIZ_ZARC:
            item["zr"][0] = min(item["zr"][0], RAIZ_ZARC[cod])
        item["sais"] = {"limiar": faixa(a[6]) if a else None, "b": faixa(a[7]) if a else None,
                        "classe": (a[8] or None) if a else None}
        item["ph"] = faixa(h[1]) if h else None
        item["v"] = {"ufv": faixa(h[2]) if h else None, "iac": faixa(h[4]) if h else None}
        item["acidez"] = (h[3] or None) if h else None
        item["cuidado"] = cuidados[cod]
        lista.append(item)
    return {
        "_sobre": "Hortaliças de horta escolar e agricultura familiar (docs/HORTALICAS_ESPEC.md). "
                  "Gerado por ferramentas/gerar_hortalicas.py.",
        "regioes": {r: UFS[r].split(" ") for r in REGIOES},
        "nomes_regioes": {"S": "Sul", "SE": "Sudeste", "NE": "Nordeste", "CO": "Centro-Oeste", "N": "Norte"},
        "limites": {"termica_adequada": 0.4, "declive": [8, 20], "rendimento": [90, 50], "pst": [6, 15],
                    "ece_por_ecw": 1.5, "dias_por_mes": 30, "gradiente_c_por_m": 0.0065, "comum": 0.75},
        "temperatura": TEMPERATURA,
        "geral": {"ph": [6, 6.5], "v": [80, 80], "adubo_organico": [3, 7], "formula_npk": "4-30-16",
                  "formula_g_m2": 100, "calcario_dias_antes": 90,
                  # garantias mínimas: Costa, Ferreira e Araújo (2008), Tabelas 8 a 10; cobertura: Reyes et al. (2019)
                  "produtos": [["n", "ureia", 0.45], ["p2o5", "superfosfato simples", 0.18],
                               ["k2o", "cloreto de potássio", 0.58]],
                  "cobertura": {"sulfato_amonio_g_m2": 10, "ureia_g_m2": 5}},
        "referencia": {"agua": "alface", "sais": {"S": "cenoura", "MS": "alface"}},
        "hortalicas": lista,
    }


def conferir_nomes(ecocrop):
    """Para com erro se um código da base da FAO for de outro gênero que não o da hortaliça."""
    for cod, _, cientifico, _, _, codigo, _ in linhas(ESPECIES):
        genero = ecocrop[int(codigo)]["ScientificName"].split(" ")[0]
        if genero not in (cientifico.split(" ")[0], GENERO_FAO.get(cod)):
            sys.exit(f"{cod}: o código {codigo} da base EcoCrop é de {genero}")


def _texto(dados):
    """JSON com uma hortaliça por linha, para a diferença entre versões ficar legível."""
    corpo = dict(dados)
    lista = corpo.pop("hortalicas")
    cabeca = json.dumps(corpo, ensure_ascii=False, indent=1)[:-2]
    itens = ",\n".join("  " + json.dumps(h, ensure_ascii=False) for h in lista)
    return f'{cabeca},\n "hortalicas": [\n{itens}\n ]\n}}\n'


def main():
    """Lê a base EcoCrop e grava dados/hortalicas.json."""
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    ecocrop = ler_ecocrop(sys.argv[1])
    conferir_nomes(ecocrop)
    dados = montar(ecocrop)
    (RAIZ / "dados" / "hortalicas.json").write_text(_texto(dados), encoding="utf-8")
    print(f"dados/hortalicas.json: {len(dados['hortalicas'])} hortaliças")


if __name__ == "__main__":
    main()
