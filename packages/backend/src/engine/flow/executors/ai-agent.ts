import type { NodeExecutor } from '../types.js';
import { ClassificationSchema } from '../../../ai/types.js';
import { buildSystemPrompt } from '../../../ai/prompts.js';
import { templates } from '../../../ai/templates.js';

export const aiAgentExec: NodeExecutor = {
  type: 'aiAgent',
  async run(_node, ctx) {
    if (!ctx.aiClient) {
      return { actions: [{ kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason: 'ai_agent:no_client' }] };
    }
    try {
      const systemPrompt = buildSystemPrompt(ctx.conversation);
      const raw = await ctx.aiClient.classify({ systemPrompt, history: [], currentTurn: ctx.input });
      const c = ClassificationSchema.parse(raw);
      return { context: { materia: c.materia, viabilidad: c.viabilidad, followUp: c.followUp, decision: c.decision, clarifyText: c.clarifyText ?? '' } };
    } catch (e) {
      const reason = `ai_agent_error:${e instanceof Error ? e.message : String(e)}`;
      return { actions: [{ kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason }] };
    }
  },
};
