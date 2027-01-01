#!/bin/bash
# Refaz as análises do artigo 3 com os sorteios empilhados. A de validação ao acaso (longa) fica à parte.
cd "$(dirname "$0")" || exit 1
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python3 a3_analise.py > a3_analise.log 2>&1 &
python3 a3_extra2.py > a3_extra2.log 2>&1 &
wait
python3 a3_criterios.py "${DADOS_BRUTOS:?informe a pasta dos dados}/redape/bdsolos.csv" > a3_criterios.log 2>&1
grep -l "Traceback" a3_analise.log a3_extra2.log a3_criterios.log && exit 1
echo feito
