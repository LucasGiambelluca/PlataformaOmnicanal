import { and, eq } from 'drizzle-orm';
import type { Channel, FlowDefinition } from '@pys/shared';
import { db } from '../../db/client.js';
import { flows, flowExecutions } from '../../db/schema.js';
import type { FlowDataSource } from './data-source.js';
import type { ExecutionState } from './types.js';

function toFlowDef(row: typeof flows.$inferSelect): FlowDefinition {
  return {
    id: row.id, name: row.name, trigger: row.trigger as FlowDefinition['trigger'],
    isActive: row.isActive, isDefault: row.isDefault,
    nodes: row.nodes as FlowDefinition['nodes'], edges: row.edges as FlowDefinition['edges'],
    viewport: (row.viewport as FlowDefinition['viewport']) ?? undefined, version: row.version,
  };
}

export class DrizzleFlowDataSource implements FlowDataSource {
  async findActiveFlow(_connectionId: string | null, channel: Channel, flowId: string | null): Promise<FlowDefinition | null> {
    if (flowId) {
      const [assigned] = await db.select().from(flows).where(and(eq(flows.id, flowId), eq(flows.isActive, true)));
      if (assigned) return toFlowDef(assigned);
    }
    const active = await db.select().from(flows).where(eq(flows.isActive, true));
    const byChannel = active.find((f) => (f.trigger as FlowDefinition['trigger']).channel === channel);
    if (byChannel) return toFlowDef(byChannel);
    const [def] = await db.select().from(flows).where(eq(flows.isDefault, true));
    return def ? toFlowDef(def) : null;
  }

  async getOrCreateExecution(conversationId: string, flowId: string): Promise<ExecutionState> {
    const [row] = await db.select().from(flowExecutions)
      .where(and(eq(flowExecutions.conversationId, conversationId), eq(flowExecutions.status, 'active')));
    if (row) {
      return { currentNodeId: row.currentNodeId, awaitingInput: row.awaitingInput, status: row.status as ExecutionState['status'], context: row.context as Record<string, unknown> };
    }
    await db.insert(flowExecutions).values({ conversationId, flowId, context: {} });
    return { currentNodeId: null, awaitingInput: false, status: 'active', context: {} };
  }

  async saveExecution(conversationId: string, state: ExecutionState): Promise<void> {
    await db.update(flowExecutions)
      .set({ currentNodeId: state.currentNodeId, awaitingInput: state.awaitingInput, status: state.status, context: state.context, lastActivityAt: new Date() })
      .where(and(eq(flowExecutions.conversationId, conversationId), eq(flowExecutions.status, 'active')));
  }
}
