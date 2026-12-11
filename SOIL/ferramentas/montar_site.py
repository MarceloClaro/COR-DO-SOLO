"""Monta o site do GitHub Pages: site/ na raiz e o app offline (SOIL/web) em app/.

    python SOIL/ferramentas/montar_site.py _site

O mesmo script roda no workflow .github/workflows/pages.yml e nos testes (tests/test_site.py).
"""
import pathlib
import shutil
import sys

REPO = pathlib.Path(__file__).resolve().parents[2]


def montar(destino):
    destino = pathlib.Path(destino).resolve()
    if destino == REPO or REPO.is_relative_to(destino) or destino.is_relative_to(REPO / "site") \
            or destino.is_relative_to(REPO / "SOIL"):
        raise ValueError(f"destino inseguro para apagar e recriar: {destino}")
    if destino.exists():
        shutil.rmtree(destino)
    shutil.copytree(REPO / "site", destino)
    shutil.copytree(REPO / "SOIL" / "web", destino / "app")
    (destino / ".nojekyll").touch()
    return destino


if __name__ == "__main__":
    d = montar(sys.argv[1] if len(sys.argv) > 1 else REPO / "_site")
    tamanho = sum(f.stat().st_size for f in d.rglob("*") if f.is_file())
    print(f"{d}: {tamanho / 1e6:.1f} MB")
