// Recreate the five pilot cases in order, including replica draws.
export function routingCases() {
  let seed = 887;
  const next = () => (seed = seed * 16807 % 2147483647).toString(36);
  return [7, 52, 93, 144, 191].map(index => {
    const rows = Array.from({ length: 220 }, () => ({
      trace: 'req' + next(), customer: 'acct' + next(), pool: 'pool' + next(),
      stale: 'db' + next(), primary: 'db' + next(),
    }));
    const target = rows[index]!;
    const files = {
      'requests.log': rows.map(r => `trace=${r.trace} customer=${r.customer} result=retry`).join('\n'),
      'routes.ts': rows.slice().sort((a,b) => a.customer.localeCompare(b.customer))
        .map(r => `export const ${r.customer} = {pool:'${r.pool}', host:'${r.stale}'};`).join('\n'),
      'registry.json': JSON.stringify(Object.fromEntries(rows.slice().sort((a,b) => a.pool.localeCompare(b.pool))
        .map(r => [r.pool, { primary: r.primary, replica: 'db' + next() }])), null, 2),
    };
    const intent = `Repair trace ${target.trace}. requests.log identifies the customer. In routes.ts the customer's pool is correct but its host is stale. Replace only that host with the pool's primary from registry.json.`;
    return { target, files, intent };
  });
}
