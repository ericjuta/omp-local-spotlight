// OMP 19.8.2, Clef 2, synthetic data.ts only. Latency in ms; USD estimates, not invoices.
export const measured: Record<string, { hash: string; ms: number; costUsd: number; scores: number[] }> = {
  "code.ts": {"hash":"88c3ae8b803185840f08d430bdd55b3ecc1bd07178f7fba7f9b6e01bc4979b82","ms":235,"costUsd":0.0010944,"scores":[0.0123,0.0114,0.0104,0.0321,0.0119,0.0097,0.0109,0.019,0.9909,0.0328,0.0104,0.0087]},
  "worker.log": {"hash":"c580a2d867cb830102b9fe24b8fa435263f9fa715c558430720ef47f6da22d37","ms":234,"costUsd":0.0011328,"scores":[0.0149,0.0211,0.0109,0.0115,0.0487,0.0119,0.0095,0.0131,0.9839,0.8382,0.0115,0.0082]},
  "events.json": {"hash":"80c24d86de9eb05cec8590bd6355f4bf0bea86e441e1d19a12a535fc5456103e","ms":310,"costUsd":0.0013368,"scores":[0.0195,0.0527,0.0219,0.0822,0.029,0.0158,0.0149,0.0431,0.0352,0.9716,0.0462,0.0417]},
};
