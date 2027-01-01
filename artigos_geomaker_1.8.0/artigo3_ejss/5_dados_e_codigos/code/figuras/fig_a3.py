"""Figuras do artigo 3 (EJSS), em inglês. Saem de a3_resultados.json, a3_extra.json, a3_tabelas.pkl e a23_previsoes.pkl. Uso: python3 fig_a3.py [1..7]"""
from caminhos import FIGURAS  # noqa: E402
import json
import pickle
import sys

import numpy as np

sys.path.insert(0, FIGURAS)
from fig_comum import (AN, AQUA, AZUL, BASE, CINZA, EIXO, GRADE, LARANJA, SEQ, TINTA, TINTA2, brasil, cm, escala_norte, estilo,  # noqa: E402
                       grade, grava, painel, plt)
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch  # noqa: E402

estilo('Liberation Sans', 8.5)
R = json.load(open(AN / 'a3_resultados.json', encoding='utf-8'))
SAI = BASE / 'figuras' / 'a3'
FORM = ('png', 'tif')
WRB = {'Argissolos': 'Acrisols, Lixisols', 'Cambissolos': 'Cambisols', 'Chernossolos': 'Phaeozems', 'Espodossolos': 'Podzols', 'Gleissolos': 'Gleysols', 'Latossolos': 'Ferralsols',
       'Luvissolos': 'Luvisols', 'Neossolos': 'Leptosols and others', 'Nitossolos': 'Nitisols', 'Organossolos': 'Histosols', 'Planossolos': 'Planosols', 'Plintossolos': 'Plinthosols',
       'Vertissolos': 'Vertisols', 'outras': 'classes outside the list'}
NOME = lambda o: 'Other' if o == 'outras' else o
BIOMA = {'Amazônia': 'Amazon', 'Mata Atlântica': 'Atlantic Forest', 'Cerrado': 'Cerrado', 'Caatinga': 'Caatinga'}
C3 = {'cor+lugar': (AZUL, 'Colour, location'), 'cor+lugar+textura': (LARANJA, 'Colour, location, texture'), 'completo': (AQUA, 'Colour, location, all answers')}


def fig1():
    """Perfis no mapa e quantos por ordem."""
    D = pickle.load(open(AN / 'a23_previsoes.pkl', 'rb'))
    fig, (a, b) = plt.subplots(1, 2, figsize=(cm(17), cm(8.2)), gridspec_kw={'width_ratios': [1.5, 1], 'wspace': 0.84})
    brasil(a)
    a.scatter(D['lon'], D['lat'], s=3.2, c=AZUL, alpha=0.35, lw=0, zorder=3)
    escala_norte(a)
    a.set_anchor('N')
    painel(a, 'a', 'Location of the profiles')
    o = sorted(R['ordens'].items(), key=lambda x: (x[0] != 'outras', x[1]))
    y = np.arange(len(o))
    b.barh(y, [v for _, v in o], height=0.62, color=[CINZA if k == 'outras' else AZUL for k, _ in o], zorder=2)
    for yy, (_, v) in zip(y, o):
        b.text(v + 22, yy, f'{v:,}', va='center', fontsize=7.6, color=TINTA2)
    b.set_yticks(y, [NOME(k) + (f' ({WRB[k]})') for k, _ in o], color=TINTA)
    b.tick_params(axis='y', labelsize=7.4)
    b.set_xlim(0, 1790)
    b.set_xticks([0, 500, 1000, 1500], ['0', '500', '1,000', '1,500'])
    b.set_xlabel('Number of profiles')
    grade(b, 'x')
    painel(b, 'b', 'Profiles per soil order')
    grava(fig, SAI / 'Figure_1', formatos=FORM)


def fig2():
    """Caminho do cálculo."""
    fig = plt.figure(figsize=(cm(17), cm(8.7)))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.set_xlim(0, 170)
    ax.set_ylim(0, 87)
    ax.axis('off')

    def caixa(x, y, w, h, titulo, linhas, cor, cheia=False):
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle='round,pad=0,rounding_size=1.6', fc=cor if cheia else 'white', ec=cor, lw=1.1, zorder=2))
        topo = y + h - 3.1
        ax.text(x + w / 2, topo, titulo, ha='center', va='top', fontsize=8.2, fontweight='bold', color='white' if cheia else TINTA, zorder=3)
        ax.text(x + w / 2, topo - 5.0, '\n'.join(linhas), ha='center', va='top', fontsize=7.3, color='white' if cheia else TINTA2, linespacing=1.36, zorder=3)

    def seta(x1, y1, x2, y2):
        ax.add_patch(FancyArrowPatch((x1, y1), (x2, y2), arrowstyle='-|>', mutation_scale=8, color=TINTA2, lw=1, shrinkA=0, shrinkB=0, zorder=1))

    caixa(2, 58, 38, 25, 'Colour', ['moist Munsell colour at 50 cm,', 'read with a simulated', 'camera error (σ = 2.35 to 9', 'CIELAB units per channel)'], AZUL)
    caixa(2, 33, 38, 21, 'Location', ['coordinates or centre of the', 'municipality, and biome'], AZUL)
    caixa(2, 4, 38, 25, 'Field answers (optional)', ['texture, textural gradient,', 'depth, drainage, structure,', 'clay films, relief'], AZUL)
    caixa(56, 49, 40, 27, 'Conditional frequencies', ['P(colour | class), P(class | place),', 'P(answer | class), with one', 'weight per source fitted by', 'maximum likelihood'], LARANJA)
    caixa(56, 11, 40, 27, 'Gradient-boosted trees', ['110 rounds, up to 8 leaves,', 'missing answers handled', 'by the trees, no', 'imputation'], LARANJA)
    caixa(110, 49, 26, 27, 'Mixture', ['geometric mean', 'of the two', 'probabilities,', 'renormalised'], AQUA)
    caixa(110, 11, 26, 27, 'Threshold', ['10% quantile of', 'P(true class) in', 'the calibration', 'profiles'], AQUA)
    caixa(147, 49, 22, 27, 'Output 1', ['probability of', '23 classes', 'and 14 orders'], TINTA2, True)
    caixa(147, 11, 22, 27, 'Output 2', ['set with the', 'right class in', '90% of cases'], TINTA2, True)
    for y in (70, 43.5, 16.5):
        ax.plot([40, 48], [y, y], color=TINTA2, lw=1, zorder=1)
    ax.plot([48, 48], [16.5, 70], color=TINTA2, lw=1, zorder=1)
    for y in (62.5, 24.5):
        seta(48, y, 56, y)
    seta(96, 62.5, 110, 62.5)
    ax.plot([96, 103, 103], [24.5, 24.5, 58], color=TINTA2, lw=1, zorder=1)
    seta(103, 58, 110, 58)
    seta(123, 49, 123, 38)
    seta(136, 62.5, 147, 62.5)
    seta(136, 24.5, 147, 24.5)
    grava(fig, SAI / 'Figure_2', formatos=FORM)


ENTR = [('frequencia', 'None (national frequency)'), ('lugar', 'Location'), ('cor', 'Colour'), ('cor+lugar', 'Colour, location'), ('cor+lugar+textura', 'Colour, location, texture'),
        ('completo sem lugar', 'Colour, all answers'), ('completo', 'Colour, location, all answers')]


def fig3():
    """Acerto e perda logarítmica por conjunto de informações."""
    fig, ax = plt.subplots(1, 3, figsize=(cm(17), cm(6.6)), sharey=True, gridspec_kw={'wspace': 0.13, 'width_ratios': [1, 1.25, 1]})
    y = np.arange(len(ENTR))[::-1]

    def serie(a, m, cor, marca, nome=None, dy=0.0, c=1):
        for i, (yy, (k, _)) in enumerate(zip(y, ENTR)):
            v, lo, hi = R['desempenho'][k][m]
            a.plot([lo, hi], [yy + dy] * 2, color=cor, lw=4.2, alpha=0.35, zorder=3, solid_capstyle='butt')
            a.plot(v, yy + dy, marca, ms=3.6, mfc=cor, mec=cor, mew=0, zorder=4, label=nome if i == 0 else None)
            a.text(hi + (0.045 if c == 2 else 1.4), yy + dy, f'{v:.{c}f}', va='center', fontsize=7.4, color=TINTA2)

    serie(ax[0], 'ordem', AZUL, 'o')
    serie(ax[1], 'classe', AZUL, 'o', 'most probable class', 0.17)
    serie(ax[1], 'tres', LARANJA, 's', 'three most probable', -0.17)
    serie(ax[2], 'log', AZUL, 'o', c=2)
    ax[0].set_yticks(y, [n for _, n in ENTR], color=TINTA)
    for a, l, t, x, lim in ((ax[0], 'a', 'Order', 'Profiles correct (%)', (0, 78)), (ax[1], 'b', 'Class', 'Profiles correct (%)', (0, 98)), (ax[2], 'c', 'Log-loss', 'Log-loss of the class (nats)', (1.2, 3.25))):
        painel(a, l, t)
        a.set_xlabel(x)
        a.set_xlim(*lim)
        grade(a, 'x')
        a.spines['left'].set_visible(False)
        a.set_ylim(-0.6, len(ENTR) - 0.4)
        a.xaxis.labelpad = 2
    ax[1].legend(loc='upper center', bbox_to_anchor=(0.5, -0.19), ncol=2, handletextpad=0.1, columnspacing=1.0, fontsize=7.6, borderpad=0)
    grava(fig, SAI / 'Figure_3', formatos=FORM)


def fig4():
    """Diagrama de confiabilidade: chance dada contra acerto."""
    fig, ax = plt.subplots(1, 2, figsize=(cm(15), cm(7.6)), sharey=True, gridspec_kw={'wspace': 0.1})
    for a, m, l, t in ((ax[0], 'classe', 'a', 'Most probable class'), (ax[1], 'ordem', 'b', 'Most probable order')):
        a.plot([0, 100], [0, 100], color=EIXO, lw=1, ls=(0, (4, 3)), zorder=1)
        for (k, (cor, nome)), marca in zip(C3.items(), 'osD'):
            f = R['calibracao'][k][m]
            x, yy = [100 * z['chance'] for z in f], [100 * z['acerto'] for z in f]
            for xx, z in zip(x, f):
                a.plot([xx, xx], [100 * z['ic'][0], 100 * z['ic'][1]], color=cor, lw=1, alpha=0.55, zorder=2)
            a.plot(x, yy, marca, ms=5 if marca != 'D' else 4.4, mfc=cor, mec='white', mew=0.7, zorder=4, label=nome)
        painel(a, l, t)
        a.set_xlim(0, 100)
        a.set_ylim(0, 100)
        a.set_xlabel('Mean predicted probability (%)')
        grade(a)
        a.grid(True, axis='x')
    ax[0].set_ylabel('Observed frequency (%)')
    ax[0].legend(loc='upper left', handletextpad=0.3, borderpad=0.1, fontsize=7.8)
    ax[1].annotate('perfect calibration', xy=(12, 12), xytext=(24, 7), fontsize=7.4, color=TINTA2, va='center', arrowprops={'arrowstyle': '-', 'color': EIXO, 'lw': 0.8, 'shrinkA': 1, 'shrinkB': 1})
    grava(fig, SAI / 'Figure_4', formatos=FORM)


def fig5():
    """Conjuntos conformais: tamanho e cobertura por bioma e por ordem."""
    T = pickle.load(open(AN / 'a3_tabelas.pkl', 'rb'))
    fig = plt.figure(figsize=(cm(17), cm(11.8)))
    gs = fig.add_gridspec(2, 2, width_ratios=[1, 1.12], height_ratios=[1, 0.95], wspace=0.62, hspace=0.62)
    a, b, c = fig.add_subplot(gs[0, 0]), fig.add_subplot(gs[1, 0]), fig.add_subplot(gs[:, 1])
    t = np.asarray(T['tam'])
    q = [100 * float((t == i).mean()) for i in range(1, int(t.max()) + 1)]
    a.bar(np.arange(1, len(q) + 1), q, width=0.72, color=AZUL, zorder=2)
    m = R['conformal']['completo']['tamanho'][0]
    a.axvline(m, color=TINTA, lw=1, ls=(0, (4, 2)), zorder=3)
    a.text(m + 0.2, max(q) * 1.02, f'mean {m:.1f}', fontsize=7.6, color=TINTA, va='bottom')
    a.set_xlabel('Number of classes in the set')
    a.set_ylabel('Profiles (%)')
    a.set_xticks(range(1, len(q) + 1, 2 if len(q) > 9 else 1))
    a.set_ylim(0, max(q) * 1.18)
    grade(a)
    painel(a, 'a', 'Size of the 90% sets')
    bi = ['Caatinga', 'Amazônia', 'Cerrado', 'Mata Atlântica']
    y = np.arange(4)[::-1]
    for i, (yy, k) in enumerate(zip(y, bi)):
        v, lo, hi = R['conformal']['completo']['por_bioma'][k]['cobertura']
        b.plot([lo, hi], [yy + 0.14] * 2, color=AZUL, lw=1.6, solid_capstyle='butt', zorder=3)
        b.plot(v, yy + 0.14, 'o', ms=4.8, mfc=AZUL, mec='white', mew=0.8, zorder=4, label='one threshold' if i == 0 else None)
        b.plot(R['conformal_por_bioma']['por_bioma'][k][0], yy - 0.18, 's', ms=5, mfc=LARANJA, mec='white', mew=0.8, zorder=4, label='one per biome' if i == 0 else None)
    b.axvline(90, color=TINTA, lw=1, ls=(0, (4, 2)), zorder=1)
    b.set_yticks(y, [BIOMA[k] for k in bi], color=TINTA)
    b.set_xlim(79, 97)
    b.set_ylim(-0.6, 3.6)
    b.set_xlabel('Sets that contain the right class (%)')
    b.legend(loc='upper center', bbox_to_anchor=(0.42, -0.34), ncol=2, handletextpad=0.2, columnspacing=1.2)
    grade(b, 'x')
    painel(b, 'b', 'Coverage by biome')
    po = R['conformal']['completo']['por_ordem']
    ks = sorted(po, key=lambda k: po[k]['cobertura'][0])
    for yy, k in enumerate(ks):
        v, lo, hi = po[k]['cobertura']
        c.plot([lo, hi], [yy, yy], color=AZUL, lw=1.6, solid_capstyle='butt', zorder=3)
        c.plot(v, yy, 'o', ms=4.4, mfc=AZUL, mec='white', mew=0.8, zorder=4)
    c.axvline(90, color=TINTA, lw=1, ls=(0, (4, 2)), zorder=1)
    c.set_yticks(range(len(ks)), [f"{NOME(k)} ({po[k]['n']:,})" for k in ks], color=TINTA)
    c.set_xlim(38, 101)
    c.set_xlabel('Sets that contain the right class (%)')
    grade(c, 'x')
    painel(c, 'c', 'Coverage by order (one threshold)')
    grava(fig, SAI / 'Figure_5', formatos=FORM)


def fig6():
    """Efeito do erro da cor."""
    fig, ax = plt.subplots(1, 2, figsize=(cm(17.6), cm(7.2)), gridspec_kw={'wspace': 0.62, 'left': 0.08, 'right': 0.86})
    s = sorted(R['erro_da_cor'], key=float)
    x = np.array([float(k) for k in s])
    series = [('completo', AQUA, 'All answers'), ('cor_textura', LARANJA, 'With texture'), ('cor', AZUL, 'Colour, location'), ('cor_sem_lugar', CINZA, 'Colour alone')]
    for a, m, l, t, c in ((ax[0], 'classe', 'a', 'Class', 1), (ax[1], 'ordem', 'b', 'Order', 1)):
        for k, cor, nome in series:
            v = np.array([R['erro_da_cor'][z][k][m] for z in s])
            a.fill_between(x, v[:, 1], v[:, 2], color=cor, alpha=0.16, lw=0, zorder=1)
            a.plot(x, v[:, 0], color=cor, marker='o', ms=4.6, mec='white', mew=0.8, zorder=3)
            a.text(9.15, v[-1, 0], nome, va='center', fontsize=7.6, color=TINTA)
        for xx, tx in ((2.35, 'controlled\nlight'), (4.0, 'white\nreference'), (7.5, 'no\nreference')):
            a.axvline(xx, color=EIXO, lw=0.9, ls=(0, (3, 2)), zorder=0)
            a.text(xx, 73.2, tx, ha='center', va='bottom', fontsize=7.2, color=TINTA2, linespacing=1.05)
        a.set_xlim(2.1, 9.1)
        a.set_ylim(10, 72)
        a.set_xticks(x, [f'{z:g}' for z in x])
        a.set_xlabel('Colour error, σ per CIELAB channel')
        grade(a)
        a.set_title(f'({l}) {t}', loc='left', pad=20)
    ax[0].set_ylabel('Profiles correct (%)')
    grava(fig, SAI / 'Figure_7', formatos=FORM)


def fig7():
    """Matriz de confusão das ordens, em porcentagem da linha."""
    o, m = R['confusao']['ordens'], np.array(R['confusao']['contagem'], float)
    ks = sorted(range(len(o)), key=lambda i: (o[i] == 'outras', -m[i].sum()))
    m = m[ks][:, ks]
    p = 100 * m / m.sum(1, keepdims=True)
    fig, ax = plt.subplots(figsize=(cm(17), cm(11.2)))
    im = ax.imshow(p, cmap=SEQ, vmin=0, vmax=85, aspect='auto')
    for i in range(len(ks)):
        for j in range(len(ks)):
            if p[i, j] >= 0.5:
                ax.text(j, i, f'{p[i, j]:.0f}', ha='center', va='center', fontsize=7.6, color='white' if p[i, j] > 38 else TINTA, fontweight='bold' if i == j else None)
    nm = [NOME(o[k]) for k in ks]
    ax.set_xticks(range(len(ks)), nm, rotation=40, ha='right', color=TINTA, rotation_mode='anchor')
    ax.set_yticks(range(len(ks)), [f'{a} ({round(s):,})' for a, s in zip(nm, m.sum(1))], color=TINTA)
    ax.set_xlabel('Predicted order')
    ax.set_ylabel('Order in the survey (number of profiles)')
    ax.set_xticks(np.arange(-.5, len(ks)), minor=True)
    ax.set_yticks(np.arange(-.5, len(ks)), minor=True)
    ax.grid(which='minor', color='white', lw=1.4)
    ax.tick_params(which='minor', length=0)
    for s in ax.spines.values():
        s.set_visible(False)
    cb = fig.colorbar(im, ax=ax, fraction=0.025, pad=0.015)
    cb.set_label('Profiles of the row (%)')
    cb.outline.set_visible(False)
    grava(fig, SAI / 'Figure_6', formatos=FORM)


if __name__ == '__main__':
    for k in (sys.argv[1:] or '1234567'):
        globals()['fig' + k]()
