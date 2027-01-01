"""Artigo 4: complementos para o texto.
1. Defeitos em constantes da ET0: quem percebe, na mesma função.
2. A classe textural com números inteiros (sem prova nem ponto flutuante) dá as mesmas 501.501 respostas do Lean e acha as seis composições?
3. O que os 31 defeitos que escaparam têm em comum (limite trocado, valor do limite, constante, lógica...).
4. Exemplos reais de cada tipo de defeito para o apêndice.
5. Tempos medidos de cada camada.
Uso: python3 a4_mais.py  → a4_mais.json"""
from caminhos import ANALISES, REPOSITORIO  # noqa: E402
import collections
import inspect
import json
import math
import pickle
from pathlib import Path

import a4_analise as a4

A = Path(ANALISES)
E = A / 'a4'
le = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
R = {}
MUT, X, fun, ope, ids = a4.MUT, a4.X, a4.fun, a4.ope, a4.ids

# 1 ---- constantes da ET0
q = (fun == 'et0Fao56') & ((ope == 'constante +1%') | (ope == 'algarismos trocados'))
R['et0_constantes'] = {'n': int(q.sum()), **{c: int((X[c] & q).sum()) for c in a4.CAMADAS}}
q2 = fun == 'et0Fao56'
R['et0_todos'] = {'n': int(q2.sum()), **{c: int((X[c] & q2).sum()) for c in a4.CAMADAS}}

# 2 ---- classe textural só com inteiros: areia, silte e argila em g/kg; cada regra multiplicada por 2 para tirar o 1,5
LETRA = {'Sand': 'a', 'Loamy sand': 'b', 'Sandy loam': 'c', 'Loam': 'd', 'Silt loam': 'e', 'Silt': 'f', 'Sandy clay loam': 'g', 'Clay loam': 'h', 'Silty clay loam': 'i', 'Sandy clay': 'j', 'Silty clay': 'k', 'Clay': 'l'}


def classe(a, s, c):
    if 2 * s + 3 * c < 300:
        return 'Sand'
    if s + 2 * c < 300:
        return 'Loamy sand'
    if (70 <= c < 200 and a > 520) or (c < 70 and s < 500):
        return 'Sandy loam'
    if 70 <= c < 270 and 280 <= s < 500 and a <= 520:
        return 'Loam'
    if (s >= 500 and 120 <= c < 270) or (500 <= s < 800 and c < 120):
        return 'Silt loam'
    if s >= 800 and c < 120:
        return 'Silt'
    if 200 <= c < 350 and s < 280 and a > 450:
        return 'Sandy clay loam'
    if 270 <= c < 400 and 200 < a <= 450:
        return 'Clay loam'
    if 270 <= c < 400 and a <= 200:
        return 'Silty clay loam'
    if c >= 350 and a > 450:
        return 'Sandy clay'
    if c >= 400 and s >= 400:
        return 'Silty clay'
    return 'Clay'


g = ''.join(LETRA[classe(a, s, 1000 - a - s)] for a in range(1001) for s in range(1001 - a))
exata = pickle.load(open(E / 'base' / 'lean.pkl', 'rb'))['grade']
H = le(E / 'historico.json')
dif = [k for k in range(len(g)) if g[k] != exata[k]]
R['inteiros'] = {'linhas': len(inspect.getsource(classe).splitlines()), 'n': len(g), 'iguais_ao_lean': len(g) - len(dif), 'primeiras_diferencas': dif[:5]}
seis = {(x['areia'], x['silte'], x['argila']) for x in H['quais']}
R['inteiros']['as_seis_dao_loamy_sand'] = all(classe(*x) == 'Loamy sand' for x in seis)
R['fronteira'] = {'n': 51, 'erradas': len(seis), 'chance_10000': round(100 * (1 - (1 - len(seis) / len(g)) ** 10000), 1), 'pct_da_grade': 100 * len(seis) / len(g)}
soma = [((150 - 3 * k) / 10 + 1.5 * (2 * k / 10)) for k in range(51)]   # silte e argila em %, na conta do programa
R['fronteira'].update(menores=sum(x < 15 for x in soma), maiores=sum(x > 15 for x in soma), exatas=sum(x == 15 for x in soma), menor=min(soma))
assert R['fronteira']['menores'] == 6, R['fronteira']

# 3 ---- o que os que escaparam têm em comum
T = le(A / 'a4_resultados.json')
esc = [x['id'] for x in T['sobra']['lista']] + [714]
limite = [i for i in esc if MUT[i]['operador'] == 'limite da comparação']
valor = [940, 941, 969, 975, 989]         # troca o próprio valor do limite (pH 6,5; Al 20%; Ca 0,5)
cem = [1008, 1016, 1024, 1029, 1092]      # 100 -> 101 numa conta de porcentagem
logica = [i for i in esc if MUT[i]['operador'] in ('lógico', 'comparação invertida', 'comando apagado')]
resto = [i for i in esc if i not in limite + valor + cem + logica]
assert set(valor + cem) <= set(esc) and len(limite) + len(valor) + len(cem) + len(logica) + len(resto) == 31, (len(limite), len(logica), resto)
R['escapados'] = {'n': len(esc), 'um_passo_no_limite': len(limite), 'valor_do_limite': len(valor), 'cem_por_cento_e_um': len(cem), 'regra': len(logica), 'outros': resto}
minimo = le(E / 'minimo.json')
grupos = collections.OrderedDict([('lab', [920, 922]), ('sem_calcario', [934, 939, 940, 941, 942, 945, 948]), ('gesso', [954, 969, 970, 975, 977, 989, 990]),
                                  ('observar', [1006, 1008, 1011, 1016, 1024, 1025, 1029]), ('calagem', [1075, 1089, 1092, 1096, 1098]), ('serie', [152]), ('zarc', [659]), ('et0', [714])])
assert sorted(sum(grupos.values(), [])) == sorted(esc)
assert {MUT[i]['funcao'] for i in grupos['lab'] + grupos['sem_calcario'] + grupos['gesso']} == {'recomendar'}
R['grupos'] = {k: {'n': len(v), 'de': 100 * min(minimo['chance'][str(i)] for i in v), 'ate': 100 * max(minimo['chance'][str(i)] for i in v)} for k, v in grupos.items()}
no_limite = set(limite) | set(valor)
R['entradas_no_limite'] = sum(bool(no_limite & set(x['revela'])) for x in minimo['conjunto'])
bloco = {int(k): v for k, v in json.loads((E / 'blocos.json').read_text()).items()}
revelados = sorted({i for x in minimo['conjunto'] for i in x['revela']})
R['blocos'] = {'por_camada': {c: sum(c in v for v in bloco.values()) for c in 'UPLOD'}, 'alguma': sum(bool(v) for v in bloco.values()), 'nenhuma': sum(not v for v in bloco.values()),
               'escapados': len(revelados), 'escapados_executados': sum(bool(bloco[i]) for i in revelados)}
assert len(bloco) == 1099 and R['blocos']['escapados'] == 31
R['laudo_solo'] = sum(len(grupos[k]) for k in ('lab', 'sem_calcario', 'gesso', 'observar', 'calagem'))
R['maior_calcario'] = max(x['para'] for x in T['sobra']['lista'] if x['onde'] == 'dose_t_ha' and x['de'] == 0)

# 4 ---- exemplos: o menor trecho de cada tipo, em agua.js ou agro.js, com o trecho em volta
ex = {}
for o in T['operadores']:
    c = [m for m in MUT.values() if m['operador'] == o]
    c.sort(key=lambda m: (len(m['trecho']), m['id']))
    ex[o] = [{'id': m['id'], 'funcao': m['funcao'], 'velho': m['velho'], 'novo': m['novo'], 'trecho': m['trecho']} for m in c[:12]]
R['exemplos'] = ex

# 5 ---- tempos (s) numa máquina de quatro núcleos
F, L, O = le(A / 'a4_fatos.json'), le(E / 'tempo_lean.json'), le(E / 'tempo_o.json')
R['tempo'] = {'U': F['tempo_s']['U'], 'P': F['tempo_s']['P'], 'L': round(L['js_s'] + L['lean_4_processos_s'] + L['grade_s'], 1), 'O': O['mediana'], 'D': F['tempo_s']['D']}
R['tempo']['soma'] = round(sum(R['tempo'].values()), 1)
reg = [json.loads(x) for f in sorted((E / 'resultados').glob('w*.jsonl')) for x in f.read_text(encoding='utf-8').splitlines()]
R['experimento'] = {'execucoes': len(reg), 'horas_de_um_nucleo': round(sum(x['s'] for x in reg) / 3600, 1)}
R['depois_dos_dois'] = T['uniao']['pegos'] - T['pares']['UP']
R['maior_diferenca_O'] = max(x['maior_diferenca_mm'] for x in O['et0'])
SOIL = Path(REPOSITORIO + '/SOIL')
lin = lambda *p: sum(len((SOIL / x).read_text(encoding='utf-8').splitlines()) for x in p)
R['linhas'] = {'U': F['U']['linhas'], 'P': F['python'], 'L': F['lean'] + sum(F['prova_apoio'].values()), 'O': lin('ferramentas/conferir_programas.py'), 'D': lin('web/verificacao.js')}
R['gerador'] = len((E / 'ferr' / 'gera_mutantes.js').read_text(encoding='utf-8').splitlines())
(A / 'a4_mais.json').write_text(json.dumps(R, ensure_ascii=False, indent=1), encoding='utf-8')
print(json.dumps({k: v for k, v in R.items() if k != 'exemplos'}, ensure_ascii=False, indent=1))
for o, v in ex.items():
    print('==', o)
    for m in v[:7]:
        print('  ', m['id'], m['funcao'], '|', m['velho'], '->', m['novo'], '|', m['trecho'][:130])
assert math.isfinite(R['tempo']['soma'])
