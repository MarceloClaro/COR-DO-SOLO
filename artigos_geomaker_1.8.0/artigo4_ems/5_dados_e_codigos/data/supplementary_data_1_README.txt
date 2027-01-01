Supplementary Data 1. Seeded defects and outcome of each layer of verification

What does each layer of software verification catch? Seeded defects in an offline soil and irrigation application

supplementary_data_1_defects.csv: 1,099 rows, one per defect; UTF-8, separated by commas.
Layers: U unit tests, P Python twin, L exact check, O published software, D on-device re-check.

number: number of the defect
module: file of the application
function_in_code: name of the function in the code
function: name of the function in the article
line: line of the file, version 7410687
type: type of change (Table A.1)
original: original text
changed: text after the change (";" for a deleted statement)
loud: 1 when some layer other than the unit tests stops or the program does not end
reach_U: 1 when layer U executes the function and compares its result
reach_P: 1 when layer P executes the function and compares its result
reach_L: 1 when layer L executes the function and compares its result
reach_O: 1 when layer O executes the function and compares its result
reach_D: 1 when layer D executes the function and compares its result
place_U: 1 when layer U executes the exact place of the defect
place_P: 1 when layer P executes the exact place of the defect
place_L: 1 when layer L executes the exact place of the defect
place_O: 1 when layer O executes the exact place of the defect
place_D: 1 when layer D executes the exact place of the defect
detected_U: 1 when layer U detects the defect
detected_P: 1 when layer P detects the defect
detected_L: 1 when layer L detects the defect
detected_O: 1 when layer O detects the defect
detected_D: 1 when layer D detects the defect
integration: integration tests: 1 detected, 0 not detected, empty when not run
effect: most serious effect seen in random inputs of the application
inputs: number of random inputs of the application compared
inputs_changed_pct: share of them in which a number, a decision or a refusal changes (%)
