import { z } from 'zod';
import { MATERIAS } from '@pys/shared';

/** Valores internos que la IA puede emitir además de los enums de dominio. */
export const AI_MATERIA = [...MATERIAS, 'desconocida'] as const;
export const AI_VIABILIDAD = ['alta', 'media', 'baja', 'indeterminada'] as const;
export const AI_FOLLOW_UP = ['interesado', 'rechazo', 'postergar', 'resuelto', 'hostil', 'ambiguo'] as const;
export const AI_DECISION = ['greet', 'ask_more', 'offer_meeting', 'reject', 'handoff', 'hostile_close'] as const;

/** Salida cerrada de la IA (único output). Se valida con zod tras la llamada. */
export const ClassificationSchema = z.object({
  materia: z.enum(AI_MATERIA),
  viabilidad: z.enum(AI_VIABILIDAD),
  followUp: z.enum(AI_FOLLOW_UP),
  decision: z.enum(AI_DECISION),
  clarifyText: z.string().nullable(),
  reason: z.string(),
});
export type Classification = z.infer<typeof ClassificationSchema>;

export interface ChatTurn { role: 'user' | 'assistant'; text: string; }
export interface ClassifyInput { systemPrompt: string; history: ChatTurn[]; currentTurn: string; }
export interface ChooseOneInput { systemPrompt: string; userText: string; options: string[] }

/** Cliente de IA inyectable: real (OpenAI) en runtime, fake en tests. */
export interface AiClient {
  classify(input: ClassifyInput): Promise<Classification>;
  transcribe(audioUrl: string): Promise<string>;
  describeImage(imageUrl: string): Promise<string>;
  /** Elige exactamente una de `options` (o 'fallback' si ninguna aplica). */
  chooseOne(input: ChooseOneInput): Promise<string>;
}
