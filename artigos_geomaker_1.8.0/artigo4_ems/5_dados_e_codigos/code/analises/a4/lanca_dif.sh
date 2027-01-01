#!/bin/bash
# Compara original e defeituosa em entradas sorteadas. Uso: bash lanca_dif.sh vivos|todos processos entradas
cd "$(dirname "$0")" || exit 1
for k in $(seq 0 $(($2 - 1))); do
  node ferr/dif_vivos.js ${COR_DO_SOLO:?informe a pasta do projeto} mutantes_todos.json "dif/$1.json" "dif/r_$1_$k.json" "$k" "$2" "$3" > "dif/$1_$k.log" 2>&1 &
done
wait
cat dif/"$1"_*.log
