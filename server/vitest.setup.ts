// Deterministic engine under test (wave-20): the 'auto' default would
// silently prefer a live SymPy service on :2569 and flip every
// stub-expectation test. Pin 'off' unless the runner explicitly asked for
// SymPy — scripts/test-with-sympy.sh sets USE_SYMPY=true, which ??= keeps.
process.env.USE_SYMPY ??= 'off';
