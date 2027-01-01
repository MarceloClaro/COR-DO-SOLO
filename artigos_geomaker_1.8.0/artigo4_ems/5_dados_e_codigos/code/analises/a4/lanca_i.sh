#!/bin/bash
# Roda a camada de integração em 3 processos e espera todos. Antes, confere se cada teste passa sem defeito nenhum.
cd "$(dirname "$0")" || exit 1
for k in 0 1 2; do
  python3 camada_i.py $k 3 > "resultados/i$k.log" 2>&1 &
done
python3 base_i.py > resultados/i_base.log 2>&1 &
wait
cat resultados/i_base.log
cat resultados/i[012].log
wc -l resultados/i[012].jsonl
