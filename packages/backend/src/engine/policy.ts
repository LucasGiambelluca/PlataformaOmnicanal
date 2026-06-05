import type { Conversation, Message, ConvState, Materia, Viabilidad, FollowUp } from '@pys/shared';

export interface PolicyContext { conversation: Conversation; newMessages: Message[]; history?: Message[]; }
export type Action =
  | { kind: 'reply'; text: string }
  | { kind: 'setState'; state: ConvState }
  | { kind: 'setMateria'; materia: Materia }
  | { kind: 'setViabilidad'; viabilidad: Viabilidad }
  | { kind: 'setFollowUp'; followUp: FollowUp }
  | { kind: 'handoff'; reason: string }
  | { kind: 'close' };
export interface PolicyDecision { actions: Action[]; }
export interface Policy { decide(ctx: PolicyContext): Promise<PolicyDecision>; }
