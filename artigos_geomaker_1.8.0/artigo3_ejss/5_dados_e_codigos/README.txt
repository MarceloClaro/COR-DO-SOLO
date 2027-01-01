DATA AND CODE FOR ARTICLE 3
Soil class from colour, location and simple field observations: calibrated probabilities for Brazilian soils

1. CONTENTS
data/profiles.csv.gz                     5,390 profiles of 199 surveys: recorded class and order, place, moist colour at 50 cm and field observations
data/classes.csv                         the 23 classes and their orders
data/probabilities_<set>.csv.gz          out-of-fold probability of each class for each set of information. The sets with colour have ten blocks of
                                         5,390 rows, one per draw of the simulated colour error (sigma = 4.0), in the row order of profiles.csv.gz
data/data_dictionary.csv                 columns, units and names of the levels
check_numbers.py                         recomputes the main figures of the article from these files only (about one minute)
traceability_of_numbers.csv              every number of the manuscript, the computed value and the file it comes from
code/analises, code/figuras              all programs for the analyses and the figures, with the results they stored (.json, .csv)

2. CHECK WITHOUT INSTALLING THE PROJECT
python3 check_numbers.py                 (Python 3 with numpy and pandas)

3. REPRODUCE EVERYTHING FROM THE PUBLIC DATA
a) Get the project: https://github.com/MarceloClaro/COR-DO-SOLO, version of 26 December 2026: commit 7410687 (commit e2a0ef7 of the main branch has the same content). Set COR_DO_SOLO to its folder.
b) Get BDSolos, version 2: https://doi.org/10.48432/DDBVFO. The files of municipalities and states are from IBGE.
c) Run, in code/analises: a23_previsoes.py, a3_sorteios.py, a3_analise.py, a3_dados.py, a3_criterios.py, a3_extra.py, a3_extra2.py, a3_ruido.py and
   a3_fora.py. The first lines of each file say what it reads and writes (comments are in Portuguese).
d) Run, in code/figuras: fig_a3.py.
Seeds are fixed. Folds hold out whole surveys. Confidence intervals resample whole surveys 2,000 times.

4. SOURCE AND LICENCE OF THE DATA
Profiles: Embrapa Solos, Dados morfológicos e analíticos de solos do Brasil, version 2, Redape, 2026, licence CC BY-NC 4.0. The files in data/ derive
from it and follow the same licence. The names of the persons who described the profiles are in the original database only: they were not used.
The programs do not yet have a licence; one will be chosen before the public deposit.
Programs and texts were prepared with the assistance of a generative AI tool (Claude, Anthropic) under the direction of the author.
