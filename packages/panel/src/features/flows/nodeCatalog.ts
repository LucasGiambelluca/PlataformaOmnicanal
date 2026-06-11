import type { NodeType } from '@pys/shared';

export interface NodeMeta {
  type: NodeType;
  label: string;
  category: 'Inicio' | 'Mensajes' | 'Lógica' | 'Legal' | 'IA' | 'Cierre';
  defaultData: Record<string, unknown>;
}

export const NODE_CATALOG: NodeMeta[] = [
  { type: 'start', label: 'Inicio', category: 'Inicio', defaultData: {} },
  { type: 'message', label: 'Mensaje', category: 'Mensajes', defaultData: { text: '' } },
  { type: 'question', label: 'Pregunta', category: 'Mensajes', defaultData: { text: '', varName: 'respuesta' } },
  { type: 'condition', label: 'Condición', category: 'Lógica', defaultData: { varName: '', op: 'equals', value: '' } },
  { type: 'switch', label: 'Switch', category: 'Lógica', defaultData: { varName: '', cases: [] } },
  { type: 'keyword', label: 'Palabras clave', category: 'Lógica', defaultData: { groups: [] } },
  { type: 'setMateria', label: 'Set Materia', category: 'Legal', defaultData: { materia: 'general' } },
  { type: 'setViabilidad', label: 'Set Viabilidad', category: 'Legal', defaultData: { viabilidad: 'media' } },
  { type: 'setFollowUp', label: 'Set Seguimiento', category: 'Legal', defaultData: { followUp: 'interesado' } },
  { type: 'setState', label: 'Set Estado', category: 'Legal', defaultData: { state: 'calificando' } },
  { type: 'handoff', label: 'Derivar a humano', category: 'Legal', defaultData: { reason: '' } },
  { type: 'agendarCita', label: 'Agendar cita', category: 'Legal', defaultData: { daysAhead: 14, slotsToOffer: 5 } },
  { type: 'close', label: 'Cerrar', category: 'Cierre', defaultData: {} },
  { type: 'aiAgent', label: 'Agente IA (clasificador)', category: 'IA', defaultData: {} },
  { type: 'aiOrchestrator', label: 'Agente orquestador', category: 'IA', defaultData: { apiKey: '', model: 'gpt-4o', systemPrompt: '', intents: [], outputVar: 'intent', temperature: 0 } },
];

export const CATEGORIES = ['Inicio', 'Mensajes', 'Lógica', 'Legal', 'IA', 'Cierre'] as const;
