import type { Conversation, FlowDefinition, FlowNode } from '@pys/shared';
import type { Action } from '../policy.js';
import type { AiClient } from '../../ai/types.js';
import type { ExecutionState, SchedulingPort } from './types.js';
import { getExecutor } from './registry.js';

const MAX_ITERATIONS = 50;

function nodeById(flow: FlowDefinition, id: string): FlowNode | undefined {
  return flow.nodes.find((n) => n.id === id);
}
function startNode(flow: FlowDefinition): FlowNode | undefined {
  return flow.nodes.find((n) => n.type === 'start') ?? flow.nodes[0];
}
/**
 * Edge a seguir desde un nodo. Con `branch`, busca el edge con ese sourceHandle;
 * sin branch, prefiere el edge sin handle. Un branch SIN edge conectado no es error:
 * significa "el flujo termina acá" (en el builder, dejar un handle sin conectar es válido).
 */
function findNext(flow: FlowDefinition, nodeId: string, branch?: string): FlowNode | undefined {
  const edges = flow.edges.filter((e) => e.source === nodeId);
  const edge = branch != null
    ? edges.find((e) => e.sourceHandle === branch)
    : edges.find((e) => e.sourceHandle == null) ?? edges[0];
  return edge ? nodeById(flow, edge.target) : undefined;
}

/** Recorre el flujo desde el estado actual; muta `state`; devuelve las Actions del turno. */
export async function advance(
  flow: FlowDefinition,
  state: ExecutionState,
  input: string,
  conversation: Conversation,
  aiClient?: AiClient,
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient,
  scheduling?: SchedulingPort,
): Promise<{ actions: Action[]; status: ExecutionState['status'] }> {
  let node: FlowNode | undefined;
  if (state.currentNodeId) {
    node = nodeById(flow, state.currentNodeId);
    if (!node) throw new Error(`node '${state.currentNodeId}' not found in flow (flow edited?)`);
  } else {
    node = startNode(flow);
    if (!node) throw new Error('flow has no start node');
  }
  let resuming = state.awaitingInput;
  const actions: Action[] = [];
  let context = { ...state.context };

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const res = await getExecutor(node.type).run(node, { context, input, conversation, aiClient, aiClientFactory, scheduling, resuming });
    if (res.actions) actions.push(...res.actions);
    if (res.context) context = { ...context, ...res.context };
    resuming = false;

    if (res.waitForInput) {
      state.currentNodeId = node.id;
      state.awaitingInput = true;
      state.context = context;
      return { actions, status: 'active' };
    }
    if (res.end) {
      state.currentNodeId = node.id;
      state.awaitingInput = false;
      state.context = context;
      state.status = 'completed';
      return { actions, status: 'completed' };
    }
    const next = findNext(flow, node.id, res.branch);
    if (!next) {
      state.currentNodeId = node.id;
      state.awaitingInput = false;
      state.context = context;
      state.status = 'completed';
      return { actions, status: 'completed' };
    }
    node = next;
  }
  throw new Error('flow exceeded max iterations');
}
