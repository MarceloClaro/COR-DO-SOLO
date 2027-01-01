#!/bin/bash
# Inicia (ou retoma) os quatro trabalhadores do experimento dos defeitos plantados, em segundo plano.
A="$(cd "$(dirname "$0")" && pwd)"
pkill -f "analises/a4/roda.py"
sleep 2
mkdir -p "$A/log"
export NODE_OPTIONS=--max-old-space-size=1500   # um defeito que consome memória sem fim quebra sozinho, sem derrubar os outros
ulimit -d 3500000                               # 3,5 GB por processo, também fora do heap do V8 (mensagens de erro gigantes)
cd "$A/trab/w0/SOIL" || exit 1
cp ${COR_DO_SOLO:?informe a pasta do projeto}/SOIL/web/*.js web/
node --test tests/js/hortalicas.test.js tests/js/classificacao.test.js 2>&1 | grep -E '^# (pass|fail)'
cd "$A" || exit 1
for k in 0 1 2 3; do
  cp ${COR_DO_SOLO:?informe a pasta do projeto}/SOIL/web/*.js "$A/trab/w$k/SOIL/web/"
  nohup python3 "$A/roda.py" $k > "$A/log/w$k.log" 2>&1 &
done
sleep 15
bash "$A/andamento.sh"
