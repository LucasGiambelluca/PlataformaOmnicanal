import type { Channel, FlowDefinition } from '@pys/shared';
import type { ExecutionState } from './types.js';

export interface FlowDataSource {
  /** Flujo del número: si la conexión tiene flowId activo lo usa; si no, cae al default del canal (o isDefault global). */
  findActiveFlow(connectionId: string | null, channel: Channel, flowId: string | null): Promise<FlowDefinition | null>;
  getOrCreateExecution(conversationId: string, flowId: string): Promise<ExecutionState>;
  saveExecution(conversationId: string, state: ExecutionState): Promise<void>;
}

function emptyState(): ExecutionState {
  return { currentNodeId: null, awaitingInput: false, status: 'active', context: {} };
}

export class InMemoryFlowDataSource implements FlowDataSource {
  private execs = new Map<string, ExecutionState>();
  constructor(private flows: FlowDefinition[] = []) {}

  async findActiveFlow(_connectionId: string | null, channel: Channel, flowId: string | null): Promise<FlowDefinition | null> {
    if (flowId) {
      const assigned = this.flows.find((f) => f.id === flowId && f.isActive);
      if (assigned) return assigned;
    }
    const byChannel = this.flows.find((f) => f.isActive && f.trigger.channel === channel);
    if (byChannel) return byChannel;
    return this.flows.find((f) => f.isDefault) ?? null;
  }

  async getOrCreateExecution(conversationId: string, _flowId: string): Promise<ExecutionState> {
    let s = this.execs.get(conversationId);
    if (!s) {
      s = emptyState();
      this.execs.set(conversationId, s);
    }
    return s;
  }

  async saveExecution(conversationId: string, state: ExecutionState): Promise<void> {
    this.execs.set(conversationId, state);
  }
}
