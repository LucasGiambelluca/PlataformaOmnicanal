import { sql } from 'drizzle-orm';
import { pgTable, uuid, text, boolean, timestamp, jsonb, pgEnum, uniqueIndex, index, integer } from 'drizzle-orm/pg-core';
import {
  ROLES, CHANNELS, MATERIAS, CONV_STATUS, CONV_STATE, FOLLOW_UP, VIABILIDAD,
  OFFICES, MSG_DIR, MSG_TYPE, MSG_STATUS, HANDOFF_ACTION, PROVIDERS,
} from '@pys/shared';

export const roleEnum = pgEnum('role', ROLES);
export const channelEnum = pgEnum('channel', CHANNELS);
export const materiaEnum = pgEnum('materia', MATERIAS);
export const convStatusEnum = pgEnum('conv_status', CONV_STATUS);
export const convStateEnum = pgEnum('conv_state', CONV_STATE);
export const followUpEnum = pgEnum('follow_up', FOLLOW_UP);
export const viabilidadEnum = pgEnum('viabilidad', VIABILIDAD);
export const officeEnum = pgEnum('office', OFFICES);
export const msgDirEnum = pgEnum('msg_dir', MSG_DIR);
export const msgTypeEnum = pgEnum('msg_type', MSG_TYPE);
export const msgStatusEnum = pgEnum('msg_status', MSG_STATUS);
export const handoffActionEnum = pgEnum('handoff_action', HANDOFF_ACTION);
export const apptStatusEnum = pgEnum('appt_status', ['pendiente', 'confirmada', 'cancelada', 'realizada', 'no_show']);
export const providerEnum = pgEnum('provider', PROVIDERS);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  role: roleEnum('role').notNull(),
  nombre: text('nombre').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  phone: text('phone'),
  office: officeEnum('office'),
  active: boolean('active').notNull().default(true),
  slotDurationMin: integer('slot_duration_min').notNull().default(30),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (t) => ({ emailIdx: uniqueIndex('users_email_idx').on(t.email).where(sql`${t.deletedAt} IS NULL`) }));

export const contacts = pgTable('contacts', {
  id: uuid('id').defaultRandom().primaryKey(),
  displayName: text('display_name').notNull(),
  phone: text('phone'),
  notas: text('notas'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const channelIdentities = pgTable('channel_identities', {
  id: uuid('id').defaultRandom().primaryKey(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  channel: channelEnum('channel').notNull(),
  externalId: text('external_id').notNull(),
  handle: text('handle'),
}, (t) => ({ uniq: uniqueIndex('chid_channel_ext_idx').on(t.channel, t.externalId) }));

export const conversations = pgTable('conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  channelIdentityId: uuid('channel_identity_id').notNull().references(() => channelIdentities.id),
  connectionId: uuid('connection_id').references(() => channelConnections.id),
  channel: channelEnum('channel').notNull(),
  status: convStatusEnum('status').notNull().default('bot'),
  state: convStateEnum('state').notNull().default('nuevo'),
  materia: materiaEnum('materia'),
  viabilidad: viabilidadEnum('viabilidad'),
  followUp: followUpEnum('follow_up'),
  assignedAgentId: uuid('assigned_agent_id').references(() => users.id),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  lastBotStepAt: timestamp('last_bot_step_at', { withTimezone: true }),
}, (t) => ({
  lastMsgIdx: index('conv_last_msg_idx').on(t.lastMessageAt),
  convConnIdx: uniqueIndex('conv_chid_conn_idx').on(t.channelIdentityId, t.connectionId),
}));

export const messages = pgTable('messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id),
  direction: msgDirEnum('direction').notNull(),
  type: msgTypeEnum('type').notNull().default('text'),
  body: text('body').notNull().default(''),
  mediaUrl: text('media_url'),
  externalId: text('external_id'),
  status: msgStatusEnum('status').notNull().default('received'),
  senderAgentId: uuid('sender_agent_id').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  convIdx: index('msg_conv_created_idx').on(t.conversationId, t.createdAt),
  extIdx: uniqueIndex('msg_conv_external_idx').on(t.conversationId, t.externalId).where(sql`external_id is not null`),
}));

export const handoffEvents = pgTable('handoff_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id),
  agentId: uuid('agent_id').notNull().references(() => users.id),
  action: handoffActionEnum('action').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const intakeForms = pgTable('intake_forms', {
  id: uuid('id').defaultRandom().primaryKey(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  conversationId: uuid('conversation_id').references(() => conversations.id),
  materia: materiaEnum('materia').notNull(),
  nombre: text('nombre').notNull(),
  dni: text('dni'),
  telefono: text('telefono'),
  zona: text('zona'),
  campos: jsonb('campos').notNull().default({}),
  resumen: text('resumen'),
  completo: boolean('completo').notNull().default(false),
  createdByAgentId: uuid('created_by_agent_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const offices = pgTable('offices', {
  code: officeEnum('code').primaryKey(),
  nombre: text('nombre').notNull(),
  direccion: text('direccion'),
  timezone: text('timezone').notNull().default('America/Argentina/Buenos_Aires'),
});

export const appointments = pgTable('appointments', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').references(() => conversations.id),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  agentId: uuid('agent_id').references(() => users.id),
  office: officeEnum('office').notNull(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  durationMin: integer('duration_min').notNull().default(30),
  status: apptStatusEnum('status').notNull().default('pendiente'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  canceledAt: timestamp('canceled_at', { withTimezone: true }),
});

export const agentAvailability = pgTable('agent_availability', {
  id: uuid('id').defaultRandom().primaryKey(),
  agentId: uuid('agent_id').notNull().references(() => users.id),
  weekday: integer('weekday').notNull(),
  startMin: integer('start_min').notNull(),
  endMin: integer('end_min').notNull(),
}, (t) => ({ agentIdx: index('avail_agent_idx').on(t.agentId) }));

export const materiaAbogado = pgTable('materia_abogado', {
  id: uuid('id').defaultRandom().primaryKey(),
  materia: materiaEnum('materia').notNull(),
  agentId: uuid('agent_id').notNull().references(() => users.id),
}, (t) => ({ uniq: uniqueIndex('materia_abogado_idx').on(t.materia, t.agentId) }));

export const legalsurfOrders = pgTable('legalsurf_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  tipo: text('tipo').notNull(),
  estado: text('estado').notNull().default('pendiente'),
  driveFolderUrl: text('drive_folder_url'),
  payload: jsonb('payload').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const flows = pgTable('flows', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  trigger: jsonb('trigger').notNull(),
  isActive: boolean('is_active').notNull().default(false),
  isDefault: boolean('is_default').notNull().default(false),
  nodes: jsonb('nodes').notNull().default([]),
  edges: jsonb('edges').notNull().default([]),
  viewport: jsonb('viewport'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ activeIdx: index('flows_active_idx').on(t.isActive) }));

export const flowExecutions = pgTable('flow_executions', {
  id: uuid('id').defaultRandom().primaryKey(),
  conversationId: uuid('conversation_id').notNull().references(() => conversations.id),
  flowId: uuid('flow_id').notNull().references(() => flows.id),
  currentNodeId: text('current_node_id'),
  awaitingInput: boolean('awaiting_input').notNull().default(false),
  status: text('status').notNull().default('active'),
  context: jsonb('context').notNull().default({}),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ convIdx: index('flowexec_conv_idx').on(t.conversationId) }));

export const channelConnections = pgTable('channel_connections', {
  id: uuid('id').defaultRandom().primaryKey(),
  channel: channelEnum('channel').notNull(),
  provider: providerEnum('provider').notNull().default('cloud_api'),
  label: text('label').notNull().default(''),
  identityKey: text('identity_key'),
  flowId: uuid('flow_id').references(() => flows.id),
  credentialsEnc: text('credentials_enc').notNull(),
  isActive: boolean('is_active').notNull().default(false),
  lastTestAt: timestamp('last_test_at', { withTimezone: true }),
  lastTestOk: boolean('last_test_ok'),
  lastTestError: text('last_test_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({ identityIdx: uniqueIndex('chconn_identity_idx').on(t.identityKey) }));
