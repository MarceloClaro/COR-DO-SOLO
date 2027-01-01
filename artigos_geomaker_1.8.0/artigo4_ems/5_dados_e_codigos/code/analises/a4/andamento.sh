#!/bin/bash
# Andamento do experimento dos defeitos plantados: quantos prontos, erros, memória e último resultado de cada trabalhador.
A="$(cd "$(dirname "$0")" && pwd)"
wc -l "$A"/resultados/*.jsonl | tail -1
cat "$A"/log/*.log | tail -3
echo "trabalhadores vivos: $(pgrep -fc 'analises/a4/roda.py')"
free -m | sed -n 2p
dmesg 2>/dev/null | grep -i "killed process" | tail -3
if [[ "$1" == "-v" ]]; then
  ps -eo pid,rss,etimes,args --sort=-rss | head -6 | cut -c1-110
  tail -qn1 "$A"/resultados/*.jsonl | cut -c1-330
fi
