"""NFL game forecasts: points-based team and quarterback ratings with home field, exported as JSON for a static site."""

import os

# The ratings solve one small linear system per game day, thousands in a replay. A multithreaded BLAS
# spends longer starting its threads than solving: one thread made a replay six times faster here.
# Set before numpy loads (this package is imported first); an explicit setting in the environment wins.
for _var in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_var, "1")
