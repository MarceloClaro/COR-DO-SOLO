"""Recomputes the main figures of the article from the list of defects in data/ only (no repository, no internet).

Usage: python3 check_numbers.py        (needs numpy and pandas)
"""
import sys
from pathlib import Path

import pandas as pd

t = pd.read_csv(Path(__file__).resolve().parent / 'data' / 'supplementary_data_1_defects.csv')
L = 'UPLOD'
failures = 0


def check(name, value, expected, digits=1):
    global failures
    ok = abs(round(value, digits) - expected) < 1e-9
    failures += not ok
    print(f"{'ok      ' if ok else 'MISMATCH'}  {name}: {value:.{digits}f} (article: {expected:.{digits}f})")


check('defects', len(t), 1099, 0)
check('functions', t['function'].nunique(), 26, 0)
check('types of defect', t['type'].nunique(), 12, 0)
check('lines with defects', len(t[['module', 'line']].drop_duplicates()), 281, 0)
check('loud defects', t.loud.sum(), 163, 0)
det = t[[f'detected_{x}' for x in L]].fillna(0).astype(int)
some = det.sum(axis=1) > 0
for x, n, m, pct, only in (('U', 818, 1001, 81.7, 68), ('P', 826, 1001, 82.5, 87), ('L', 527, 1037, 50.8, 9), ('O', 113, 154, 73.4, 7), ('D', 297, 1056, 28.1, 0)):
    d, r = det[f'detected_{x}'], t[f'reach_{x}'].sum()
    check(f'layer {x}: detected', d.sum(), n, 0)
    check(f'layer {x}: in reach', r, m, 0)
    check(f'layer {x}: share of the defects in reach (%)', 100 * d.sum() / r, pct)
    check(f'layer {x}: detected by this layer only', ((det.sum(axis=1) == 1) & (d == 1)).sum(), only, 0)
check('detected by some layer', some.sum(), 959, 0)
check('detected by some layer (%)', 100 * some.mean(), 87.3)
silent = t.loud == 0
check('silent defects', silent.sum(), 936, 0)
check('silent defects detected (%)', 100 * some[silent].mean(), 85.0)
up = (det.detected_U + det.detected_P) > 0
check('unit tests and twin together', up.sum(), 941, 0)
check('added by the other three layers', (some & ~up).sum(), 18, 0)
integ = t.integration.fillna(0) == 1
check('caught only by the integration tests', (integ & ~some).sum(), 2, 0)
number = t.effect == 'number or decision'
check('defects that change a number or a decision', number.sum(), 790, 0)
check('of these, detected', (number & some).sum(), 759, 0)
check('of these, detected (%)', 100 * some[number].mean(), 96.1)
print('all figures agree' if not failures else f'{failures} figures do not agree')
sys.exit(1 if failures else 0)
