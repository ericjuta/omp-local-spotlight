// OMP 19.8.2, Clef 2, synthetic data.ts only. Latency in ms; USD estimates, not invoices.
export const measured: Record<string, { ms: number; costUsd: number; scores: number[] }> = {
  "code.ts": {"ms": 277, "costUsd": 0.00114264, "scores": [0.0131, 0.0145, 0.0096, 0.0311, 0.0141, 0.0105, 0.0106, 0.0153, 0.9911, 0.025, 0.0106, 0.0103]},
  "worker.log": {"ms": 196, "costUsd": 0.0011328, "scores": [0.0127, 0.0211, 0.0113, 0.0104, 0.0362, 0.0105, 0.0092, 0.0106, 0.9805, 0.7927, 0.0105, 0.0081]},
  "events.json": {"ms": 216, "costUsd": 0.0013368, "scores": [0.0193, 0.023, 0.0172, 0.0539, 0.0237, 0.0142, 0.0138, 0.0204, 0.9865, 0.9507, 0.018, 0.0595]},
};
