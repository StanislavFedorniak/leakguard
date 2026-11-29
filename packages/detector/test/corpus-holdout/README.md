# Held-out corpus

A second labeled corpus that estimates how the detector behaves on files it was not
developed on. Template syntax, the definition of a positive and the severity rubric are
the same as in [`../corpus/README.md`](../corpus/README.md).

Rules:

- The files and labels were written and committed **before** the heuristics of issue #8,
  and are not edited to match what the detector reports.
- They are used neither for writing rules nor for the grid search: only for measuring.
- Errors found here become new issues; they are not fixed in the change being measured.

Limitation: the corpus has the same author as the detector, so it is held out but not
independent.
