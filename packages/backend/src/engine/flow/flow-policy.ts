import type { Policy, PolicyContext, PolicyDecision } from '../policy.js';
import type { AiClient } from '../../ai/types.js';
import type { FlowDataSource } from './data-source.js';
import type { SchedulingPort } from './types.js';
import { advance } from './engine.js';
import { templates } from '../../ai/templates.js';
import { getConnectionById } from '../../channels/connections.js';

/**
 * Puente entre el seam sin estado (Policy.decide) y el engine con estado:
 * carga flujo activo + ejecución de la conversación, avanza el engine con el
 * input del turno, persiste el estado y devuelve las Actions acumuladas.
 * Cualquier error del engine degrada a handoff (la conversación pasa a humano).
 */
export function createFlowPolicy(
  dataSource: FlowDataSource,
  aiClient?: AiClient,
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient,
  scheduling?: SchedulingPort,
): Policy {
  return {
    async decide(ctx: PolicyContext): Promise<PolicyDecision> {
      const connId = ctx.conversation.connectionId;
      const conn = connId ? await getConnectionById(connId) : undefined;
      const flow = await dataSource.findActiveFlow(connId, ctx.conversation.channel, conn?.flowId ?? null);
      if (!flow) return { actions: [] };
      const state = await dataSource.getOrCreateExecution(ctx.conversation.id, flow.id);
      const input = ctx.newMessages.map((m) => m.body).join(' ');
      try {
        const { actions } = await advance(flow, state, input, ctx.conversation, aiClient, aiClientFactory, scheduling);
        await dataSource.saveExecution(ctx.conversation.id, state);
        return { actions };
      } catch (e) {
        state.status = 'error';
        await dataSource.saveExecution(ctx.conversation.id, state);
        const reason = `flow_error:${e instanceof Error ? e.message : String(e)}`;
        return { actions: [{ kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason }] };
      }
    },
  };
}
