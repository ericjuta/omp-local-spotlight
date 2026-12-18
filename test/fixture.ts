import type { AssistantMessage } from '@oh-my-pi/pi-ai';

export function call(id: string, name: string, args: Record<string, unknown>, intent = 'inspect records', timestamp = 110): AssistantMessage {
  return {
    role: 'assistant', timestamp, api: 'openai-completions', provider: 'fixture', model: 'mock', stopReason: 'toolUse',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    content: [{ type: 'toolCall', id, name, arguments: args, intent }],
  };
}
