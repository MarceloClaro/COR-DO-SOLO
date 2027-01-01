#!/bin/bash
# Responde com o Lean as linhas novas dos defeitos. Uso: novas_lean.sh amostra|resto
L=${LEAN_PASTA:?informe a pasta do Lean}
export ELAN_HOME=$L/elan PATH=$L/elan/bin:$PATH MATHLIB_CACHE_DIR=$L/cache
A="$(cd "$(dirname "$0")" && pwd)"
cd ${COR_DO_SOLO:?informe a pasta do projeto}/SOIL || exit 1
python3 "$A/novas_lean.py" "$1" > "$A/log/novas_$1.log" 2>&1
tail -4 "$A/log/novas_$1.log"
