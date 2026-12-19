import { expect, test } from 'bun:test';
import { syntaxView } from '../src/syntax';

// A generated HTTP client with many similar predicates. Only the local
// fixture is executed; no imports, network requests or filesystem edits.
function client(typed: boolean) {
  const arg = typed ? 'status: number' : 'status';
  const predicates = Array.from({ length: 100 }, (_, i) => `function isStatus${400 + i}(${arg}) {
  return status === ${400 + i};
}`);
  predicates.splice(50, 0, `function shouldRetry(${arg}) {
  if (status === 408) return true;
  return status >= 500 && status < 600;
}`);
  return predicates.join('\n\n');
}

function probe(source: string) {
  const js = new Bun.Transpiler({ loader: 'ts' }).transformSync(source);
  const check = new Function('status', `${js}\nreturn [shouldRetry(status), isStatus429(status)];`);
  return [408, 429, 499, 500, 599, 600].map(status => check(status));
}

for (const language of ['js', 'ts']) {
  test(`${language}: retry rate-limited requests using a verbatim edit from the view`, () => {
    const source = client(language === 'ts');
    const view = syntaxView(source, 'Update shouldRetry to retry rate-limited requests', 'retry');
    if (!view) throw new Error('Expected a syntax view');
    expect(view.length).toBeLessThan(source.length);
    const target = view.match(/^function shouldRetry\([^\n]+\) \{\n  if .*\n  return .*\n\}$/m)?.[0];
    if (!target) throw new Error('Expected the entire editable function');
    expect(source.split(target)).toHaveLength(2);
    const edited = source.replace(target, target.replace('status === 408', 'status === 408 || status === 429'));
    const expected = [[true, false], [false, true], [false, false], [true, false], [true, false], [false, false]];
    expect(probe(source)).toEqual(expected);
    expected[1] = [true, true];
    expect(probe(edited)).toEqual(expected);
  });
}

test('a truncated sibling forces fallback even when the requested function is complete', () => {
  const source = client(true);
  const partial = source.slice(0, source.lastIndexOf('}'));
  expect(syntaxView(partial, 'shouldRetry', 'partial')).toBeUndefined();
});
