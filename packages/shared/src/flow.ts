import type { Channel, ConvState, Materia, Viabilidad, FollowUp } from './enums.js';

export const NODE_TYPES = [
  'start', 'message', 'question', 'condition', 'switch', 'keyword',
  'setMateria', 'setViabilidad', 'setFollowUp', 'setState', 'handoff', 'close', 'agendarCita',
  'aiAgent', 'aiOrchestrator',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export interface FlowNode {
  id: string;
  type: NodeType;
  data: Record<string, unknown>;
  position: { x: number; y: number };
}
export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
}
export interface FlowTrigger {
  channel: Channel;
  type: 'channel' | 'keyword' | 'wildcard';
  keyword?: string;
}
export interface FlowDefinition {
  id: string;
  name: string;
  trigger: FlowTrigger;
  isActive: boolean;
  isDefault: boolean;
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport?: { x: number; y: number; zoom: number };
  version: number;
}

/** Tipos de `data` esperados por executor (referencia para builder + validación). */
export interface MessageData { text: string }
export interface QuestionData { text: string; varName: string }
export interface ConditionData { varName: string; op: 'equals' | 'not_equals' | 'contains'; value: string }
export interface SwitchData { varName: string; cases: { value: string; handle: string }[] }
/** `patterns` son regex (case-insensitive) evaluadas contra el input del turno. */
export interface KeywordData { groups: { handle: string; patterns: string[] }[] }
export interface SetMateriaData { materia: Materia }
export interface SetViabilidadData { viabilidad: Viabilidad }
export interface SetFollowUpData { followUp: FollowUp }
export interface SetStateData { state: ConvState }
export interface HandoffData { reason: string }
export interface AiAgentData { apiKey: string; model?: string; prompt: string; outputVar?: string }
export interface OrchestratorIntent { handle: string; description: string }
export interface OrchestratorData {
  apiKey: string;
  model?: string;
  systemPrompt: string;
  intents: OrchestratorIntent[];
  outputVar?: string;
  temperature?: number;
}
export interface AgendarCitaData { daysAhead: number; slotsToOffer: number }
