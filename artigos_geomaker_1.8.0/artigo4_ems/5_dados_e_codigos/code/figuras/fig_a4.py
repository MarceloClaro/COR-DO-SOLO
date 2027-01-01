"""Figuras do artigo 4 (Environmental Modelling & Software), em inglês. Saem de a4_resultados.json, a4/mutantes_todos.json, a4/minimo.json e
a4/historico.json; a figura 1 é um esquema e a 2 refaz em precisão dupla a conta da fronteira. Uso: python3 fig_a4.py [1..5]"""
from caminhos import FIGURAS  # noqa: E402
import json
import sys
from fractions import Fraction

import numpy as np

sys.path.insert(0, FIGURAS)
from fig_comum import (AN, AZUL, BASE, CINZA, EIXO, GRADE, LARANJA, SEQ, TINTA, TINTA2, cm, estilo, grade, grava, painel, plt)  # noqa: E402
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch, Rectangle  # noqa: E402

estilo('Liberation Sans', 8.5)
le = lambda f: json.load(open(AN / f, encoding='utf-8'))
R, HIST, MINI = le('a4_resultados.json'), le('a4/historico.json'), le('a4/minimo.json')
SAI = BASE / 'figuras' / 'a4'
FORM = ('png', 'tif', 'pdf')
CAM = ['U', 'P', 'L', 'O', 'D']
NOMES = {'U': 'Unit tests', 'P': 'Python twin', 'L': 'Exact check', 'O': 'Published software', 'D': 'On-device re-check'}
FUNC = {'et0Fao56': 'Reference evapotranspiration of a day', 'classeTextural': 'Soil texture class and water retention', 'recomendar': 'Lime and gypsum advice',
        'balancoIrrigado': 'Water balance with irrigation', 'salinidade': 'Salinity and leaching', 'zarcAD': 'Available water class', 'planoMensal': 'Monthly irrigation need',
        'evaporacaoIntervalo': 'Bare-soil evaporation, daily band', 'et0Diaria': 'Evapotranspiration series, corrected', 'calagem': 'Lime from Al, Ca and Mg',
        'observar': 'Observations for the class criteria', 'evaporacaoFaixa': 'Bare-soil evaporation, total', 'balancoIntervalo': 'Root-zone water balance, band',
        'decisao': 'Irrigation decision', 'propagarFaixa': 'Day-by-day propagation of a band', 'caminhoSuperficie': 'Drying path of the surface layer',
        'percentilSeco': 'Dry-year percentile', 'mesDasEstacoes': 'Monthly correction from stations', 'probabilidades': 'Soil class probabilities', 'brutos': 'Gross irrigation depth',
        'fracaoP': 'Depletion fraction', 'pDoLimiar': 'Depletion fraction, upland rice', 'extremos': 'Extremes of a band', 'limitar': 'Limits of a value',
        'maiorEt0': 'Largest evapotranspiration', 'pDoDia': 'Depletion fraction of the day'}
OPER = {'aritmético': 'Arithmetic operator', 'constante inteira': 'Integer constant plus one', 'comparação invertida': 'Inverted comparison', 'comando apagado': 'Deleted statement',
        'limite da comparação': 'Comparison boundary', 'lógico': 'Logical operator', 'argumentos trocados': 'Swapped arguments', 'algarismos trocados': 'Swapped digits',
        'constante +1%': 'Constant plus 1%', 'negação': 'Removed negation', 'mínimo e máximo': 'Minimum and maximum', 'sinal': 'Changed sign'}
assert set(FUNC) == set(R['por_funcao']) and set(OPER) == set(R['por_operador'])


def fig1():
    """Quem deriva de quem e o que cada camada compara."""
    fig = plt.figure(figsize=(cm(17), cm(9.2)))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 170)
    ax.set_ylim(0, 92)
    ax.axis('off')

    def caixa(x, y, w, h, titulo, linhas, cor, cheia=False):
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle='round,pad=0,rounding_size=1.6', fc=cor if cheia else 'white', ec=cor, lw=1.1, zorder=2))
        topo = y + h - 3.0
        ax.text(x + w / 2, topo, titulo, ha='center', va='top', fontsize=8.2, fontweight='bold', color='white' if cheia else TINTA, zorder=3)
        ax.text(x + w / 2, topo - 5.0, '\n'.join(linhas), ha='center', va='top', fontsize=7.2, color='white' if cheia else TINTA2, linespacing=1.36, zorder=3)

    def linha(pts, ponta=True, dupla=False, cor=TINTA2, tr='-'):
        for a, b in zip(pts[:-2], pts[1:-1]):
            ax.plot([a[0], b[0]], [a[1], b[1]], color=cor, lw=1, ls=tr, zorder=1, solid_capstyle='butt')
        ax.add_patch(FancyArrowPatch(pts[-2], pts[-1], arrowstyle='<|-|>' if dupla else '-|>' if ponta else '-', mutation_scale=8, color=cor, lw=1, ls=tr, shrinkA=0, shrinkB=0, zorder=1))

    caixa(30, 76, 66, 13.5, 'Written specification', ['equations, units, limits and refusals'], CINZA)
    caixa(118, 76, 50, 13.5, 'Published methods', ['FAO papers, manuals, classification'], CINZA)
    linha([(118, 82.7), (96, 82.7)])
    linha([(150, 76), (150, 66)])
    caixa(2, 42, 40, 24, 'P  Python twin', ['same specification, same', 'algorithm, second language;', 'frozen cases compared', 'to 10$^{-9}$'], AZUL)
    caixa(54, 42, 28, 24, 'Application', ['JavaScript,', '26 functions', 'under test'], '#1b64be', True)
    caixa(94, 42, 34, 24, 'L  Exact check', ['fractions in Lean 4, with', 'the definitions used in', '70 theorems; compared', 'to 10$^{-9}$'], AZUL)
    caixa(132, 42, 36, 24, 'O  Published software', ['RefET and pyfao56;', 'evapotranspiration', 'only, compared to', '0.002 mm/day'], AZUL)
    for x in (22, 63, 104):
        ax.plot([63, x], [71, 71], color=TINTA2, lw=1, zorder=1)
        linha([(x, 71), (x, 66)])
    ax.plot([63, 63], [76, 71], color=TINTA2, lw=1, zorder=1)
    linha([(42, 54), (54, 54)], dupla=True, cor=AZUL)
    linha([(82, 54), (94, 54)], dupla=True, cor=AZUL)
    linha([(150, 42), (150, 36.5), (77, 36.5), (77, 42)], cor=AZUL)
    caixa(2, 4, 60, 22, 'U  Unit tests', ['184 tests with expected values from published', 'examples and tables, hand calculations and', 'independent scripts'], AZUL)
    caixa(70, 4, 98, 22, 'D  On-device re-check', ['a second method for up to 22 accounts of the report on the screen,', 'written without calling the modules that made them;', 'runs on the phone, with the data of the user'], AZUL)
    linha([(48, 26), (48, 31), (60, 31), (60, 42)], cor=AZUL)
    linha([(72, 26), (72, 42)], cor=AZUL)
    grava(fig, SAI / 'Figure_1', formatos=FORM, dpi=600)


def fig2():
    """O defeito real: as 51 composições exatamente na fronteira entre areia e areia franca."""
    erradas = {(q['silte'], q['argila']) for q in HIST['quais']}
    pts = []
    for c in range(0, 101, 2):
        s = 150 - 3 * c // 2
        esq = s / 10 + 1.5 * (c / 10)
        pts.append((c, s, float(Fraction(esq) - 15) * 1e15, esq < 15))
    assert {(s, c) for c, s, _, e in pts if e} == erradas and len(pts) == 51
    fig, (a, b) = plt.subplots(1, 2, figsize=(cm(17), cm(7)), gridspec_kw={'width_ratios': [1, 1.12], 'wspace': 0.3})
    a.plot([0, 100], [150, 0], color=EIXO, lw=1, zorder=1)
    a.text(22, 34, 'Sand', fontsize=9, color=TINTA2, ha='center', bbox={'fc': 'white', 'ec': 'none', 'pad': 1.2})
    a.text(78, 96, 'Loamy sand', fontsize=9, color=TINTA2, ha='center', bbox={'fc': 'white', 'ec': 'none', 'pad': 1.2})
    for ax, i in ((a, 1), (b, 2)):
        ax.scatter([p[0] for p in pts if not p[3]], [p[i] for p in pts if not p[3]], s=15, c=AZUL, lw=0.7, ec='white', zorder=3, label='classified as loamy sand (correct)')
        ax.scatter([p[0] for p in pts if p[3]], [p[i] for p in pts if p[3]], s=34, c=LARANJA, marker='D', lw=0.7, ec='white', zorder=4, label='classified as sand (wrong)')
        ax.set_xlabel('Clay (g/kg)')
        ax.set_xlim(-3, 104)
        grade(ax)
    a.set_ylim(-6, 158)
    a.set_ylabel('Silt (g/kg)')
    b.set_ylabel('Computed value − 15 (× 10$^{-15}$)')
    b.set_ylim(-2.6, 2.6)
    b.axhline(0, color=EIXO, lw=0.9, zorder=1)
    painel(a, 'a', 'Compositions on the boundary')
    painel(b, 'b', 'Rounding error of silt + 1.5 clay')
    h, t = a.get_legend_handles_labels()
    fig.legend(h, t, loc='lower center', ncol=2, bbox_to_anchor=(0.5, -0.115), handletextpad=0.3, columnspacing=2.2)
    grava(fig, SAI / 'Figure_2', formatos=FORM, dpi=600)


def fig3():
    """Detecção por camada, defeitos vistos por uma só e cenários."""
    n, m = R['n'], R['uniao']['mudos']
    fig = plt.figure(figsize=(cm(17), cm(12.6)))
    g = fig.add_gridspec(2, 2, width_ratios=[1.75, 1], height_ratios=[1.12, 1], hspace=0.62, wspace=0.1)
    a, b, c = fig.add_subplot(g[0, 0]), fig.add_subplot(g[0, 1]), fig.add_subplot(g[1, :])
    y = np.arange(6)[::-1]
    q = [R['camadas'][k] for k in CAM]
    tod = [(z['taxa_alcance'], z['ic_alcance']) for z in q] + [(R['uniao']['taxa'], R['uniao']['ic'])]
    mud = [(z['taxa_mudos'], z['ic_mudos']) for z in q] + [(100 * R['uniao']['mudos_pegos'] / m, R['uniao']['ic_mudos'])]
    for cor, dados, d, rot in ((AZUL, tod, 0.15, 'all defects'), (LARANJA, mud, -0.15, 'silent defects only')):
        for yy, (v, i) in zip(y, dados):
            if i:
                a.plot(i, [yy + d] * 2, color=cor, lw=1.5, alpha=0.55, zorder=2)
        a.scatter([v for v, _ in dados], y + d, s=34, c=cor, ec='white', lw=0.8, zorder=3, label=rot)
        for yy, (v, _) in zip(y, dados):
            a.text(111.5 if d > 0 else 123.5, yy, f'{v:.1f}', va='center', ha='right', fontsize=7.8, color=TINTA)
    a.text(111.5, 5.72, 'all', ha='right', va='center', fontsize=7.4, color=TINTA2)
    a.text(123.5, 5.72, 'silent', ha='right', va='center', fontsize=7.4, color=TINTA2)
    a.set_yticks(y, [f'{k}  {NOMES[k]}' for k in CAM] + ['Any of the five'], color=TINTA)
    a.set_xlim(0, 125)
    a.set_xticks(range(0, 101, 20))
    a.set_ylim(-0.6, 6.0)
    a.set_xlabel('Defects detected (% of those in functions the layer executes)')
    grade(a, 'x')
    painel(a, 'a', 'Detection by layer')
    a.legend(loc='upper center', bbox_to_anchor=(0.45, -0.24), ncol=2, handletextpad=0.2, columnspacing=1.8)
    so = [R['camadas'][k]['so_ela'] for k in CAM]
    b.barh(y[:5], so, height=0.5, color=AZUL, zorder=2)
    for yy, v in zip(y[:5], so):
        b.text(v + 2.5, yy, str(v), va='center', fontsize=7.8, color=TINTA2)
    b.set_ylim(-0.6, 6.0)
    b.set_yticks([])
    b.set_xlim(0, 104)
    b.set_xlabel('Number of defects')
    grade(b, 'x')
    b.spines['left'].set_visible(True)
    painel(b, 'b', 'Seen by this layer only')
    cen = [('All five layers', R['uniao']['pegos'], R['uniao']['mudos_pegos']), ('Without the exact check', R['cenarios']['sem_exata'], R['cenarios_mudos']['sem_exata']),
           ('Twin repeats the error', R['cenarios']['gemeo_repete_o_erro'], R['cenarios_mudos']['gemeo_repete_o_erro']),
           ('Twin and unit tests repeat the error', R['cenarios']['gemeo_e_testes_repetem'], R['cenarios_mudos']['gemeo_e_testes_repetem']),
           ('Re-check on the phone only', R['cenarios']['so_no_aparelho'], R['cenarios_mudos']['so_no_aparelho'])]
    yc = np.arange(len(cen))[::-1]
    for cor, i, tot, d in ((AZUL, 1, n, 0.19), (LARANJA, 2, m, -0.19)):
        v = [100 * z[i] / tot for z in cen]
        c.barh(yc + d, v, height=0.34, color=cor, zorder=2)
        for yy, x in zip(yc + d, v):
            c.text(x + 1, yy, f'{x:.1f}', va='center', fontsize=7.8, color=TINTA2)
    c.set_yticks(yc, [z[0] for z in cen], color=TINTA)
    c.set_xlim(0, 100)
    c.set_xlabel(f'Defects detected (% of all {n:,}, or of the {m} silent ones)')
    grade(c, 'x')
    painel(c, 'c', 'What is left when layers fail together')
    grava(fig, SAI / 'Figure_3', formatos=FORM, dpi=600)


def calor(ax, linhas, rotulos, nums, larg, rot_x):
    """Quadro de calor com números; cinza onde a camada não executa a função."""
    for i, ln in enumerate(linhas):
        for j, v in enumerate(ln):
            y = len(linhas) - 1 - i
            if v is None:
                ax.add_patch(Rectangle((j + 0.03, y + 0.05), 0.94, 0.9, fc='#f3f3f3', ec='none'))
                ax.text(j + 0.5, y + 0.47, '–', ha='center', va='center', fontsize=7, color='#8f8f8f')
            else:
                ax.add_patch(Rectangle((j + 0.03, y + 0.05), 0.94, 0.9, fc=SEQ(v / 100), ec='none'))
                ax.text(j + 0.5, y + 0.47, f'{v:.0f}', ha='center', va='center', fontsize=7.2, color='white' if v >= 58 else TINTA)
    k = len(rot_x)
    ax.set_xlim(0, k)
    ax.set_ylim(0, len(linhas))
    ax.set_xticks(np.arange(k) + 0.5, rot_x, color=TINTA)
    ax.xaxis.tick_top()
    ax.set_yticks(len(linhas) - 0.5 - np.arange(len(linhas)), [f'{r}  ({q})' for r, q in zip(rotulos, nums)], color=TINTA)
    ax.tick_params(axis='both', labelsize=7.6, pad=2)
    for s in ax.spines.values():
        s.set_visible(False)


def fig4():
    """Porcentagem detectada por função e por operador, em cada camada."""
    fig, (a, b) = plt.subplots(1, 2, figsize=(cm(17), cm(12.8)), gridspec_kw={'width_ratios': [1, 1], 'wspace': 1.02})
    ordem = sorted(R['por_funcao'].items(), key=lambda z: -z[1]['n'])
    lin = [[None if z[k] is None else 100 * z[k] / z['n'] for k in CAM] + [100 * z['uniao'] / z['n']] for _, z in ordem]
    calor(a, lin, [FUNC[k] for k, _ in ordem], [z['n'] for _, z in ordem], 6, CAM + ['any'])
    oper = sorted(R['por_operador'].items(), key=lambda z: -z[1]['n'])
    lin = [[100 * z[k][0] / z[k][1] if z[k][1] else None for k in CAM] + [100 * z['uniao'] / z['n']] for _, z in oper]
    calor(b, lin, [OPER[k] for k, _ in oper], [z['n'] for _, z in oper], 6, CAM + ['any'])
    pa, pb = a.get_position(), b.get_position()
    b.set_position([pb.x0, pa.y1 - pa.height * 12 / 26, pb.width, pa.height * 12 / 26])
    a.set_title('(a) By function', loc='left', x=-1.42, pad=16)
    b.set_title('(b) By type of defect', loc='left', x=-1.0, pad=16)
    e = fig.add_axes([pb.x0 - 0.13, pa.y0 + 0.17, pb.width + 0.13, 0.018])
    e.imshow(np.linspace(0, 1, 256)[None, :], aspect='auto', cmap=SEQ, extent=[0, 100, 0, 1])
    e.set_yticks([])
    e.set_xticks([0, 25, 50, 75, 100])
    e.set_xlabel('Defects detected (%)')
    for s in e.spines.values():
        s.set_visible(False)
    fig.text(pb.x0 - 0.13, pa.y0 + 0.235, 'U unit tests    P Python twin    L exact check\nO published software    D on-device re-check\n– function not executed by the layer', fontsize=7.6, color=TINTA2,
             linespacing=1.5, va='bottom')
    grava(fig, SAI / 'Figure_4', formatos=FORM, dpi=600)


def fig5():
    """Destino dos defeitos pelo efeito no app, e os 31 que escaparam mudando número ou recusa."""
    ef, sb = R['efeito_app'], R['sobra']['efeito_app']
    ch = [('numero', 'Changes a number or a decision'), ('recusa', 'Refusal, crash or endless loop'), ('texto', 'Changes only a message'), ('arredondamento', 'Changes only the rounding shown'),
          ('nada', 'No difference seen')]
    fig, (a, b) = plt.subplots(2, 1, figsize=(cm(17), cm(12)), gridspec_kw={'height_ratios': [1, 1.25], 'hspace': 0.72})
    y = np.arange(len(ch))[::-1]
    for yy, (k, _) in zip(y, ch):
        fora = sb.get(k, 0)
        visto = ef[k] - fora
        if visto:
            a.barh(yy, visto - (1.6 if fora else 0), height=0.56, color=AZUL, zorder=2)
        if fora:
            a.barh(yy, fora, left=visto, height=0.56, color=LARANJA, zorder=2)
        a.text(ef[k] + 9, yy, f'{visto} caught, {fora} escaped', va='center', fontsize=7.8, color=TINTA2, bbox={'fc': 'white', 'ec': 'none', 'pad': 1.2})
    a.set_yticks(y, [r for _, r in ch], color=TINTA)
    a.set_xlim(0, 980)
    a.set_xticks([0, 200, 400, 600, 800])
    a.set_xlabel('Number of defects')
    grade(a, 'x')
    painel(a, 'a', 'Effect of the 1,099 defects in the application, and their fate')
    for cor, r in ((AZUL, 'caught'), (LARANJA, 'escaped')):
        a.barh([-9], [1], color=cor, label=r)
    a.set_ylim(-0.6, 4.6)
    a.legend(loc='lower right', bbox_to_anchor=(1, 0.08), ncol=1, handlelength=0.9, handletextpad=0.5)
    ch = MINI['chance']
    MUT = {m['id']: m for m in le('a4/mutantes_todos.json')}
    fs = ['recomendar', 'observar', 'calagem', 'et0Diaria', 'zarcAD', 'et0Fao56']
    lados = {}
    for i, v in sorted(ch.items(), key=lambda z: z[1]):
        k = fs.index(MUT[int(i)]['funcao'])
        u = lados.setdefault((k, round(np.log10(v), 1)), [])
        d = [0, 0.24, -0.24, 0.48, -0.48][len(u)]
        u.append(i)
        b.scatter([100 * v], [len(fs) - 1 - k + d], s=26, c=LARANJA, ec='white', lw=0.7, zorder=3)
    b.set_xscale('log')
    b.set_xlim(0.014, 125)
    b.set_xticks([0.02, 0.1, 1, 10, 100], ['0.02', '0.1', '1', '10', '100'])
    b.set_yticks(range(len(fs))[::-1], [FUNC[f] for f in fs], color=TINTA)
    b.set_ylim(-0.6, len(fs) - 0.35)
    b.set_xlabel('Random inputs in which the result changes (%)')
    b.grid(True, axis='both')
    b.minorticks_off()
    b.spines['left'].set_visible(False)
    painel(b, 'b', 'The 31 escaped defects that change a number or a refusal')
    grava(fig, SAI / 'Figure_5', formatos=FORM, dpi=600)


if __name__ == '__main__':
    for k in (sys.argv[1:] or ['1', '2', '3', '4', '5']):
        globals()['fig' + k]()
