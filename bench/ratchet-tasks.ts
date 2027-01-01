// Synthetic tool results and the lines an answer needs, for the offline task ratchet.
export type Shape = 'table' | 'git-log' | 'line-cut' | 'diff' | 'log';
export type Task = {
  id: string;
  shape: Shape;
  /** Basename in `bench/ratchet-fixtures/`. */
  file: string;
  /** Lowercase hex SHA-256 of the fixture's bytes. */
  sha256: string;
  /** A command that could have printed the fixture. */
  command: string;
  /** What the call is looking for. Ranks lines along with `command`, and never holds the answer. */
  intent: string;
  /** Each occurs exactly once in the fixture. All must be shown to answer. */
  facts: string[];
  /** What the facts answer together. */
  why: string;
};

export const shapes: readonly Shape[] = ['table', 'git-log', 'line-cut', 'diff', 'log'];

const table = {
  shape: 'table', file: 'table.txt', command: 'cat reports/latency-nightly.md',
  sha256: '01274071a0d7ae13844939c8c9a611b0cfcc371ecff5249a3f1f77c3362928a0',
} as const;
const gitLog = {
  shape: 'git-log', file: 'git-log.txt', command: 'git log -p -5',
  sha256: '2a45482123ef47f29aeb3b30096bfe65e557657ed79f9dfc24ff151dbd97c0ee',
} as const;
const lineCut = {
  shape: 'line-cut', file: 'line-cut.txt', command: "curl -sS -D - 'https://deploys.parcel-desk.example/v1/deployments?limit=172'",
  sha256: '15ffc0eee57124c1b572715c6f142e683c311ddd13471aca2f045a5626371a01',
} as const;
const diff = {
  shape: 'diff', file: 'diff.txt', command: 'git diff main...log-cleanup',
  sha256: '10c3f135030862a0432d50e4fb6dde15ab395421db44b1045491f12011860806',
} as const;
const buildLog = {
  shape: 'log', file: 'build-log.txt', command: 'ci logs web-build',
  sha256: '8ed705de3092c56960c11457807211420c8f472713cd1aa2595e277fb36c89cc',
} as const;
const integrationLog = {
  shape: 'log', file: 'integration-log.txt', command: 'ci logs nightly-integration',
  sha256: 'd8d1b3c44bd58e38d26a31e049a345197dc945c61486e1d82abc32785eb1b28b',
} as const;

export const tasks: readonly Task[] = [
  {
    ...table, id: 'table-worst-regression',
    intent: 'Which package has the worst p95 latency regression in this release, and by how much?',
    facts: [
      '| Package | Owner | Runs | p50 after (ms) | p95 before (ms) | p95 after (ms) | p95 change |',
      '| audit-parser | mobile | 35 | 102.6 | 250.3 | 379.4 | +51.60% |',
    ],
    why: 'The first row is the worst regression, and the column names say which figure is p95 before, after and change.',
  },
  {
    ...table, id: 'table-named-package',
    intent: 'Who owns locale-store and did its latency change?',
    facts: ['| locale-store | content | 50 | 168.7 | 411.5 | 412.3 | +0.20% |'],
    why: 'The row names the owner of locale-store and shows that its p95 barely moved.',
  },
  {
    ...table, id: 'table-crossover',
    intent: 'Rows are sorted by change. Where do packages stop getting slower and start getting faster?',
    facts: [
      '| cache-worker | payments | 43 | 120.3 | 293.5 | 293.5 | +0.01% |',
      '| asset-render | payments | 23 | 112.7 | 274.8 | 274.7 | -0.04% |',
    ],
    why: 'The last positive row and the first negative row mark where regressions end and improvements begin.',
  },
  {
    ...gitLog, id: 'git-log-newest',
    intent: 'What did the newest commit change about webhook deliveries?',
    facts: [
      'commit 9e585c35ecb7ba8bf2989eb72358ff8be40ddeec',
      'Reject repeated webhook deliveries by event id',
      "+  if (!fresh) return new Response('already handled');",
    ],
    why: 'The commit, its subject and the early return show that a repeated event is now acknowledged without being queued.',
  },
  {
    ...gitLog, id: 'git-log-retry-ceiling',
    intent: 'Which commit changed the upload retry delay, and what is the new maximum?',
    facts: [
      'commit b16cf2b5be3f715ea91b74c25654041c313e8b4b',
      'Raise the upload retry ceiling and add jitter',
      '+const maxDelayMs = 30_000;',
    ],
    why: 'The commit and subject identify the change, and the added constant gives the new maximum delay.',
  },
  {
    ...gitLog, id: 'git-log-norway-postcode',
    intent: 'Which commit changed the postcode pattern for Norway, and what is it now?',
    facts: [
      'commit d88a363acd04529a760eae0d0317972d385a8ead',
      'Regenerate address formats from the 2026 postal tables',
      "+  NO: { order: ['street', 'number', 'postcode', 'city'], postcode: /^\\d{4}$/, upperCity: true },",
    ],
    why: 'The commit and subject identify the change, and the added row shows that Norway now takes four digits.',
  },
  {
    ...lineCut, id: 'line-cut-paused',
    intent: 'Which deployment is paused, and what is it waiting for?',
    facts: [
      '"id":"dep-4802","service":"customs-forms","region":"ap-south","version":"5.18.2","state":"paused"',
      '"note":"held at 2 of 6 replicas until the tariff table import completes"',
    ],
    why: 'The record names the paused deployment and its note says what it waits for.',
  },
  {
    ...lineCut, id: 'line-cut-rolled-back',
    intent: 'Was any quote-engine deployment rolled back, and why?',
    facts: [
      '"id":"dep-4648","service":"quote-engine","region":"eu-west","version":"7.2.9","state":"rolled back"',
      '"note":"zone 4 parcels were quoted without the island surcharge"',
    ],
    why: 'The record names the rolled back deployment and its note gives the reason.',
  },
  {
    ...lineCut, id: 'line-cut-superseded',
    intent: 'Did a recent build use too much memory?',
    facts: [
      '"id":"dep-4684","service":"photo-resizer","region":"us-west","version":"3.31.0","state":"replaced"',
      '"note":"memory use doubled on large scans, superseded by the next build"',
    ],
    why: 'The note reports the memory growth and the record says which service and version had it.',
  },
  {
    ...diff, id: 'diff-header-timeout',
    intent: 'Does this branch change any HTTP client timeout?',
    facts: ['diff --git a/src/lib/http.ts b/src/lib/http.ts', '+  headersTimeout: 5_000,'],
    why: 'The file header and added line show that the shared HTTP agent now waits five seconds for headers.',
  },
  {
    ...diff, id: 'diff-stray-behavior',
    intent: 'This branch should only replace logger calls. Does any file also change what the code computes?',
    facts: ['diff --git a/src/invoices/rounding.ts b/src/invoices/rounding.ts', '+  return Math.floor(cents) / 100;'],
    why: 'The file header and added line show that invoice amounts are now rounded down, which is not a logging change.',
  },
  {
    ...buildLog, id: 'log-type-mismatch',
    intent: 'Why did the web-build job fail?',
    facts: [
      "src/checkout/totals.ts(118,9): error TS2345: Argument of type 'string' is not assignable to parameter of type 'number'.",
      'schema/discount.graphql: field Discount.amount is now String, was Int; rewrote src/gen/discount.ts',
    ],
    why: 'The type error is the failure, and the codegen line names the schema change that turned the number into a string.',
  },
  {
    ...buildLog, id: 'log-worker-size',
    intent: 'How large is the worker bundle dist/worker.js?',
    facts: ['wrote dist/worker.js 412.7 kB, 121.3 kB compressed'],
    why: 'The bundle step prints the size of the worker before and after compression.',
  },
  {
    ...integrationLog, id: 'log-full-volume',
    intent: 'Which integration test failed last night, and what caused it?',
    facts: [
      'FAIL test/integration/refunds.test.ts > posts a refund to the ledger: expected status 201, received 503',
      'volume /var/lib/ledger has 0 bytes free, switching to read-only mode',
    ],
    why: 'The failed refund test got a 503, and the database line shows that its volume was full.',
  },
];
