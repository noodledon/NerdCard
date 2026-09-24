// @ts-check
/**
 * Stryker mutation-testing config for the NerdCard server.
 *
 * Pinned to @stryker-mutator/* 8.7.x — the last major whose vitest-runner
 * accepts vitest 1.x (`vitest >=0.31.2`). Stryker 9+/10 require vitest >=2;
 * upgrade vitest before upgrading stryker.
 *
 * Report-only run: `thresholds` is intentionally left unset (default
 * `break: null`) so no mutation score fails the command.
 *
 * Run: npm run test:mutants                       (full scope, slow)
 *      npx stryker run --mutate "src/logic"       (subset: one dir)
 */
export default {
  _comment:
    'NerdCard mutation testing — report-only baseline. See .sisyphus/evidence/stryker-baseline.md.',

  // ---------------------------------------------------------------- scope
  mutate: [
    'src/logic/**/*.ts',
    'src/commands/**/*.ts',
    'src/persistence/**/*.ts',
    'src/rooms/**/*.ts',
    '!src/**/__tests__/**',
    '!src/**/*.d.ts',
  ],

  // ------------------------------------------------------------- runner
  testRunner: 'vitest',
  vitest: {
    configFile: 'vitest.config.ts',
  },
  // 'perTest' (the default) runs only the tests that cover each mutant.
  coverageAnalysis: 'perTest',

  // ------------------------------------------------------------- output
  reporters: ['progress', 'clear-text', 'html'],
  htmlReporter: {
    fileName: 'reports/mutation/index.html',
  },

  // -------------------------------------------------------- incremental
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',

  // --------------------------------------------------------- throughput
  // Laptop-friendly: 4 concurrent vitest workers (each holds one vitest
  // instance; mutants run serially inside a worker).
  concurrency: 4,
  // Restart each worker's vitest instance every 75 mutants — reused vitest
  // contexts accumulate memory (module graphs are only partially cleared)
  // and a long full-scope run was observed to die silently mid-run.
  maxTestRunnerReuse: 75,
  // Vitest 1.x worker startup can be slow on the first (dry) run.
  dryRunTimeoutMinutes: 10,
  timeoutFactor: 1.5,
  timeoutMS: 6000,

  // ------------------------------------------------------ sandbox files
  // Keep generated artifacts out of the per-mutant sandboxes.
  // IMPORTANT: anchor every pattern with '/' — a bare 'data' here also
  // excludes src/data/ (card catalog + load-catalog.ts), which makes 27
  // test files fail to load in the sandbox and silently zeros coverage
  // for commands/ and most of rooms/. (node_modules/.git/stryker-tmp are
  // already always-ignored by Stryker itself.)
  ignorePatterns: [
    '/reports',
    '/coverage',
    '/dist',
    '/data', // runtime sqlite dir (gitignored); NOT src/data
  ],

  // TypeScript decorators (@colyseus/schema) compile fine under esbuild —
  // vitest transpiles, so no type checking happens inside mutants anyway.
  disableTypeChecks: true,
};
