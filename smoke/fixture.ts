import type { ExtensionAPI } from '@oh-my-pi/pi-coding-agent';

// Fixed-width sequence numbers keep the output of `sort telemetry.txt` deterministic.
export const telemetry = Array.from({ length: 480 }, (_, i) =>
  `${String(i + 1).padStart(4, '0')} telemetry station=alpine temperature=${18 + i % 9} humidity=${40 + i % 30} status=normal`
).join('\n');

export default function fixture(pi: ExtensionAPI): void {
  const port = Number(process.env.OMP_SPOTLIGHT_SMOKE_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid smoke server port');
  pi.registerProvider('spotlight-smoke', {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    api: 'openai-completions',
    apiKey: 'unused-loopback-placeholder',
    models: [{
      id: 'fixture-chat', name: 'Fixture chat', reasoning: false, input: ['text'],
      contextWindow: 128000, maxTokens: 4096,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      compat: { supportsStore: false, supportsDeveloperRole: false, supportsUsageInStreaming: true },
    }],
  });
}
