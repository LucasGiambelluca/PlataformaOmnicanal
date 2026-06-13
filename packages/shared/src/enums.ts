export const ROLES = ['admin', 'agente'] as const;
export type Role = (typeof ROLES)[number];

export const CHANNELS = ['whatsapp', 'instagram', 'messenger', 'tiktok'] as const;
export type Channel = (typeof CHANNELS)[number];

export const MATERIAS = ['jubilaciones', 'pension', 'art', 'despidos', 'transito', 'multas', 'veraz', 'general'] as const;
export type Materia = (typeof MATERIAS)[number];

export const CONV_STATUS = ['bot', 'abierta_humano', 'en_espera', 'agendada', 'cerrada'] as const;
export type ConvStatus = (typeof CONV_STATUS)[number];

export const CONV_STATE = ['nuevo', 'calificando', 'viable', 'no_viable', 'agendando', 'seguimiento', 'estancada'] as const;
export type ConvState = (typeof CONV_STATE)[number];

export const FOLLOW_UP = ['interesado', 'rechazo', 'postergar', 'resuelto', 'hostil', 'ambiguo'] as const;
export type FollowUp = (typeof FOLLOW_UP)[number];

export const VIABILIDAD = ['alta', 'media', 'baja'] as const;
export type Viabilidad = (typeof VIABILIDAD)[number];

export const OFFICES = ['caba', 'quilmes', 'haedo', 'videollamada'] as const;
export type Office = (typeof OFFICES)[number];

export const MSG_DIR = ['inbound', 'outbound_bot', 'outbound_agent'] as const;
export type MsgDir = (typeof MSG_DIR)[number];

export const MSG_TYPE = ['text', 'audio', 'image', 'file'] as const;
export type MsgType = (typeof MSG_TYPE)[number];

export const MSG_STATUS = ['received', 'sent', 'delivered', 'read', 'failed'] as const;
export type MsgStatus = (typeof MSG_STATUS)[number];

export const HANDOFF_ACTION = ['take', 'release', 'close', 'reassign'] as const;
export type HandoffAction = (typeof HANDOFF_ACTION)[number];

export const PROVIDERS = ['cloud_api', 'evolution', 'meta', 'tiktok'] as const;
export type Provider = (typeof PROVIDERS)[number];
