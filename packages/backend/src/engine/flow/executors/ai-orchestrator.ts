import type { OrchestratorIntent } from '@pys/shared';
import type { NodeExecutor } from '../types.js';

export const aiOrchestratorExec: NodeExecutor = {
  type: 'aiOrchestrator',
  async run(node, ctx) {
    const apiKey = String(node.data.apiKey ?? '');
    const intents = (node.data.intents as OrchestratorIntent[] | undefined) ?? [];
    if (!apiKey || !ctx.aiClientFactory || intents.length === 0) {
      return { branch: 'fallback' };
    }
    try {
      const client = ctx.aiClientFactory({ apiKey, model: node.data.model ? String(node.data.model) : undefined });
      const systemPrompt = [
        String(node.data.systemPrompt ?? ''),
        'Elegí exactamente una de estas intenciones según el mensaje del usuario:',
        ...intents.map((i) => `- ${i.handle}: ${i.description}`),
        'Si ninguna aplica, elegí "fallback".',
      ].join('\n');
      const choice = await client.chooseOne({ systemPrompt, userText: ctx.input, options: intents.map((i) => i.handle) });
      const outputVar = node.data.outputVar ? String(node.data.outputVar) : undefined;
      return { branch: choice, context: outputVar ? { [outputVar]: choice } : undefined };
    } catch {
      // No incluir node.data en el error: la apiKey no debe filtrarse a logs.
      return { branch: 'fallback' };
    }
  },
};
