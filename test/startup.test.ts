import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startup } from '../index.ts';

const clef = 'cloudflare-workers-ai/@cf/cloudflare/clef-2';

function withRoot(files: Record<string, string>, check: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'spotlight-startup-'));
  try {
    for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
    check(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('defaults to on and lets a mode file override it', () => {
  withRoot({}, root => expect(startup(root)).toBe('on'));
  withRoot({ mode: 'on\n' }, root => expect(startup(root)).toBe('on'));
  withRoot({ mode: 'local\n' }, root => expect(startup(root)).toBe('local'));
});

test('accepts every documented startup mode and maps removed modes to no-judge behaviour', () => {
  for (const mode of ['local', 'on', 'off'] as const) {
    withRoot({ mode: `${mode}\n` }, root => expect(startup(root)).toBe(mode));
  }
  withRoot({ sample: `${clef}\n`, mode: 'invalid\n' }, root => expect(startup(root)).toBe('local'));
  withRoot({ sample: `${clef}\n` }, root => expect(startup(root)).toBe('local'));
  withRoot({ mode: 'shadow\n' }, root => expect(startup(root)).toBe('off'));
  withRoot({ mode: 'sample\n' }, root => expect(startup(root)).toBe('local'));
  withRoot({ mode: 'invalid\n' }, root => expect(startup(root)).toBe('on'));
});
