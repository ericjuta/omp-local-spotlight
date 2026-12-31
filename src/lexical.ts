function words(text: string): string[] {
  return text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
}

/** BM25 of each excerpt against the query, scaled so the best is 1. Runs in memory; sends nothing. */
export function lexicalScores(query: string, items: readonly string[]): number[] {
  const asked = new Set(words(query));
  const totals: number[] = [];
  const counts = items.map(item => {
    const found = new Map<string, number>();
    const all = words(item);
    totals.push(all.length);
    for (const word of all) if (asked.has(word)) found.set(word, (found.get(word) ?? 0) + 1);
    return found;
  });
  const average = totals.reduce((sum, total) => sum + total, 0) / items.length || 1;
  const scores = items.map(() => 0);
  for (const word of asked) {
    const having = counts.filter(found => found.has(word)).length;
    if (!having) continue;
    const rarity = Math.log(1 + (items.length - having + 0.5) / (having + 0.5));
    for (const [i, found] of counts.entries()) {
      const uses = found.get(word) ?? 0;
      scores[i]! += rarity * uses * 2.2 / (uses + 1.2 * (0.25 + 0.75 * totals[i]! / average));
    }
  }
  const best = Math.max(...scores, 1e-9);
  return scores.map(score => score / best);
}
