import { parse } from '@babel/parser';
import { diagnostic } from './shape.ts';

/** Never execute source. Abstain on fragments, ambiguous names and oversized units. */
export function syntaxView(text: string, intent: string, id: string): string | undefined {
  if (text.length <= 2400 || text.length > 100_000 || !text.includes('function')) return;
  const names = new Set(intent.match(/[$A-Z_a-z][$\w]*/g));
  if (!Array.from(text.matchAll(/\bfunction\s*\*?\s*([$A-Z_a-z][$\w]*)/g)).some(m => names.has(m[1]!))) return;
  let range: [number, number] | undefined;
  try {
    const ast = parse(text, { sourceType: 'unambiguous', plugins: ['typescript'] });
    for (const item of ast.program.body) {
      const node = item.type === 'ExportNamedDeclaration' || item.type === 'ExportDefaultDeclaration'
        ? item.declaration : item;
      if (node?.type !== 'FunctionDeclaration' || !node.id || !names.has(node.id.name)) continue;
      if (range || !item.loc) return;
      range = [item.loc.start.line, item.loc.end.line];
    }
  } catch { return; }
  if (!range || /\r(?!\n)|[\u2028\u2029]/.test(text)) return;
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const out: string[] = [];
  let gap = 0;
  function flush(end: number) {
    if (!gap) return;
    const marker = `[spotlight_read id=${id} start=${gap} end=${end} of ${lines.length} line${lines.length === 1 ? '' : 's'}]`;
    const hidden = lines.slice(gap - 1, end).join('\n');
    out.push(hidden.length > marker.length ? marker : hidden);
    gap = 0;
  }
  for (const [index, line] of lines.entries()) {
    const n = index + 1;
    if ((n >= range[0] - 2 && n <= range[1] + 2) || diagnostic.test(line)) {
      flush(index);
      out.push(line);
    } else if (!gap) gap = n;
  }
  flush(lines.length);
  const result = out.join('\n');
  return result.length <= Math.min(11429, text.length * 0.4) ? result : undefined;
}
