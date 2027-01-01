DATA AND CODE FOR ARTICLE 4
What does each layer of software verification catch? Seeded defects in an offline soil and irrigation application

1. CONTENTS
data/supplementary_data_1_defects.csv    the 1,099 seeded defects and the outcome of each layer
data/supplementary_data_1_README.txt     description of the 28 columns
check_numbers.py                         recomputes the main figures of the article from that list only (a few seconds)
traceability_of_numbers.csv              every number of the manuscript, the computed value and the file it comes from
code/analises/a4/ferr                    generator of the defects (gera_mutantes.js) and comparison on random inputs (dif_vivos.js)
code/analises/a4                         the experiment (prepara.py, roda.py, novas_lean.py, camada_i.py) and its raw outcomes (resultados/*.jsonl)
code/analises, code/figuras              analysis of the outcomes and figures, with the results they stored (.json)

2. CHECK WITHOUT INSTALLING THE PROJECT
python3 check_numbers.py                 (Python 3 with pandas)

3. REPRODUCE THE EXPERIMENT
a) Get the project: https://github.com/MarceloClaro/COR-DO-SOLO, version of 26 December 2026: commit 7410687 (commit e2a0ef7 of the main branch has the same content). Set COR_DO_SOLO to its folder.
b) Node.js 22, Python 3, and, for the exact layer, Lean 4.37.1 with Mathlib (folder SOIL/provas of the project). Set LEAN_PASTA to its folder.
c) In code/analises/a4/ferr run "npm ci" and gera_mutantes.js; in code/analises/a4 run prepara.py, lanca.sh, novas_lean.sh and lanca_i.sh.
   The whole experiment took 3.1 core-hours. It works on copies and does not change the project.
d) Analyses: a4_analise.py, a4_extra.py, a4_fatos.py and a4_mais.py in code/analises. Figures: fig_a4.py in code/figuras.
Comments are in Portuguese. The first lines of each file say what it reads and writes. Seeds are fixed.

4. LICENCES
Weather series used in the tests are public (INMET, NASA POWER). RefET (Apache-2.0) and pyfao56 (public domain) are not included here.
The programs do not yet have a licence; one will be chosen before the public deposit.
Programs and texts were prepared with the assistance of a generative AI tool (Claude, Anthropic) under the direction of the author.
