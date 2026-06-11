import type { Conversation } from '@pys/shared';
import type { FlowNode } from '@pys/shared';
import type { Action } from '../policy.js';
import type { AiClient } from '../../ai/types.js';
import type { FindSlotsInput, Slot } from '../../scheduling/slots.js';

/** Estado de ejecución mutado por el engine y persistido entre turnos. */
export interface ExecutionState {
  currentNodeId: string | null;
  awaitingInput: boolean;
  status: 'active' | 'completed' | 'error';
  context: Record<string, unknown>;
}

export interface SchedulingPort { findSlots(input: FindSlotsInput): Promise<Slot[]> }

export interface ExecutorContext {
  context: Record<string, unknown>;   // variables acumuladas del flujo
  input: string;                       // texto inbound concatenado del turno
  conversation: Conversation;
  aiClient?: AiClient;
  /** Construye un AiClient con credenciales explícitas (nodo aiOrchestrator). */
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient;
  scheduling?: SchedulingPort;
  resuming: boolean;                   // true si re-entramos a un nodo que esperaba input
}

export interface ExecutorResult {
  actions?: Action[];                  // efectos a emitir (reply/setState/...)
  context?: Record<string, unknown>;   // patch a fusionar en el context
  branch?: string;                     // sourceHandle a seguir (condition/switch/keyword)
  waitForInput?: boolean;              // detener y esperar el próximo inbound
  end?: boolean;                       // terminar el flujo (close)
}

export interface NodeExecutor {
  type: string;
  run(node: FlowNode, ctx: ExecutorContext): Promise<ExecutorResult> | ExecutorResult;
}
