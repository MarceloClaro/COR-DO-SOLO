"""Recomputes the main figures of the article from the files in data/ only (no repository, no internet).

Each probability file has ten blocks of 5,390 rows, one block per draw of the simulated colour error, in the row order of profiles.csv.gz.
Usage: python3 check_numbers.py        (needs numpy and pandas)
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

D = Path(__file__).resolve().parent / 'data'
prof = pd.read_csv(D / 'profiles.csv.gz', keep_default_na=False, na_values=[''])
cls = pd.read_csv(D / 'classes.csv')
CLASSES, ORDER_OF = list(cls['class']), dict(zip(cls['class'], cls['order']))
ORDERS = list(dict.fromkeys(cls['order']))
of = np.array([ORDERS.index(ORDER_OF[c]) for c in CLASSES])
y1 = np.array([CLASSES.index(c) for c in prof['class']])
failures = 0


def check(name, value, expected, digits=1):
    global failures
    ok = abs(round(value, digits) - expected) < 1e-9
    failures += not ok
    print(f"{'ok      ' if ok else 'MISMATCH'}  {name}: {value:.{digits}f} (article: {expected:.{digits}f})")


check('profiles', len(prof), 5390, 0)
check('surveys', prof.survey.nunique(), 199, 0)
for file, name, exp in (('national_frequency', 'national frequency', (10.3, 30.6, 25.2, 2.883)), ('place', 'place', (19.4, 42.8, 34.4, None)),
                        ('colour', 'colour', (24.5, 53.5, 33.2, None)), ('colour_place', 'colour + place', (31.2, 60.8, 40.4, 2.194)),
                        ('colour_place_texture', '+ texture', (34.2, 64.5, 45.2, None)), ('full', 'full', (50.0, 80.1, 62.7, 1.559)),
                        ('full_without_place', 'full without place', (45.6, 75.3, 58.4, None))):
    p = pd.read_csv(D / f'probabilities_{file}.csv.gz')[CLASSES].to_numpy(float)
    y = np.tile(y1, len(p) // len(y1))
    rows, rank = np.arange(len(p)), np.argsort(-p, 1, kind='stable')
    order = np.stack([p[:, of == j].sum(1) for j in range(len(ORDERS))], 1)
    check(f'{name}: class right (%)', 100 * (rank[:, 0] == y).mean(), exp[0])
    check(f'{name}: class among the first three (%)', 100 * (rank[:, :3] == y[:, None]).any(1).mean(), exp[1])
    check(f'{name}: order right (%)', 100 * (order.argmax(1) == of[y]).mean(), exp[2])
    if exp[3]:
        # log-loss of probabilities stored with five decimals: agreement to two decimals is what can be asked
        check(f'{name}: log-loss (nats)', -np.log(np.maximum(p[rows, y], 5e-6)).mean(), round(exp[3], 2), 2)
print('all figures agree' if not failures else f'{failures} figures do not agree')
sys.exit(1 if failures else 0)
