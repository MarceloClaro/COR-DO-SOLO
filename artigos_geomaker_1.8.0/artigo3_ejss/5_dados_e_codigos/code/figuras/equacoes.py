"""Equações como imagem (a RBClima recomenda inserir a equação como figura). Uso: python3 equacoes.py"""
from caminhos import FIGURAS  # noqa: E402
import sys

sys.path.insert(0, FIGURAS)
from fig_comum import BASE, plt  # noqa: E402

plt.rcParams.update({'mathtext.fontset': 'stix', 'font.family': 'STIXGeneral'})
EQ = {
    'a1_eq1': r'$ET_0=\dfrac{0{,}408\,\Delta\,(R_n-G)+\gamma\,\dfrac{900}{T+273}\,u_2\,(e_s-e_a)}{\Delta+\gamma\,(1+0{,}34\,u_2)}$',
    'a1_eq2': r'$f_{i,m}=\dfrac{\overline{ET_0}^{\;est}_{i,m}}{\overline{ET_0}^{\;pow}_{i,m}(u_{i,m})}$',
    'a1_eq3': r'$\hat{f}_{m}=\dfrac{\sum_{j=1}^{8}w_j\,f_{j,m}}{\sum_{j=1}^{8}w_j}\,,\qquad \hat{u}_{m}=\dfrac{\sum_{j=1}^{8}w_j\,u_{j,m}}{\sum_{j=1}^{8}w_j}\,,\qquad w_j=\dfrac{1}{(d_j+50)^2}$',
    'a1_eq4': r'$ET_0^{\;cor}=\hat{f}_m\;ET_0^{\;pow}(\hat{u}_m)$',
    'a1_eq5': r'$\varphi_k=\sum_{S\,\subseteq\,V\setminus\{k\}}\dfrac{|S|!\;(|V|-|S|-1)!}{|V|!}\;\left[\,E(S)-E(S\cup\{k\})\,\right]$',
    'a2_eq1': r'$\varphi_k=\sum_{S\,\subseteq\,V\setminus\{k\}}\dfrac{|S|!\;(7-|S|-1)!}{7!}\;\left[\,A(S\cup\{k\})-A(S)\,\right]$',
}
for nome, s in EQ.items():
    fig = plt.figure(figsize=(8, 1.2))
    fig.text(0.02, 0.5, s, fontsize=15, va='center', color='black')
    d = BASE / 'figuras' / 'eq'
    d.mkdir(exist_ok=True, parents=True)
    fig.savefig(d / f'{nome}.png', dpi=600, bbox_inches='tight', pad_inches=0.03, facecolor='white')
    plt.close(fig)
    print(nome)
