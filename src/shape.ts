const chunkSize = 800;
const diagnostic = /\b(?:\w*error\d*|exception|\w+Exception|warn(?:ing)?|fatal|panic|fail(?:ed|ure)?|traceback|caused by|segmentation fault|assertion failed)\b|^\s*(?:at |✗|✕|× |not ok )/i;
const outline = /^\s*(?:(?:(?:export|default|public|private|static|async|pub|abstract)\s+)*(?:class|interface|type|enum|function|def|fn|struct|impl|trait|func|module|namespace)\b|export\s+|(?:const|let)\s+\w+.*=>|#{1,6} |diff --git |@@ )/;
const jsonKey = /^ {0,2}"[^"\n]+"\s*:/;

type Part = { text: string; line: number; priority: number };
type Chunk = { start: number; end: number; text: string; priority: number };

// Only oversized lines (e.g. minified JSON) need sub-line excerpts. Each
// fragment retains the original line number, even across multiple gaps.
function partsOf(text: string, intent: string, seen: ReadonlySet<string>): Part[] {
  const terms = [...new Set(intent.toLowerCase().match(/[\p{L}\p{N}_-]{3,}/gu))].slice(-24);
  const unique = new Set<string>();
  const parts: Part[] = [];
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (const [i, raw] of lines.entries()) {
    const repeat = unique.has(raw);
    const known = seen.has(raw);
    unique.add(raw);
    let start = 0;
    do {
      let end = Math.min(start + chunkSize, raw.length);
      if (end < raw.length && /[\uD800-\uDBFF]/.test(raw[end - 1]!)) end--;
      const value = raw.slice(start, end);
      const lower = value.toLowerCase();
      let priority = 0;
      if (!repeat && diagnostic.test(value)) priority = 100;
      else if (!repeat && !known && value.trim()) {
        if (terms.some(term => lower.includes(term))) priority = 6;
        else if (outline.test(value)) priority = 5;
        else if (jsonKey.test(value)) priority = 3;
        else priority = 1;
        if ((i === 0 && !start) || (i >= lines.length - 2 && end === raw.length)) priority += 4;
      }
      parts.push({ text: value, line: i + 1, priority });
      start = end;
    } while (start < raw.length);
  }
  return parts;
}

// Sample across the entire output, preferring informative chunks within
// each band. Keep source indices rather than searching for judge text later.
function sample(parts: Part[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (let i = 0; i < parts.length;) {
    const start = i;
    const first = parts[i++]!;
    let text = first.text;
    let priority = first.priority;
    while (i < parts.length && parts[i]!.line !== parts[i - 1]!.line &&
      text.length + 1 + parts[i]!.text.length <= chunkSize) {
      const next = parts[i++]!;
      text += '\n' + next.text;
      priority = Math.max(priority, next.priority);
    }
    if (priority) chunks.push({ start, end: i, text, priority });
  }
  if (chunks.length <= 12) return chunks;
  return Array.from({ length: 12 }, (_, i) => {
    const from = Math.floor(i * chunks.length / 12);
    const to = Math.floor((i + 1) * chunks.length / 12);
    return chunks.slice(from, to).reduce((best, c) => c.priority > best.priority ? c : best);
  });
}

export function plan(text: string, intent: string, seen: ReadonlySet<string>): {
  items: string[];
  render: (id: string, scores?: number[]) => string;
} {
  if (text.length <= 2400) return { items: [], render: () => text };
  const parts = partsOf(text, intent, seen);
  const chunks = sample(parts);
  return {
    items: chunks.map(c => c.text),
    render(id, scores) {
      const marker = (start: number, end: number) =>
        `[spotlight_read id=${id} start=${start} end=${end}]`;
      const ranks = parts.map(p => p.priority);
      chunks.forEach(({ start, end }, index) => {
        const score = scores?.[index] ?? 0;
        if (score > 0 && score <= 1) {
          for (let i = start; i < end; i++) if (ranks[i]) ranks[i] = ranks[i]! + score * 10;
        }
      });
      const order = parts.map((_, i) => i).filter(i => ranks[i])
        .sort((a, b) => ranks[b]! - ranks[a]!);
      const keep = new Set<number>();
      // Charge for splitting a gap, refund for joining two excerpts.
      const gap = marker(parts.length, parts.length).length + 1;
      let gaps = 1;
      let budget = Math.min(8000, text.length * 0.28) - gap;
      for (const i of order) {
        const left = i > 0 && !keep.has(i - 1);
        const right = i + 1 < parts.length && !keep.has(i + 1);
        const delta = Number(left) + Number(right) - 1;
        const cost = parts[i]!.text.length + 1 + delta * gap;
        // Prefer extending excerpts to paying for dozens of isolated UUIDs.
        if ((cost > budget || (delta > 0 && gaps >= 24)) && parts[i]!.priority !== 100) continue;
        keep.add(i);
        gaps += delta;
        budget -= cost;
      }
      const output: string[] = [];
      for (let i = 0; i < parts.length;) {
        if (keep.has(i)) {
          const first = parts[i++]!;
          let excerpt = first.text;
          while (keep.has(i) && parts[i]!.line === first.line) excerpt += parts[i++]!.text;
          output.push(excerpt);
        } else {
          const start = parts[i++]!.line;
          while (i < parts.length && !keep.has(i)) i++;
          output.push(marker(start, parts[i - 1]!.line));
        }
      }
      const result = output.join('\n');
      return result.length < text.length * 0.85 ? result : text;
    },
  };
}
