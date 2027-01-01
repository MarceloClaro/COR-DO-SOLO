"""Figuras do artigo 1 (RBClima). Todas saem dos resultados gravados por a1_analise.py. Uso: python3 fig_a1.py [1 2 3 ...]"""
from caminhos import FIGURAS  # noqa: E402
import json
import pickle
import sys

import numpy as np

sys.path.insert(0, FIGURAS)
from fig_comum import (AN, AQUA, AZUL, BASE, CINZA, DIV, EIXO, GRADE, LARANJA, TINTA, TINTA2, AMARELO, brasil, cm, escala_norte, estilo,  # noqa: E402
                       grade, grava, painel, plt)

estilo('Carlito', 9.5)
R = json.load(open(AN / 'a1_resultados.json', encoding='utf-8'))
T = pickle.load(open(AN / 'a1_tabelas.pkl', 'rb'))
por, m = T['por'], T['m']
SAI = BASE / 'figuras' / 'a1'
REG = ['N', 'NE', 'CO', 'SE', 'S']
NOME = {'BR': 'Brasil', 'N': 'Norte', 'NE': 'Nordeste', 'CO': 'Centro-Oeste', 'SE': 'Sudeste', 'S': 'Sul'}
v = lambda x, c=1: f'{x:.{c}f}'.replace('.', ',')


def fig1():
    """Viés da ET0 por estação, antes e depois."""
    fig, eixos = plt.subplots(1, 2, figsize=(cm(16), cm(8.6)), gridspec_kw={'wspace': 0.02})
    antes = 100 * por['vies_antes'] / por['media']
    depois = 100 * por['vies_depois'] / por['media']
    for ax, val, t in ((eixos[0], antes, 'NASA POWER sem correção'), (eixos[1], depois, 'Corrigida pelas estações vizinhas')):
        brasil(ax)
        o = np.argsort(np.abs(val.values))
        pts = ax.scatter(por['lon'].values[o], por['lat'].values[o], c=val.values[o], cmap=DIV, vmin=-50, vmax=50, s=13, lw=0.35,
                         edgecolors='white', zorder=3)
        ax.set_title(f'({"ab"[ax is eixos[1]]}) {t}', loc='left', fontsize=9.6, pad=2)
    escala_norte(eixos[0])
    cax = fig.add_axes([0.32, 0.045, 0.38, 0.024])
    b = fig.colorbar(pts, cax=cax, orientation='horizontal', extend='both')
    b.outline.set_visible(False)
    b.set_ticks([-50, -25, 0, 25, 50])
    b.set_ticklabels(['−50', '−25', '0', '25', '50'])
    b.set_label('Viés da ET$_0$ média da estação (%)', fontsize=8.6)
    grava(fig, SAI / 'figura1_mapas_vies', formatos=('png', 'tif'))


def fig2():
    """Parcela de cada variável no erro quadrático e no viés."""
    fig, (a, b) = plt.subplots(1, 2, figsize=(cm(16), cm(7.6)), gridspec_kw={'wspace': 0.42, 'width_ratios': [1.12, 1]})
    comp = [('vento', 'Vento', AZUL), ('temperatura', 'Temperatura', LARANJA), ('radiacao', 'Radiação', AQUA), ('orvalho', 'Ponto de orvalho', AMARELO)]
    ordem = ['BR'] + REG
    y = np.arange(len(ordem))[::-1]
    for yy, r in zip(y, ordem):
        x = 0
        s = R['shapley'][r]['eqm_pct']
        for k, _, cor in comp:
            w = max(s[k], 0)
            a.barh(yy, w, left=x, height=0.58, color=cor, edgecolor='white', linewidth=1.3, zorder=3)
            if w >= 12:
                a.text(x + 1.8, yy, f'{w:.0f}', va='center', fontsize=8.3, color='white' if cor == AZUL else TINTA, zorder=4)
            x += w
    a.set_yticks(y, [NOME[r] for r in ordem], color=TINTA)
    a.set_xlim(0, 104)
    a.set_xticks([0, 25, 50, 75, 100])
    a.set_xlabel('Parcela do erro quadrático médio (%)')
    painel(a, 'a')
    for s in ('left', 'bottom'):
        a.spines[s].set_visible(False)
    a.grid(True, axis='x')
    fig.legend([plt.Rectangle((0, 0), 1, 1, color=c) for _, _, c in comp] + [plt.Line2D([], [], marker='D', ms=4.5, color=TINTA, lw=0)],
               [n for _, n, _ in comp] + ['Viés total (painel b)'], loc='upper center', ncol=5,
               bbox_to_anchor=(0.5, 1.045), handlelength=1, handleheight=1, columnspacing=1.4)
    h = 0.19
    for j, (k, _, cor) in enumerate(comp):
        val = [R['shapley'][r]['vies'][k] for r in ordem]
        b.barh(y + (1.5 - j) * h, val, height=h * 0.86, color=cor, zorder=3)
    tot = [R['shapley'][r]['vies_total'] for r in ordem]
    b.scatter(tot, y, marker='D', s=17, color=TINTA, zorder=5, edgecolors='white', linewidths=0.8)
    for yy, t in zip(y, tot):
        b.text(t + (1.0 if t > 0 else -1.0), yy, f'{"+" if t > 0 else "−"}{v(abs(t))}', va='center', ha='left' if t > 0 else 'right', fontsize=8.3, color=TINTA)
    b.axvline(0, color=EIXO, lw=0.9, zorder=2)
    b.set_yticks(y, [NOME[r] for r in ordem], color=TINTA)
    b.set_xlim(-9.5, 25)
    b.set_xticks([-5, 0, 5, 10, 15, 20], ['−5', '0', '5', '10', '15', '20'])
    b.set_xlabel('Contribuição ao viés (pontos percentuais)')
    painel(b, 'b')
    for s in ('left', 'bottom'):
        b.spines[s].set_visible(False)
    b.grid(True, axis='x')
    grava(fig, SAI / 'figura2_decomposicao', formatos=('png', 'tif'))


def fig3():
    """Razão do vento e viés da ET0 por estação."""
    fig, ax = plt.subplots(figsize=(cm(12.5), cm(7.8)))
    raz = por['u_p'] / por['u_e']
    vi = 100 * por['vies_antes'] / por['media']
    ax.axhline(0, color=EIXO, lw=0.9)
    ax.axvline(1, color=EIXO, lw=0.9)
    outros = ~por['regiao'].isin(['NE', 'S'])
    for q, cor, n in ((outros, CINZA, 'Norte, Centro-Oeste e Sudeste'), (por['regiao'] == 'NE', LARANJA, 'Nordeste'), (por['regiao'] == 'S', AZUL, 'Sul')):
        ax.scatter(raz[q], vi[q], s=17, color=cor, edgecolors='white', linewidths=0.5, label=f'{n} ({int(q.sum())})', zorder=3)
    ax.set_xscale('log')
    ax.set_xticks([0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 4], ['0,02', '0,05', '0,1', '0,25', '0,5', '1', '2', '4'])
    ax.xaxis.set_minor_locator(plt.NullLocator())
    print('razão do vento, menor e maior:', raz.min(), raz.max(), 'viés', vi.min(), vi.max())
    ax.set_xlim(raz.min() * 0.9, raz.max() * 1.1)
    ax.set_ylim(-45, 92)
    ax.set_yticks([-40, -20, 0, 20, 40, 60, 80], ['−40', '−20', '0', '20', '40', '60', '80'])
    ax.set_xlabel('Razão entre o vento da POWER e o da estação (escala logarítmica)')
    ax.set_ylabel('Viés da ET$_0$ (%)')
    grade(ax)
    ax.text(raz.max(), -38, f"Spearman = {v(R['correlacoes']['vies_x_razao_vento']['rho'] if isinstance(R['correlacoes']['vies_x_razao_vento'], dict) else R['correlacoes']['vies_x_razao_vento'][0], 2)}",
            ha='right', color=TINTA2)
    ax.legend(loc='upper left', handletextpad=0.2, borderaxespad=0.1)
    grava(fig, SAI / 'figura3_vento_vies', formatos=('png', 'tif'))


def fig4():
    """Viés mês a mês por região, antes e depois."""
    fig, eixos = plt.subplots(1, 5, figsize=(cm(16), cm(5.9)), sharey=True, gridspec_kw={'wspace': 0.12})
    M = 'JFMAMJJASOND'
    for ax, r in zip(eixos, REG):
        s = R['sazonal'][r]
        ax.axhline(0, color=EIXO, lw=0.9)
        ax.plot(range(12), s['et_p'], color=LARANJA, lw=1.9)
        ax.plot(range(12), s['corrigida'], color=AZUL, lw=1.9)
        k = int(np.argmax(np.abs(s['et_p'])))
        ax.scatter([k], [s['et_p'][k]], s=22, color=LARANJA, edgecolors='white', linewidths=1, zorder=4)
        t = s['et_p'][k]
        ax.text(k, t + (2 if t > 0 else -2), f'{"+" if t > 0 else "−"}{abs(t):.0f}%', ha='center', va='bottom' if t > 0 else 'top', fontsize=8.2)
        ax.set_title(NOME[r], loc='center', fontsize=9.6)
        ax.set_xticks([0, 3, 6, 9, 11], [M[i] for i in (0, 3, 6, 9, 11)])
        ax.set_ylim(-19, 31)
        ax.set_yticks([-10, 0, 10, 20, 30], ['−10', '0', '10', '20', '30'])
        grade(ax)
    eixos[0].set_ylabel('Viés da ET$_0$ (%)')
    fig.legend([plt.Line2D([], [], color=LARANJA, lw=2), plt.Line2D([], [], color=AZUL, lw=2)], ['POWER sem correção', 'Corrigida pelas vizinhas'],
               loc='upper center', ncol=2, bbox_to_anchor=(0.5, 1.10), handlelength=1.4)
    grava(fig, SAI / 'figura4_sazonal', formatos=('png', 'tif'))


def fig5():
    """Quanto a correção perde quando a estação mais próxima fica longe e quando a rede é rala."""
    raio = [(x['raio_km'], x['rmse_pct']) for x in R['raio']]
    fig, (a, b) = plt.subplots(1, 2, figsize=(cm(16), cm(6.4)), sharey=True, gridspec_kw={'wspace': 0.08})
    a.plot([x for x, _ in raio], [y for _, y in raio], color=AZUL, marker='o', ms=5, mec='white', mew=1)
    b_x = [x['estacoes'] for x in R['rede']]
    b.fill_between(b_x, [x['min'] for x in R['rede']], [x['max'] for x in R['rede']], color=AZUL, alpha=0.14, lw=0)
    b.plot(b_x, [x['rmse_pct'] for x in R['rede']], color=AZUL, marker='o', ms=5, mec='white', mew=1)
    b.set_xscale('log')
    b.invert_xaxis()
    b.set_xticks(b_x, [str(x) for x in b_x])
    b.xaxis.set_minor_locator(plt.NullLocator())
    for ax in (a, b):
        ax.axhline(20.2, color=TINTA2, lw=1.1, ls=(0, (5, 3)))
        ax.set_ylim(0, 23)
        ax.set_yticks([0, 5, 10, 15, 20])
        grade(ax)
    a.text(500, 20.7, 'POWER sem correção: 20,2%', ha='right', va='bottom', fontsize=8.6, color=TINTA2)
    a.text(0, 7.7, '9,3%', ha='left', va='top', fontsize=8.6)
    a.text(500, 9.0, '10,5%', ha='right', va='top', fontsize=8.6)
    b.text(477, 7.7, '9,3%', ha='left', va='top', fontsize=8.6)
    b.text(24, 9.2, '10,7%', ha='right', va='top', fontsize=8.6)
    a.set_xlabel('Distância mínima das estações usadas (km)')
    b.set_xlabel('Número de estações na rede')
    a.set_ylabel('Erro (RMSE, % da ET$_0$ média)')
    painel(a, 'a')
    painel(b, 'b')
    grava(fig, SAI / 'figura5_distancia_rede', formatos=('png', 'tif'))


for k in sys.argv[1:] or '12345':
    globals()['fig' + k]()
