import { call } from './fixture.ts';
import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import type { ContextEvent } from '@oh-my-pi/pi-coding-agent';
import { Spotlight } from '../src/session.ts';

const { privateKey } = generateKeyPairSync('ed25519');
const pem = String(privateKey.export({ type: 'pkcs8', format: 'pem' }));
const body = pem.split('\n').filter(line => line && !line.startsWith('-----')).join('');
const openSshBody = Buffer.from(`openssh-key-v1\0${pem}`).toString('base64');
const filler = Array.from({ length: 400 }, (_, i) => `record ${i}: processed sample`).join('\n');
const signal = new AbortController().signal;

// Complete and truncated armor/body fragments must never be folded or sent.
const variants: Record<string, string> = {
  pem,
  truncatedHeader: '-----BEGIN OPENSSH PRIVATE',
  truncatedShort: '-----BEGIN RSA PRIV',
  truncatedPgp: '-----BEGIN PGP PRIVATE KEY BLOCK',
  openSshBody: openSshBody.slice(0, 64),
};

test('complete and truncated private-key material is neither folded nor sent to the judge', async () => {
  const fragments = [pem, body.slice(0, 24), openSshBody.slice(0, 32)];
  for (const [name, variant] of Object.entries(variants)) {
    for (const mode of ['on', 'local'] as const) {
      const sent: string[] = [];
      const session = new Spotlight(mode);
      const text = `${filler}\n${variant}\n${filler}`;
      const messages = [
        call('key', 'grep', { pattern: 'sample' }),
        { role: 'toolResult', toolCallId: 'key', toolName: 'grep', isError: false, timestamp: 120,
          content: [{ type: 'text', text }] },
      ] as ContextEvent['messages'];
      const output = await session.context(messages, async (intent, items) => {
        sent.push([intent, ...items].join('\n'));
        return { model: 'fake', scores: items.map(() => 1) };
      }, signal);
      expect(output, name).toBeUndefined();
      expect(session.stats.results, name).toBe(0);
      expect(session.stats.judgeCalls, name).toBe(0);
      expect(sent.join('\n'), name).toBe('');
      expect(JSON.stringify(session.stats), name).not.toContain(fragments[1]!);
    }
  }
});
