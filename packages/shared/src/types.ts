import type {
  Role, Channel, Materia, ConvStatus, ConvState, FollowUp, Viabilidad,
  Office, MsgDir, MsgType, MsgStatus,
} from './enums.js';

export interface User {
  id: string; role: Role; nombre: string; email: string;
  phone: string | null; office: Office | null; active: boolean; createdAt: string;
}
export interface SessionUser { id: string; role: Role; nombre: string; }

export interface Contact {
  id: string; displayName: string; phone: string | null; notas: string | null;
  createdAt: string; updatedAt: string;
}
export interface ChannelIdentity {
  id: string; contactId: string; channel: Channel; externalId: string; handle: string | null;
}
export interface Conversation {
  id: string; contactId: string; channelIdentityId: string; connectionId: string | null; channel: Channel;
  status: ConvStatus; state: ConvState; materia: Materia | null; viabilidad: Viabilidad | null;
  followUp: FollowUp | null; assignedAgentId: string | null;
  lastMessageAt: string; createdAt: string; closedAt: string | null;
}
export interface Message {
  id: string; conversationId: string; direction: MsgDir; type: MsgType;
  body: string; mediaUrl: string | null; externalId: string | null;
  status: MsgStatus; senderAgentId: string | null; createdAt: string;
}
export interface IntakeForm {
  id: string; contactId: string; conversationId: string | null; materia: Materia;
  nombre: string; dni: string | null; telefono: string | null; zona: string | null;
  campos: Record<string, unknown>; resumen: string | null; completo: boolean;
  createdByAgentId: string; createdAt: string; updatedAt: string;
}

export type WsEvent =
  | { type: 'message:new'; conversationId: string; message: Message }
  | { type: 'conversation:updated'; conversation: Conversation };

export interface Appointment {
  id: string;
  conversationId: string | null;
  contactId: string;
  contactName: string;
  agentId: string | null;
  agentNombre: string | null;
  office: Office;
  scheduledAt: string;
  durationMin: number;
  status: 'pendiente' | 'confirmada' | 'cancelada' | 'realizada' | 'no_show';
}
export interface AvailabilityRow { weekday: number; startMin: number; endMin: number }
export interface AgentSchedule {
  agentId: string;
  nombre: string;
  slotDurationMin: number;
  availability: AvailabilityRow[];
  materias: Materia[];
}
