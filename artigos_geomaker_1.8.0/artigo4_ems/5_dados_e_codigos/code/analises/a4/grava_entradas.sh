#!/bin/bash
# Grava as entradas dos cinco executores da paridade (uma rodada dos testes do repositório, sem mudar nada nele).
A="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$A/entradas"
chmod +x "$A/fake/node"
export NODE_REAL=$(command -v node) DUMP="$A/entradas"
cd ${COR_DO_SOLO:?informe a pasta do projeto}/SOIL
export PATH="$A/fake:$PATH"
for t in agua agro cruzamentos hortalicas motor; do
  python3 -m pytest -q -p no:cacheprovider "tests/test_$t.py" -k paridade_python_javascript > "$A/entradas/$t.log" 2>&1 &
done
wait
tail -qn1 "$A"/entradas/*.log
ls -la "$A/entradas"
cd ${COR_DO_SOLO:?informe a pasta do projeto} && git status --short
