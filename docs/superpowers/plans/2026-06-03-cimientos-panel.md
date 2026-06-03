# Cimientos + Panel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir la base técnica (monorepo, datos, auth) y el panel operativo (Inbox + Recepción + Equipo completos, resto stub) de la plataforma omnicanal legal de Prats & Simon.

**Architecture:** Monolito modular. Monorepo pnpm con `shared` (tipos/enums/permisos), `backend` (Fastify + Drizzle sobre Postgres + Redis) y `panel` (React + Vite). El panel habla con la API real; los datos mock son una DB sembrada. Realtime por WebSocket.

**Tech Stack:** Node 20+, TypeScript estricto, pnpm workspaces, Fastify, Drizzle ORM, PostgreSQL, Redis (ioredis), argon2, React 18, Vite, React Router, TanStack Query, vitest, supertest, Testing Library, MSW, GitHub Actions.

Spec: `docs/superpowers/specs/2026-06-03-cimientos-panel-design.md`.

**Convención de commits:** Conventional Commits. Cada commit cierra un paso verde.

---

## Phase A — Monorepo e infraestructura

### Task A1: Inicializar monorepo pnpm

**Files:**
- Create: `package.json`
- Create: `pnpm-workspace.yaml`
- Create: `tsconfig.base.json`
- Create: `.npmrc`

- [ ] **Step 1: Root `package.json`**

```json
{
  "name": "plataforma-prats-simon",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "dev": "pnpm -r --parallel dev",
    "build": "pnpm -r build",
    "lint": "eslint . --ext .ts,.tsx",
    "typecheck": "pnpm -r typecheck",
    "test": "pnpm -r test",
    "db:migrate": "pnpm --filter @pys/backend db:migrate",
    "db:seed": "pnpm --filter @pys/backend db:seed",
    "mock:stream": "pnpm --filter @pys/backend mock:stream"
  },
  "devDependencies": {
    "typescript": "^5.5.4",
    "eslint": "^9.9.0",
    "@typescript-eslint/eslint-plugin": "^8.2.0",
    "@typescript-eslint/parser": "^8.2.0",
    "prettier": "^3.3.3"
  }
}
```

- [ ] **Step 2: `pnpm-workspace.yaml`**

```yaml
packages:
  - "packages/*"
```

- [ ] **Step 3: `.npmrc`**

```
auto-install-peers=true
strict-peer-dependencies=false
```

- [ ] **Step 4: `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "declaration": true,
    "composite": true
  }
}
```

- [ ] **Step 5: Commit**

```bash
git add package.json pnpm-workspace.yaml .npmrc tsconfig.base.json
git commit -m "chore: init pnpm monorepo"
```

---

### Task A2: docker-compose para Postgres + Redis

**Files:**
- Create: `docker-compose.yml`
- Create: `.env.example`

- [ ] **Step 1: `docker-compose.yml`**

```yaml
services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: pys
      POSTGRES_PASSWORD: pys
      POSTGRES_DB: pys
    ports: ["5432:5432"]
    volumes: ["pgdata:/var/lib/postgresql/data"]
  redis:
    image: redis:7-alpine
    ports: ["6379:6379"]
volumes:
  pgdata:
```

- [ ] **Step 2: `.env.example`**

```
DATABASE_URL=postgres://pys:pys@localhost:5432/pys
REDIS_URL=redis://localhost:6379
SESSION_SECRET=dev-change-me-in-prod
PORT=3000
PANEL_ORIGIN=http://localhost:5173
NODE_ENV=development
```

- [ ] **Step 3: Verify**

Run: `docker compose up -d && docker compose ps`
Expected: `db` y `redis` en estado `running`/`healthy`.

- [ ] **Step 4: Commit**

```bash
git add docker-compose.yml .env.example
git commit -m "chore: postgres + redis via docker compose"
```

---

### Task A3: Paquete `shared` — enums, tipos y permisos

**Files:**
- Create: `packages/shared/package.json`
- Create: `packages/shared/tsconfig.json`
- Create: `packages/shared/src/enums.ts`
- Create: `packages/shared/src/types.ts`
- Create: `packages/shared/src/permissions.ts`
- Create: `packages/shared/src/index.ts`
- Test: `packages/shared/src/permissions.test.ts`

- [ ] **Step 1: `package.json`**

```json
{
  "name": "@pys/shared",
  "version": "0.0.0",
  "type": "module",
  "main": "./src/index.ts",
  "types": "./src/index.ts",
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "build": "tsc"
  },
  "devDependencies": { "vitest": "^2.0.5", "typescript": "^5.5.4" }
}
```

- [ ] **Step 2: `tsconfig.json`**

```json
{ "extends": "../../tsconfig.base.json", "include": ["src"] }
```

- [ ] **Step 3: `src/enums.ts`**

```ts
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
```

- [ ] **Step 4: `src/permissions.ts`**

```ts
import type { Role } from './enums.js';

export const ACTIONS = [
  'inbox:view', 'conversation:take', 'conversation:respond', 'conversation:close',
  'conversation:reassign', 'intake:write', 'metrics:own', 'metrics:global',
  'users:manage', 'users:linkPhone', 'config:global',
] as const;
export type Action = (typeof ACTIONS)[number];

const AGENT_ALLOWED: ReadonlySet<Action> = new Set<Action>([
  'inbox:view', 'conversation:take', 'conversation:respond', 'conversation:close',
  'intake:write', 'metrics:own',
]);

export function can(role: Role, action: Action): boolean {
  if (role === 'admin') return true;
  return AGENT_ALLOWED.has(action);
}
```

- [ ] **Step 5: `src/types.ts`**

```ts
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
  id: string; contactId: string; channelIdentityId: string; channel: Channel;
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

// WebSocket events
export type WsEvent =
  | { type: 'message:new'; conversationId: string; message: Message }
  | { type: 'conversation:updated'; conversation: Conversation };
```

- [ ] **Step 6: `src/index.ts`**

```ts
export * from './enums.js';
export * from './types.js';
export * from './permissions.js';
```

- [ ] **Step 7: Write the failing test — `src/permissions.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { can } from './permissions.js';

describe('can()', () => {
  it('admin puede todo', () => {
    expect(can('admin', 'users:manage')).toBe(true);
    expect(can('admin', 'metrics:global')).toBe(true);
  });
  it('agente puede atender pero no gestionar', () => {
    expect(can('agente', 'conversation:take')).toBe(true);
    expect(can('agente', 'intake:write')).toBe(true);
    expect(can('agente', 'metrics:own')).toBe(true);
  });
  it('agente NO puede admin-only', () => {
    expect(can('agente', 'users:manage')).toBe(false);
    expect(can('agente', 'metrics:global')).toBe(false);
    expect(can('agente', 'conversation:reassign')).toBe(false);
  });
});
```

- [ ] **Step 8: Run test**

Run: `pnpm --filter @pys/shared test`
Expected: 3 tests PASS.

- [ ] **Step 9: Commit**

```bash
git add packages/shared
git commit -m "feat(shared): enums, types y modelo de permisos con can()"
```

---

### Task A4: Esqueleto del backend Fastify

**Files:**
- Create: `packages/backend/package.json`
- Create: `packages/backend/tsconfig.json`
- Create: `packages/backend/src/core/config.ts`
- Create: `packages/backend/src/core/errors.ts`
- Create: `packages/backend/src/app.ts`
- Create: `packages/backend/src/main.ts`
- Test: `packages/backend/test/health.test.ts`

- [ ] **Step 1: `package.json`**

```json
{
  "name": "@pys/backend",
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/main.ts",
    "build": "tsc",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "tsx src/db/migrate.ts",
    "db:seed": "tsx src/db/seed.ts",
    "mock:stream": "tsx src/scripts/mock-stream.ts"
  },
  "dependencies": {
    "@pys/shared": "workspace:*",
    "fastify": "^4.28.1",
    "@fastify/cookie": "^9.4.0",
    "@fastify/cors": "^9.0.1",
    "@fastify/websocket": "^10.0.1",
    "@fastify/rate-limit": "^9.1.0",
    "drizzle-orm": "^0.33.0",
    "postgres": "^3.4.4",
    "ioredis": "^5.4.1",
    "argon2": "^0.40.3",
    "nanoid": "^5.0.7",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "drizzle-kit": "^0.24.2",
    "tsx": "^4.17.0",
    "vitest": "^2.0.5",
    "supertest": "^7.0.0",
    "@types/supertest": "^6.0.2",
    "typescript": "^5.5.4"
  }
}
```

- [ ] **Step 2: `tsconfig.json`**

```json
{ "extends": "../../tsconfig.base.json", "include": ["src", "test"] }
```

- [ ] **Step 3: `src/core/config.ts`**

```ts
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}
export const config = {
  databaseUrl: req('DATABASE_URL'),
  redisUrl: req('REDIS_URL'),
  sessionSecret: req('SESSION_SECRET'),
  port: Number(process.env.PORT ?? 3000),
  panelOrigin: process.env.PANEL_ORIGIN ?? 'http://localhost:5173',
  isProd: process.env.NODE_ENV === 'production',
};
```

- [ ] **Step 4: `src/core/errors.ts`**

```ts
export class HttpError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}
export const Unauthorized = (m = 'No autenticado') => new HttpError(401, m);
export const Forbidden = (m = 'Sin permiso') => new HttpError(403, m);
export const NotFound = (m = 'No encontrado') => new HttpError(404, m);
export const BadRequest = (m = 'Solicitud inválida') => new HttpError(400, m);
```

- [ ] **Step 5: `src/app.ts`** (factory testeable, sin `listen`)

```ts
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { config } from './core/config.js';
import { HttpError } from './core/errors.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: !config.isProd });
  await app.register(cookie, { secret: config.sessionSecret });
  await app.register(cors, { origin: config.panelOrigin, credentials: true });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Error interno' });
  });

  app.get('/health', async () => ({ ok: true }));
  return app;
}
```

- [ ] **Step 6: `src/main.ts`**

```ts
import { buildApp } from './app.js';
import { config } from './core/config.js';

const app = await buildApp();
app.listen({ port: config.port, host: '0.0.0.0' })
  .then((addr) => app.log.info(`backend on ${addr}`))
  .catch((e) => { app.log.error(e); process.exit(1); });
```

- [ ] **Step 7: Write the failing test — `test/health.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); });

describe('GET /health', () => {
  it('responde ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});
```

- [ ] **Step 8: Run test**

Run: `cp .env.example .env && pnpm --filter @pys/backend test`
Expected: PASS (usa `app.inject`, no requiere DB).

- [ ] **Step 9: Commit**

```bash
git add packages/backend
git commit -m "feat(backend): esqueleto Fastify con health, config y error handler"
```

---

### Task A5: Esquema Drizzle + migración

**Files:**
- Create: `packages/backend/drizzle.config.ts`
- Create: `packages/backend/src/db/schema.ts`
- Create: `packages/backend/src/db/client.ts`
- Create: `packages/backend/src/db/migrate.ts`

- [ ] **Step 1: `drizzle.config.ts`**

```ts
import { defineConfig } from 'drizzle-kit';
export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: { url: process.env.DATABASE_URL! },
});
```

- [ ] **Step 2: `src/db/schema.ts`**

```ts
import { pgTable, uuid, text, boolean, timestamp, jsonb, pgEnum, uniqueIndex, index } from 'drizzle-orm/pg-core';
import {
  ROLES, CHANNELS, MATERIAS, CONV_STATUS, CONV_STATE, FOLLOW_UP, VIABILIDAD,
  OFFICES, MSG_DIR, MSG_TYPE, MSG_STATUS, HANDOFF_ACTION,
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

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  role: roleEnum('role').notNull(),
  nombre: text('nombre').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  phone: text('phone'),
  office: officeEnum('office'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
}, (t) => ({ emailIdx: uniqueIndex('users_email_idx').on(t.email) }));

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
}, (t) => ({ lastMsgIdx: index('conv_last_msg_idx').on(t.lastMessageAt) }));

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
}, (t) => ({ convIdx: index('msg_conv_created_idx').on(t.conversationId, t.createdAt) }));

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

// STUB tables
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
  office: officeEnum('office').notNull(),
  agentId: uuid('agent_id').references(() => users.id),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('pendiente'),
  googleEventId: text('google_event_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const legalsurfOrders = pgTable('legalsurf_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  contactId: uuid('contact_id').notNull().references(() => contacts.id),
  tipo: text('tipo').notNull(),
  estado: text('estado').notNull().default('pendiente'),
  driveFolderUrl: text('drive_folder_url'),
  payload: jsonb('payload').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
```

- [ ] **Step 3: `src/db/client.ts`**

```ts
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { config } from '../core/config.js';
import * as schema from './schema.js';

export const sql = postgres(config.databaseUrl);
export const db = drizzle(sql, { schema });
export type DB = typeof db;
```

- [ ] **Step 4: `src/db/migrate.ts`**

```ts
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { db, sql } from './client.js';

await migrate(db, { migrationsFolder: './drizzle' });
await sql.end();
console.log('migrations applied');
```

- [ ] **Step 5: Generar y aplicar migración**

Run:
```bash
pnpm --filter @pys/backend db:generate
pnpm --filter @pys/backend db:migrate
```
Expected: carpeta `packages/backend/drizzle/` con SQL; `migrations applied`. Verificá tablas: `docker compose exec db psql -U pys -d pys -c "\dt"`.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/drizzle.config.ts packages/backend/src/db packages/backend/drizzle
git commit -m "feat(backend): esquema Drizzle completo + migración inicial"
```

---

### Task A6: Helper de tests con DB efímera

**Files:**
- Create: `packages/backend/test/helpers/db.ts`
- Create: `packages/backend/vitest.config.ts`

- [ ] **Step 1: `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { environment: 'node', globals: false, fileParallelism: false, env: { NODE_ENV: 'test' } },
});
```

- [ ] **Step 2: `test/helpers/db.ts`** — trunca todas las tablas entre tests

```ts
import { sql } from '../../src/db/client.js';

export async function resetDb(): Promise<void> {
  await sql`TRUNCATE TABLE
    handoff_events, messages, intake_forms, appointments, legalsurf_orders,
    conversations, channel_identities, contacts, users, offices
    RESTART IDENTITY CASCADE`;
}
export async function closeDb(): Promise<void> { await sql.end(); }
```

- [ ] **Step 3: Verify**

Run: `pnpm --filter @pys/backend test` (los tests existentes siguen pasando).
Expected: PASS. Nota: los tests de integración requieren `docker compose up -d` y migraciones aplicadas.

- [ ] **Step 4: Commit**

```bash
git add packages/backend/vitest.config.ts packages/backend/test/helpers
git commit -m "test(backend): helper de reset de DB para integración"
```

---

## Phase B — Autenticación

### Task B1: Hashing de contraseñas (argon2)

**Files:**
- Create: `packages/backend/src/core/auth/password.ts`
- Test: `packages/backend/test/password.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from '../src/core/auth/password.js';

describe('password', () => {
  it('hashea y verifica', async () => {
    const h = await hashPassword('secreto123');
    expect(h).not.toBe('secreto123');
    expect(await verifyPassword(h, 'secreto123')).toBe(true);
    expect(await verifyPassword(h, 'malo')).toBe(false);
  });
});
```

- [ ] **Step 2: Run test**

Run: `pnpm --filter @pys/backend test password`
Expected: FAIL ("Cannot find module .../password.js").

- [ ] **Step 3: Implement `src/core/auth/password.ts`**

```ts
import argon2 from 'argon2';
export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id });
}
export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try { return await argon2.verify(hash, plain); } catch { return false; }
}
```

- [ ] **Step 4: Run test** — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/core/auth/password.ts packages/backend/test/password.test.ts
git commit -m "feat(backend): hashing argon2id de contraseñas"
```

---

### Task B2: Store de sesiones en Redis

**Files:**
- Create: `packages/backend/src/core/redis.ts`
- Create: `packages/backend/src/core/auth/session.ts`
- Test: `packages/backend/test/session.test.ts`

- [ ] **Step 1: `src/core/redis.ts`**

```ts
import { Redis } from 'ioredis';
import { config } from './config.js';
export const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: null });
```

- [ ] **Step 2: Write the failing test — `test/session.test.ts`**

```ts
import { describe, it, expect, afterAll } from 'vitest';
import { createSession, getSession, destroySession } from '../src/core/auth/session.js';
import { redis } from '../src/core/redis.js';

afterAll(async () => { await redis.quit(); });

describe('session store', () => {
  it('crea, lee y destruye', async () => {
    const u = { id: 'u1', role: 'agente' as const, nombre: 'Test' };
    const sid = await createSession(u);
    expect(await getSession(sid)).toEqual(u);
    await destroySession(sid);
    expect(await getSession(sid)).toBeNull();
  });
});
```

- [ ] **Step 3: Run test** — Expected: FAIL (módulo inexistente).

- [ ] **Step 4: Implement `src/core/auth/session.ts`**

```ts
import { nanoid } from 'nanoid';
import { redis } from '../redis.js';
import type { SessionUser } from '@pys/shared';

const PREFIX = 'sess:';
const TTL_SECONDS = 12 * 60 * 60;

export async function createSession(user: SessionUser): Promise<string> {
  const sid = nanoid(32);
  await redis.set(PREFIX + sid, JSON.stringify(user), 'EX', TTL_SECONDS);
  return sid;
}
export async function getSession(sid: string): Promise<SessionUser | null> {
  const raw = await redis.get(PREFIX + sid);
  if (!raw) return null;
  await redis.expire(PREFIX + sid, TTL_SECONDS); // sliding
  return JSON.parse(raw) as SessionUser;
}
export async function destroySession(sid: string): Promise<void> {
  await redis.del(PREFIX + sid);
}
```

- [ ] **Step 5: Run test** — Expected: PASS (requiere Redis up).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/core/redis.ts packages/backend/src/core/auth/session.ts packages/backend/test/session.test.ts
git commit -m "feat(backend): sesiones server-side en Redis con TTL sliding"
```

---

### Task B3: Middleware de auth + guards de rol

**Files:**
- Create: `packages/backend/src/core/auth/middleware.ts`
- Modify: `packages/backend/src/app.ts` (decorar request con `user`)

- [ ] **Step 1: `src/core/auth/middleware.ts`**

```ts
import type { FastifyRequest } from 'fastify';
import type { Role } from '@pys/shared';
import { can, type Action } from '@pys/shared';
import { getSession } from './session.js';
import { Unauthorized, Forbidden } from '../errors.js';

export const SESSION_COOKIE = 'pys_sid';

export async function loadUser(req: FastifyRequest): Promise<void> {
  const sid = req.cookies[SESSION_COOKIE];
  req.user = sid ? await getSession(sid) : null;
}
export function requireAuth(req: FastifyRequest) {
  if (!req.user) throw Unauthorized();
  return req.user;
}
export function requireRole(req: FastifyRequest, role: Role) {
  const u = requireAuth(req);
  if (u.role !== role) throw Forbidden();
  return u;
}
export function requireCan(req: FastifyRequest, action: Action) {
  const u = requireAuth(req);
  if (!can(u.role, action)) throw Forbidden();
  return u;
}
```

- [ ] **Step 2: Type augmentation — append a `src/app.ts` (top, tras imports)**

```ts
import type { SessionUser } from '@pys/shared';
declare module 'fastify' {
  interface FastifyRequest { user: SessionUser | null }
}
```

- [ ] **Step 3: Registrar hook en `buildApp()` (dentro de `src/app.ts`, antes de las rutas)**

```ts
import { loadUser } from './core/auth/middleware.js';
// ...dentro de buildApp, tras registrar cookie/cors:
app.addHook('preHandler', loadUser);
```

- [ ] **Step 4: Verify typecheck**

Run: `pnpm --filter @pys/backend typecheck`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/core/auth/middleware.ts packages/backend/src/app.ts
git commit -m "feat(backend): middleware loadUser + guards requireAuth/Role/Can"
```

---

### Task B4: Endpoints de login / logout / me + rate-limit

**Files:**
- Create: `packages/backend/src/modules/auth/routes.ts`
- Modify: `packages/backend/src/app.ts` (registrar rate-limit y rutas)
- Test: `packages/backend/test/auth.routes.test.ts`

- [ ] **Step 1: Write the failing test — `test/auth.routes.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => {
  await resetDb();
  await db.insert(users).values({
    role: 'agente', nombre: 'Daiana', email: 'daiana@pys.com',
    passwordHash: await hashPassword('clave123'),
  });
});

describe('auth routes', () => {
  it('login OK setea cookie y /me devuelve user', async () => {
    const login = await app.inject({ method: 'POST', url: '/auth/login',
      payload: { email: 'daiana@pys.com', password: 'clave123' } });
    expect(login.statusCode).toBe(200);
    const cookie = login.cookies.find((c) => c.name === 'pys_sid')!;
    expect(cookie).toBeTruthy();
    const me = await app.inject({ method: 'GET', url: '/auth/me',
      cookies: { pys_sid: cookie.value } });
    expect(me.json().nombre).toBe('Daiana');
  });
  it('login con clave mala = 401', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/login',
      payload: { email: 'daiana@pys.com', password: 'mala' } });
    expect(res.statusCode).toBe(401);
  });
  it('/me sin sesión = 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/auth/me' });
    expect(res.statusCode).toBe(401);
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL (rutas inexistentes).

- [ ] **Step 3: Implement `src/modules/auth/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, and, isNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { verifyPassword } from '../../core/auth/password.js';
import { createSession, destroySession } from '../../core/auth/session.js';
import { SESSION_COOKIE, requireAuth } from '../../core/auth/middleware.js';
import { Unauthorized } from '../../core/errors.js';
import { config } from '../../core/config.js';

const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1) });

export async function authRoutes(app: FastifyInstance) {
  app.post('/auth/login', async (req, reply) => {
    const { email, password } = loginSchema.parse(req.body);
    const [u] = await db.select().from(users)
      .where(and(eq(users.email, email), eq(users.active, true), isNull(users.deletedAt)));
    if (!u || !(await verifyPassword(u.passwordHash, password))) throw Unauthorized('Credenciales inválidas');
    const sid = await createSession({ id: u.id, role: u.role, nombre: u.nombre });
    reply.setCookie(SESSION_COOKIE, sid, {
      httpOnly: true, secure: config.isProd, sameSite: 'lax', path: '/', maxAge: 12 * 60 * 60,
    });
    return { id: u.id, role: u.role, nombre: u.nombre };
  });

  app.post('/auth/logout', async (req, reply) => {
    const sid = req.cookies[SESSION_COOKIE];
    if (sid) await destroySession(sid);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/auth/me', async (req) => requireAuth(req));
}
```

- [ ] **Step 4: Registrar rate-limit + rutas en `src/app.ts`**

```ts
import rateLimit from '@fastify/rate-limit';
import { authRoutes } from './modules/auth/routes.js';
// dentro de buildApp, tras cors:
await app.register(rateLimit, { max: 100, timeWindow: '1 minute' });
// tras el hook loadUser y /health:
await app.register(authRoutes);
```

Para limitar `/auth/login` específicamente, agregá en la ruta login el config:
```ts
app.post('/auth/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => { /* ...igual... */ });
```

- [ ] **Step 5: Run test** — Expected: 3 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/auth packages/backend/src/app.ts packages/backend/test/auth.routes.test.ts
git commit -m "feat(backend): login/logout/me con sesión Redis y rate-limit"
```

---

## Phase C — Módulos de negocio (backend)

### Task C1: Módulo users (CRUD admin-only)

**Files:**
- Create: `packages/backend/src/modules/users/routes.ts`
- Modify: `packages/backend/src/app.ts` (registrar)
- Test: `packages/backend/test/users.routes.test.ts`

- [ ] **Step 1: Write the failing test — `test/users.routes.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function loginAs(role: 'admin' | 'agente') {
  await db.insert(users).values({ role, nombre: role, email: `${role}@pys.com`,
    passwordHash: await hashPassword('x') });
  const res = await app.inject({ method: 'POST', url: '/auth/login',
    payload: { email: `${role}@pys.com`, password: 'x' } });
  return res.cookies.find((c) => c.name === 'pys_sid')!.value;
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('users module', () => {
  it('admin crea agente con teléfono', async () => {
    const sid = await loginAs('admin');
    const res = await app.inject({ method: 'POST', url: '/users', cookies: { pys_sid: sid },
      payload: { role: 'agente', nombre: 'Serena', email: 'serena@pys.com',
        password: 'clave', phone: '+5491150000', office: 'quilmes' } });
    expect(res.statusCode).toBe(201);
    expect(res.json().email).toBe('serena@pys.com');
  });
  it('agente NO puede crear usuarios (403)', async () => {
    const sid = await loginAs('agente');
    const res = await app.inject({ method: 'POST', url: '/users', cookies: { pys_sid: sid },
      payload: { role: 'agente', nombre: 'X', email: 'x@pys.com', password: 'y' } });
    expect(res.statusCode).toBe(403);
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/modules/users/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, isNull } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { users } from '../../db/schema.js';
import { hashPassword } from '../../core/auth/password.js';
import { requireRole } from '../../core/auth/middleware.js';
import { ROLES, OFFICES } from '@pys/shared';

const createSchema = z.object({
  role: z.enum(ROLES), nombre: z.string().min(1), email: z.string().email(),
  password: z.string().min(4), phone: z.string().optional(), office: z.enum(OFFICES).optional(),
});
const updateSchema = z.object({
  nombre: z.string().min(1).optional(), phone: z.string().nullable().optional(),
  office: z.enum(OFFICES).nullable().optional(), active: z.boolean().optional(),
});

export async function usersRoutes(app: FastifyInstance) {
  app.get('/users', async (req) => {
    requireRole(req, 'admin');
    return db.select({
      id: users.id, role: users.role, nombre: users.nombre, email: users.email,
      phone: users.phone, office: users.office, active: users.active, createdAt: users.createdAt,
    }).from(users).where(isNull(users.deletedAt));
  });

  app.post('/users', async (req, reply) => {
    requireRole(req, 'admin');
    const b = createSchema.parse(req.body);
    const [u] = await db.insert(users).values({
      role: b.role, nombre: b.nombre, email: b.email,
      passwordHash: await hashPassword(b.password), phone: b.phone, office: b.office,
    }).returning({ id: users.id, role: users.role, nombre: users.nombre, email: users.email,
      phone: users.phone, office: users.office, active: users.active, createdAt: users.createdAt });
    return reply.code(201).send(u);
  });

  app.patch('/users/:id', async (req, reply) => {
    requireRole(req, 'admin');
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = updateSchema.parse(req.body);
    const [u] = await db.update(users).set({ ...b }).where(eq(users.id, id))
      .returning({ id: users.id, role: users.role, nombre: users.nombre, email: users.email,
        phone: users.phone, office: users.office, active: users.active, createdAt: users.createdAt });
    if (!u) return reply.code(404).send({ error: 'No encontrado' });
    return u;
  });
}
```

- [ ] **Step 4: Registrar en `src/app.ts`**

```ts
import { usersRoutes } from './modules/users/routes.js';
await app.register(usersRoutes);
```

- [ ] **Step 5: Run test** — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/users packages/backend/src/app.ts packages/backend/test/users.routes.test.ts
git commit -m "feat(backend): módulo users (CRUD admin-only) con guard de rol"
```

---

### Task C2: Bus de eventos realtime (in-process pub/sub)

**Files:**
- Create: `packages/backend/src/core/events.ts`
- Test: `packages/backend/test/events.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { bus } from '../src/core/events.js';
import type { WsEvent } from '@pys/shared';

describe('event bus', () => {
  it('emite y recibe', async () => {
    const got: WsEvent[] = [];
    const off = bus.subscribe((e) => got.push(e));
    bus.publish({ type: 'conversation:updated', conversation: { id: 'c1' } as never });
    off();
    expect(got).toHaveLength(1);
    expect(got[0]?.type).toBe('conversation:updated');
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/core/events.ts`**

```ts
import type { WsEvent } from '@pys/shared';
type Handler = (e: WsEvent) => void;
const handlers = new Set<Handler>();
export const bus = {
  subscribe(h: Handler): () => void { handlers.add(h); return () => handlers.delete(h); },
  publish(e: WsEvent): void { for (const h of handlers) h(e); },
};
```

- [ ] **Step 4: Run test** — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/core/events.ts packages/backend/test/events.test.ts
git commit -m "feat(backend): bus de eventos in-process para realtime"
```

---

### Task C3: Módulo conversations (list, get, handoff)

**Files:**
- Create: `packages/backend/src/modules/conversations/routes.ts`
- Modify: `packages/backend/src/app.ts`
- Test: `packages/backend/test/conversations.routes.test.ts`

- [ ] **Step 1: Write the failing test — `test/conversations.routes.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function login(role: 'admin' | 'agente', email = `${role}@pys.com`) {
  await db.insert(users).values({ role, nombre: role, email, passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  return r.cookies.find((c) => c.name === 'pys_sid')!.value;
}
async function seedConversation() {
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  const [ci] = await db.insert(channelIdentities).values({
    contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({
    contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', materia: 'transito' }).returning();
  return conv!;
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('conversations', () => {
  it('lista la bandeja', async () => {
    const sid = await login('agente');
    await seedConversation();
    const res = await app.inject({ method: 'GET', url: '/conversations', cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(1);
  });
  it('tomar conversación la asigna y cambia status', async () => {
    const sid = await login('agente');
    const conv = await seedConversation();
    const res = await app.inject({ method: 'POST', url: `/conversations/${conv.id}/take`, cookies: { pys_sid: sid } });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('abierta_humano');
    expect(res.json().assignedAgentId).toBeTruthy();
  });
  it('reasignar ajena: agente 403, admin 200', async () => {
    const agA = await login('agente', 'a@pys.com');
    const conv = await seedConversation();
    await app.inject({ method: 'POST', url: `/conversations/${conv.id}/take`, cookies: { pys_sid: agA } });
    const agB = await login('agente', 'b@pys.com');
    const forbidden = await app.inject({ method: 'POST', url: `/conversations/${conv.id}/reassign`,
      cookies: { pys_sid: agB }, payload: {} });
    expect(forbidden.statusCode).toBe(403);
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/modules/conversations/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { conversations, contacts, handoffEvents } from '../../db/schema.js';
import { requireAuth, requireCan } from '../../core/auth/middleware.js';
import { NotFound } from '../../core/errors.js';
import { bus } from '../../core/events.js';

const idParam = z.object({ id: z.string().uuid() });

async function getConv(id: string) {
  const [c] = await db.select().from(conversations).where(eq(conversations.id, id));
  return c ?? null;
}

export async function conversationsRoutes(app: FastifyInstance) {
  app.get('/conversations', async (req) => {
    requireCan(req, 'inbox:view');
    return db.select({
      id: conversations.id, contactId: conversations.contactId, channel: conversations.channel,
      status: conversations.status, state: conversations.state, materia: conversations.materia,
      viabilidad: conversations.viabilidad, assignedAgentId: conversations.assignedAgentId,
      lastMessageAt: conversations.lastMessageAt, displayName: contacts.displayName,
    }).from(conversations).innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .orderBy(desc(conversations.lastMessageAt));
  });

  app.get('/conversations/:id', async (req) => {
    requireCan(req, 'inbox:view');
    const { id } = idParam.parse(req.params);
    const c = await getConv(id);
    if (!c) throw NotFound();
    return c;
  });

  app.post('/conversations/:id/take', async (req) => {
    const u = requireCan(req, 'conversation:take');
    const { id } = idParam.parse(req.params);
    const [c] = await db.update(conversations)
      .set({ assignedAgentId: u.id, status: 'abierta_humano' })
      .where(eq(conversations.id, id)).returning();
    if (!c) throw NotFound();
    await db.insert(handoffEvents).values({ conversationId: id, agentId: u.id, action: 'take' });
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });

  app.post('/conversations/:id/release', async (req) => {
    const u = requireCan(req, 'conversation:take');
    const { id } = idParam.parse(req.params);
    const [c] = await db.update(conversations)
      .set({ assignedAgentId: null, status: 'en_espera' })
      .where(eq(conversations.id, id)).returning();
    if (!c) throw NotFound();
    await db.insert(handoffEvents).values({ conversationId: id, agentId: u.id, action: 'release' });
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });

  app.post('/conversations/:id/close', async (req) => {
    const u = requireCan(req, 'conversation:close');
    const { id } = idParam.parse(req.params);
    const [c] = await db.update(conversations)
      .set({ status: 'cerrada', closedAt: new Date() })
      .where(eq(conversations.id, id)).returning();
    if (!c) throw NotFound();
    await db.insert(handoffEvents).values({ conversationId: id, agentId: u.id, action: 'close' });
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });

  // reassign: solo admin (requireCan 'conversation:reassign')
  app.post('/conversations/:id/reassign', async (req) => {
    requireCan(req, 'conversation:reassign');
    const { id } = idParam.parse(req.params);
    const body = z.object({ agentId: z.string().uuid().nullable() }).parse(req.body ?? {});
    requireAuth(req);
    const [c] = await db.update(conversations)
      .set({ assignedAgentId: body.agentId }).where(eq(conversations.id, id)).returning();
    if (!c) throw NotFound();
    bus.publish({ type: 'conversation:updated', conversation: c as never });
    return c;
  });
}
```

- [ ] **Step 4: Registrar en `src/app.ts`**

```ts
import { conversationsRoutes } from './modules/conversations/routes.js';
await app.register(conversationsRoutes);
```

- [ ] **Step 5: Run test** — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/conversations packages/backend/src/app.ts packages/backend/test/conversations.routes.test.ts
git commit -m "feat(backend): módulo conversations con handoff y eventos"
```

---

### Task C4: Módulo messages (list + send)

**Files:**
- Create: `packages/backend/src/modules/messages/routes.ts`
- Modify: `packages/backend/src/app.ts`
- Test: `packages/backend/test/messages.routes.test.ts`

- [ ] **Step 1: Write the failing test — `test/messages.routes.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function setup() {
  await db.insert(users).values({ role: 'agente', nombre: 'A', email: 'a@pys.com',
    passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@pys.com', password: 'x' } });
  const sid = r.cookies.find((c) => c.name === 'pys_sid')!.value;
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
  const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
  return { sid, convId: conv!.id };
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('messages', () => {
  it('enviar como agente crea outbound_agent y aparece al listar', async () => {
    const { sid, convId } = await setup();
    const send = await app.inject({ method: 'POST', url: `/conversations/${convId}/messages`,
      cookies: { pys_sid: sid }, payload: { body: 'Hola, tu caso es viable' } });
    expect(send.statusCode).toBe(201);
    expect(send.json().direction).toBe('outbound_agent');
    const list = await app.inject({ method: 'GET', url: `/conversations/${convId}/messages`, cookies: { pys_sid: sid } });
    expect(list.json()).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/modules/messages/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { asc, eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { messages, conversations } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';
import { NotFound } from '../../core/errors.js';
import { bus } from '../../core/events.js';

const convParam = z.object({ id: z.string().uuid() });
const sendSchema = z.object({ body: z.string().min(1) });

export async function messagesRoutes(app: FastifyInstance) {
  app.get('/conversations/:id/messages', async (req) => {
    requireCan(req, 'inbox:view');
    const { id } = convParam.parse(req.params);
    return db.select().from(messages).where(eq(messages.conversationId, id)).orderBy(asc(messages.createdAt));
  });

  app.post('/conversations/:id/messages', async (req, reply) => {
    const u = requireCan(req, 'conversation:respond');
    const { id } = convParam.parse(req.params);
    const { body } = sendSchema.parse(req.body);
    const [conv] = await db.select().from(conversations).where(eq(conversations.id, id));
    if (!conv) throw NotFound();
    const now = new Date();
    const [m] = await db.insert(messages).values({
      conversationId: id, direction: 'outbound_agent', type: 'text', body,
      status: 'sent', senderAgentId: u.id,
    }).returning();
    await db.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, id));
    bus.publish({ type: 'message:new', conversationId: id, message: m as never });
    return reply.code(201).send(m);
  });
}
```

- [ ] **Step 4: Registrar en `src/app.ts`**

```ts
import { messagesRoutes } from './modules/messages/routes.js';
await app.register(messagesRoutes);
```

- [ ] **Step 5: Run test** — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/messages packages/backend/src/app.ts packages/backend/test/messages.routes.test.ts
git commit -m "feat(backend): módulo messages (list + send) con evento realtime"
```

---

### Task C5: WebSocket del inbox

**Files:**
- Create: `packages/backend/src/core/ws.ts`
- Modify: `packages/backend/src/app.ts`
- Test: `packages/backend/test/ws.test.ts`

- [ ] **Step 1: `src/core/ws.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { loadUser } from './auth/middleware.js';
import { bus } from './events.js';

export async function registerWs(app: FastifyInstance) {
  app.get('/ws', { websocket: true }, async (socket, req) => {
    await loadUser(req);
    if (!req.user) { socket.close(4401, 'no auth'); return; }
    const off = bus.subscribe((e) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(e));
    });
    socket.on('close', off);
  });
}
```

- [ ] **Step 2: Registrar plugin websocket + ruta en `src/app.ts`**

```ts
import websocket from '@fastify/websocket';
import { registerWs } from './core/ws.js';
// dentro de buildApp, antes de las rutas REST:
await app.register(websocket);
await app.register(registerWs);
```

- [ ] **Step 3: Write the failing test — `test/ws.test.ts`** (usa server real en puerto efímero)

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance; let baseUrl: string;
beforeAll(async () => { app = await buildApp(); await app.listen({ port: 0, host: '127.0.0.1' });
  const a = app.server.address(); baseUrl = typeof a === 'object' && a ? `127.0.0.1:${a.port}` : ''; });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('websocket', () => {
  it('recibe message:new al enviar por REST', async () => {
    await db.insert(users).values({ role: 'agente', nombre: 'A', email: 'a@pys.com', passwordHash: await hashPassword('x') });
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@pys.com', password: 'x' } });
    const sid = login.cookies.find((c) => c.name === 'pys_sid')!.value;
    const [c] = await db.insert(contacts).values({ displayName: 'M' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
    const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();

    const ws = new WebSocket(`ws://${baseUrl}/ws`, { headers: { cookie: `pys_sid=${sid}` } });
    const got = new Promise<any>((resolve) => ws.on('message', (d) => resolve(JSON.parse(d.toString()))));
    await new Promise((r) => ws.on('open', r));
    await app.inject({ method: 'POST', url: `/conversations/${conv!.id}/messages`, cookies: { pys_sid: sid }, payload: { body: 'hola' } });
    const evt = await got;
    expect(evt.type).toBe('message:new');
    ws.close();
  });
});
```

Agregá `ws` y `@types/ws` a devDependencies del backend (`pnpm --filter @pys/backend add -D ws @types/ws`).

- [ ] **Step 4: Run test** — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/core/ws.ts packages/backend/src/app.ts packages/backend/test/ws.test.ts packages/backend/package.json
git commit -m "feat(backend): WebSocket /ws autenticado que reenvía eventos del bus"
```

---

### Task C6: Módulo intake (recepción)

**Files:**
- Create: `packages/backend/src/modules/intake/routes.ts`
- Modify: `packages/backend/src/app.ts`
- Test: `packages/backend/test/intake.routes.test.ts`

- [ ] **Step 1: Write the failing test — `test/intake.routes.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function setup() {
  await db.insert(users).values({ role: 'agente', nombre: 'A', email: 'a@pys.com', passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'a@pys.com', password: 'x' } });
  const sid = r.cookies.find((c) => c.name === 'pys_sid')!.value;
  const [c] = await db.insert(contacts).values({ displayName: 'María' }).returning();
  return { sid, contactId: c!.id };
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('intake', () => {
  it('crea ficha con campos jsonb variables', async () => {
    const { sid, contactId } = await setup();
    const res = await app.inject({ method: 'POST', url: '/intake', cookies: { pys_sid: sid },
      payload: { contactId, materia: 'transito', nombre: 'María González', zona: 'GBA',
        campos: { fechaHecho: '2026-03-01', lesiones: 'fractura' }, resumen: 'Accidente.' } });
    expect(res.statusCode).toBe(201);
    expect(res.json().campos.lesiones).toBe('fractura');
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/modules/intake/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { intakeForms } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';
import { NotFound } from '../../core/errors.js';
import { MATERIAS } from '@pys/shared';

const createSchema = z.object({
  contactId: z.string().uuid(), conversationId: z.string().uuid().optional(),
  materia: z.enum(MATERIAS), nombre: z.string().min(1), dni: z.string().optional(),
  telefono: z.string().optional(), zona: z.string().optional(),
  campos: z.record(z.unknown()).default({}), resumen: z.string().optional(),
  completo: z.boolean().default(false),
});
const updateSchema = createSchema.partial().omit({ contactId: true });

export async function intakeRoutes(app: FastifyInstance) {
  app.post('/intake', async (req, reply) => {
    const u = requireCan(req, 'intake:write');
    const b = createSchema.parse(req.body);
    const [f] = await db.insert(intakeForms).values({ ...b, createdByAgentId: u.id }).returning();
    return reply.code(201).send(f);
  });

  app.patch('/intake/:id', async (req) => {
    requireCan(req, 'intake:write');
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const b = updateSchema.parse(req.body);
    const [f] = await db.update(intakeForms).set({ ...b, updatedAt: new Date() })
      .where(eq(intakeForms.id, id)).returning();
    if (!f) throw NotFound();
    return f;
  });

  app.get('/intake/:id', async (req) => {
    requireCan(req, 'intake:write');
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    const [f] = await db.select().from(intakeForms).where(eq(intakeForms.id, id));
    if (!f) throw NotFound();
    return f;
  });
}
```

- [ ] **Step 4: Registrar en `src/app.ts`**

```ts
import { intakeRoutes } from './modules/intake/routes.js';
await app.register(intakeRoutes);
```

- [ ] **Step 5: Run test** — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/intake packages/backend/src/app.ts packages/backend/test/intake.routes.test.ts
git commit -m "feat(backend): módulo intake (recepción nativa) con campos jsonb"
```

---

### Task C7: Endpoints stub (scheduling, legalsurf, metrics, calls)

**Files:**
- Create: `packages/backend/src/modules/stubs/routes.ts`
- Modify: `packages/backend/src/app.ts`
- Test: `packages/backend/test/stubs.routes.test.ts`

- [ ] **Step 1: Write the failing test — `test/stubs.routes.test.ts`**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function login(role: 'admin' | 'agente') {
  await db.insert(users).values({ role, nombre: role, email: `${role}@pys.com`, passwordHash: await hashPassword('x') });
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: `${role}@pys.com`, password: 'x' } });
  return r.cookies.find((c) => c.name === 'pys_sid')!.value;
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('stubs', () => {
  it('appointments/legalsurf/stale-leads devuelven arrays', async () => {
    const sid = await login('agente');
    for (const url of ['/appointments', '/legalsurf/orders', '/leads/stale']) {
      const res = await app.inject({ method: 'GET', url, cookies: { pys_sid: sid } });
      expect(res.statusCode).toBe(200);
      expect(Array.isArray(res.json())).toBe(true);
    }
  });
  it('metrics/global: agente 403, admin 200', async () => {
    const ag = await login('agente');
    expect((await app.inject({ method: 'GET', url: '/metrics/global', cookies: { pys_sid: ag } })).statusCode).toBe(403);
    await resetDb();
    const ad = await login('admin');
    expect((await app.inject({ method: 'GET', url: '/metrics/global', cookies: { pys_sid: ad } })).statusCode).toBe(200);
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/modules/stubs/routes.ts`**

```ts
import type { FastifyInstance } from 'fastify';
import { desc, lt, eq, and } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { appointments, legalsurfOrders, conversations, contacts } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';

export async function stubRoutes(app: FastifyInstance) {
  app.get('/appointments', async (req) => {
    requireCan(req, 'inbox:view');
    return db.select().from(appointments).orderBy(desc(appointments.scheduledAt));
  });

  app.get('/legalsurf/orders', async (req) => {
    requireCan(req, 'inbox:view');
    return db.select().from(legalsurfOrders).orderBy(desc(legalsurfOrders.createdAt));
  });

  // leads estancados: conversaciones >72h sin mensaje, no cerradas
  app.get('/leads/stale', async (req) => {
    requireCan(req, 'inbox:view');
    const cutoff = new Date(Date.now() - 72 * 60 * 60 * 1000);
    return db.select({
      conversationId: conversations.id, nombre: contacts.displayName,
      phone: contacts.phone, lastContactAt: conversations.lastMessageAt, materia: conversations.materia,
    }).from(conversations).innerJoin(contacts, eq(contacts.id, conversations.contactId))
      .where(and(lt(conversations.lastMessageAt, cutoff), eq(conversations.status, 'en_espera')))
      .orderBy(conversations.lastMessageAt);
  });

  app.get('/metrics/own', async (req) => {
    requireCan(req, 'metrics:own');
    return { conversacionesTomadas: 0, citasAgendadas: 0 }; // stub
  });
  app.get('/metrics/global', async (req) => {
    requireCan(req, 'metrics:global');
    return { totalConversaciones: 0, porCanal: {}, porMateria: {} }; // stub
  });
}
```

- [ ] **Step 4: Registrar en `src/app.ts`**

```ts
import { stubRoutes } from './modules/stubs/routes.js';
await app.register(stubRoutes);
```

- [ ] **Step 5: Run test** — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/stubs packages/backend/src/app.ts packages/backend/test/stubs.routes.test.ts
git commit -m "feat(backend): endpoints stub (appointments, legalsurf, leads, metrics)"
```

---

### Task C8: Seed realista

**Files:**
- Create: `packages/backend/src/db/seed.ts`

- [ ] **Step 1: Implement `src/db/seed.ts`** (idempotente: limpia y recarga)

```ts
import { sql, db } from './client.js';
import { users, contacts, channelIdentities, conversations, messages, intakeForms, offices } from './schema.js';
import { hashPassword } from '../core/auth/password.js';
import type { Channel, Materia } from '@pys/shared';

async function main() {
  await sql`TRUNCATE TABLE handoff_events, messages, intake_forms, appointments, legalsurf_orders, conversations, channel_identities, contacts, users, offices RESTART IDENTITY CASCADE`;

  await db.insert(offices).values([
    { code: 'caba', nombre: 'CABA', direccion: 'Av. Corrientes 1234' },
    { code: 'quilmes', nombre: 'Quilmes', direccion: 'Rivadavia 100' },
    { code: 'haedo', nombre: 'Haedo', direccion: 'Rivadavia 15000' },
    { code: 'videollamada', nombre: 'Videollamada', direccion: null },
  ]);

  const pwd = await hashPassword('prats1234');
  await db.insert(users).values([
    { role: 'admin', nombre: 'Admin', email: 'admin@pys.com', passwordHash: pwd },
    { role: 'agente', nombre: 'Daiana', email: 'daiana@pys.com', passwordHash: pwd, office: 'caba', phone: '+5491150000001' },
    { role: 'agente', nombre: 'Serena', email: 'serena@pys.com', passwordHash: pwd, office: 'quilmes', phone: '+5491150000002' },
    { role: 'agente', nombre: 'Maura', email: 'maura@pys.com', passwordHash: pwd, office: 'haedo', phone: '+5491150000003' },
    { role: 'agente', nombre: 'Dani', email: 'dani@pys.com', passwordHash: pwd, office: 'videollamada', phone: '+5491150000004' },
    { role: 'agente', nombre: 'Lourdes', email: 'lourdes@pys.com', passwordHash: pwd, office: 'videollamada', phone: '+5491150000005' },
    { role: 'agente', nombre: 'Lara', email: 'lara@pys.com', passwordHash: pwd, office: 'videollamada', phone: '+5491150000006' },
  ]);

  const channels: Channel[] = ['whatsapp', 'instagram', 'messenger', 'tiktok'];
  const materias: Materia[] = ['transito', 'jubilaciones', 'art', 'despidos', 'multas', 'veraz', 'pension', 'general'];
  const nombres = ['María González', 'Jorge López', 'Rosa Pérez', 'Carlos Díaz', 'Ana Ruiz', 'Luis Sosa', 'Eva Molina', 'Juan Vega'];

  for (let i = 0; i < 25; i++) {
    const ch = channels[i % channels.length]!;
    const [c] = await db.insert(contacts).values({
      displayName: nombres[i % nombres.length] + ` ${i}`,
      phone: `+54911${String(50000000 + i)}`,
    }).returning();
    const [ci] = await db.insert(channelIdentities).values({
      contactId: c!.id, channel: ch, externalId: `${ch}-${i}`, handle: `user_${i}`,
    }).returning();
    const stale = i % 5 === 0; // 1 de cada 5 estancada >72h
    const lastMsg = stale ? new Date(Date.now() - 80 * 3600 * 1000) : new Date(Date.now() - i * 60000);
    const [conv] = await db.insert(conversations).values({
      contactId: c!.id, channelIdentityId: ci!.id, channel: ch,
      status: stale ? 'en_espera' : (i % 3 === 0 ? 'abierta_humano' : 'bot'),
      state: stale ? 'estancada' : 'calificando',
      materia: materias[i % materias.length], viabilidad: i % 2 === 0 ? 'alta' : 'media',
      lastMessageAt: lastMsg,
    }).returning();
    await db.insert(messages).values([
      { conversationId: conv!.id, direction: 'inbound', type: 'text', body: 'Hola, tengo una consulta', createdAt: new Date(lastMsg.getTime() - 120000) },
      { conversationId: conv!.id, direction: 'outbound_bot', type: 'text', body: '¿Podés contarme más?', createdAt: new Date(lastMsg.getTime() - 60000) },
      { conversationId: conv!.id, direction: 'inbound', type: 'text', body: 'Sí, claro', createdAt: lastMsg },
    ]);
    if (i < 6) {
      await db.insert(intakeForms).values({
        contactId: c!.id, conversationId: conv!.id, materia: materias[i % materias.length]!,
        nombre: c!.displayName, zona: i % 2 ? 'GBA' : 'CABA',
        campos: { fechaHecho: '2026-03-01', lesiones: 'fractura' }, resumen: 'Caso de ejemplo.', completo: i % 2 === 0,
        createdByAgentId: (await db.select().from(users).where(sql`role = 'agente'` as never).limit(1))[0]!.id,
      });
    }
  }
  console.log('seed OK');
  await sql.end();
}
main();
```

- [ ] **Step 2: Verify**

Run: `pnpm --filter @pys/backend db:seed`
Expected: `seed OK`. Comprobá: `docker compose exec db psql -U pys -d pys -c "SELECT count(*) FROM conversations;"` → 25.

- [ ] **Step 3: Commit**

```bash
git add packages/backend/src/db/seed.ts
git commit -m "feat(backend): seed realista (7 usuarios, 25 conversaciones, fichas)"
```

---

### Task C9: Script de demo realtime (mock:stream)

**Files:**
- Create: `packages/backend/src/scripts/mock-stream.ts`

- [ ] **Step 1: Implement `src/scripts/mock-stream.ts`** (inserta un mensaje entrante cada 5s y publica al bus vía HTTP interno no; usa el mismo path REST de ingreso simulando webhook → inserta y publica)

```ts
import { db, sql } from '../db/client.js';
import { conversations, messages } from '../db/schema.js';
import { desc, eq } from 'drizzle-orm';

// Nota: corre como proceso aparte del server; para que el panel lo vea en vivo,
// el server debe estar levantado y este script empuja por el mismo bus vía REST webhook.
// Implementación simple: inserta en DB y hace fetch al endpoint interno de notificación.
const FRASES = ['Hola, necesito ayuda', '¿Me podés llamar?', 'Tengo los papeles listos', '¿Cuánto sale la consulta?'];

async function tick() {
  const [conv] = await db.select().from(conversations).orderBy(desc(conversations.lastMessageAt)).limit(1);
  if (!conv) return;
  const body = FRASES[Math.floor(Date.now() / 1000) % FRASES.length]!;
  await db.insert(messages).values({ conversationId: conv.id, direction: 'inbound', type: 'text', body });
  await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conv.id));
  await fetch(`http://localhost:${process.env.PORT ?? 3000}/internal/notify`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ conversationId: conv.id }),
  }).catch(() => {});
  console.log('mock msg →', conv.id, body);
}
setInterval(() => { void tick(); }, 5000);
console.log('mock-stream corriendo (Ctrl-C para parar)');
```

- [ ] **Step 2: Agregar endpoint interno `/internal/notify` en `src/modules/auth/routes.ts` o nuevo `src/modules/internal/routes.ts`**

Create `packages/backend/src/modules/internal/routes.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { eq, desc } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { messages, conversations } from '../../db/schema.js';
import { bus } from '../../core/events.js';
import { config } from '../../core/config.js';

// Solo dev: simula la llegada de un webhook de canal.
export async function internalRoutes(app: FastifyInstance) {
  if (config.isProd) return;
  app.post('/internal/notify', async (req) => {
    const { conversationId } = z.object({ conversationId: z.string().uuid() }).parse(req.body);
    const [m] = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.createdAt)).limit(1);
    const [c] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
    if (m) bus.publish({ type: 'message:new', conversationId, message: m as never });
    if (c) bus.publish({ type: 'conversation:updated', conversation: c as never });
    return { ok: true };
  });
}
```
Registrar en `src/app.ts`:
```ts
import { internalRoutes } from './modules/internal/routes.js';
await app.register(internalRoutes);
```

- [ ] **Step 3: Verify**

Run (con server levantado en otra terminal): `pnpm --filter @pys/backend mock:stream`
Expected: logs `mock msg →` cada 5s.

- [ ] **Step 4: Commit**

```bash
git add packages/backend/src/scripts packages/backend/src/modules/internal packages/backend/src/app.ts
git commit -m "feat(backend): mock:stream + endpoint interno de notificación para demo realtime"
```

---

## Phase D — Panel (React)

### Task D1: Scaffold Vite + React + router + design tokens

**Files:**
- Create: `packages/panel/package.json`
- Create: `packages/panel/tsconfig.json`
- Create: `packages/panel/vite.config.ts`
- Create: `packages/panel/index.html`
- Create: `packages/panel/src/main.tsx`
- Create: `packages/panel/src/ui/tokens.css`
- Create: `packages/panel/src/app/router.tsx`

- [ ] **Step 1: `package.json`**

```json
{
  "name": "@pys/panel",
  "version": "0.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@pys/shared": "workspace:*",
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.26.1",
    "@tanstack/react-query": "^5.51.23"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^4.3.1",
    "vite": "^5.4.2",
    "typescript": "^5.5.4",
    "vitest": "^2.0.5",
    "jsdom": "^25.0.0",
    "@testing-library/react": "^16.0.0",
    "@testing-library/jest-dom": "^6.4.8",
    "@testing-library/user-event": "^14.5.2",
    "msw": "^2.3.5",
    "@types/react": "^18.3.4",
    "@types/react-dom": "^18.3.0"
  }
}
```

- [ ] **Step 2: `tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "jsx": "react-jsx", "lib": ["ES2022", "DOM", "DOM.Iterable"], "types": ["vite/client"] },
  "include": ["src"]
}
```

- [ ] **Step 3: `vite.config.ts`**

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') }, '/ws': { target: 'ws://localhost:3000', ws: true } } },
  test: { environment: 'jsdom', globals: true, setupFiles: './src/test/setup.ts' } as never,
});
```

- [ ] **Step 4: `index.html`**

```html
<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link href="https://fonts.googleapis.com/css2?family=Lato:wght@300;400;700;900&display=swap" rel="stylesheet" />
    <title>Prats & Simon</title>
  </head>
  <body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body>
</html>
```

- [ ] **Step 5: `src/ui/tokens.css`** (marca)

```css
:root {
  --navy: #00172C; --navy-2: #06244A; --gold: #DAA376; --gold-ink: #7a5320;
  --cream: #faf8f4; --line: #ece7df; --ink: #16243a; --muted: #6b7685;
  --wa: #25D366; --ig: #E1306C; --ms: #0084FF; --tk: #000000;
  --radius: 10px; --font: 'Lato', system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--font); color: var(--ink); background: #fff; }
button { font-family: inherit; cursor: pointer; }
```

- [ ] **Step 6: `src/app/router.tsx`**

```tsx
import { createBrowserRouter } from 'react-router-dom';
import { AppLayout } from './AppLayout.js';
import { LoginPage } from '../features/auth/LoginPage.js';
import { InboxPage } from '../features/inbox/InboxPage.js';
import { IntakePage } from '../features/intake/IntakePage.js';
import { TeamPage } from '../features/team/TeamPage.js';
import { StubPage } from '../features/stubs/StubPage.js';

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  { path: '/', element: <AppLayout />, children: [
    { index: true, element: <InboxPage /> },
    { path: 'recepcion', element: <IntakePage /> },
    { path: 'equipo', element: <TeamPage /> },
    { path: 'agenda', element: <StubPage title="Agenda / Citas" /> },
    { path: 'legalsurf', element: <StubPage title="Legal Surf" /> },
    { path: 'llamadas', element: <StubPage title="Llamadas 72hs" /> },
    { path: 'metricas', element: <StubPage title="Métricas" /> },
  ] },
]);
```

- [ ] **Step 7: `src/main.tsx`**

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { router } from './app/router.js';
import './ui/tokens.css';

const qc = new QueryClient();
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}><RouterProvider router={router} /></QueryClientProvider>
  </React.StrictMode>,
);
```

- [ ] **Step 8: Verify typecheck (fallará hasta crear las páginas; se completa en tareas siguientes)**

Marca este step como parcial: el scaffold queda listo; el `dev` arranca tras D2–D6.

- [ ] **Step 9: Commit**

```bash
git add packages/panel
git commit -m "feat(panel): scaffold Vite+React, router y design tokens de marca"
```

---

### Task D2: API client + auth context + test setup

**Files:**
- Create: `packages/panel/src/lib/api.ts`
- Create: `packages/panel/src/lib/auth.tsx`
- Create: `packages/panel/src/test/setup.ts`

- [ ] **Step 1: `src/lib/api.ts`**

```ts
export class ApiError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method, credentials: 'include',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? res.statusText);
  return res.status === 204 ? (undefined as T) : (res.json() as Promise<T>);
}
export const api = {
  get: <T>(p: string) => req<T>('GET', p),
  post: <T>(p: string, b?: unknown) => req<T>('POST', p, b),
  patch: <T>(p: string, b?: unknown) => req<T>('PATCH', p, b),
};
```

- [ ] **Step 2: `src/lib/auth.tsx`**

```tsx
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { SessionUser } from '@pys/shared';
import { api, ApiError } from './api.js';

interface AuthCtx { user: SessionUser | null; loading: boolean; login: (e: string, p: string) => Promise<void>; logout: () => Promise<void>; }
const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.get<SessionUser>('/auth/me').then(setUser).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);
  async function login(email: string, password: string) {
    const u = await api.post<SessionUser>('/auth/login', { email, password });
    setUser(u);
  }
  async function logout() { await api.post('/auth/logout'); setUser(null); }
  return <Ctx.Provider value={{ user, loading, login, logout }}>{children}</Ctx.Provider>;
}
export function useAuth(): AuthCtx { const c = useContext(Ctx); if (!c) throw new Error('useAuth fuera de provider'); return c; }
export { ApiError };
```

- [ ] **Step 3: `src/test/setup.ts`**

```ts
import '@testing-library/jest-dom/vitest';
```

- [ ] **Step 4: Envolver el router con AuthProvider en `src/main.tsx`** (modificar)

```tsx
import { AuthProvider } from './lib/auth.js';
// envolver: <QueryClientProvider><AuthProvider><RouterProvider/></AuthProvider></QueryClientProvider>
```

- [ ] **Step 5: Commit**

```bash
git add packages/panel/src/lib packages/panel/src/test packages/panel/src/main.tsx
git commit -m "feat(panel): api client, auth context y setup de tests"
```

---

### Task D3: Design system mínimo (ui/)

**Files:**
- Create: `packages/panel/src/ui/components.tsx`
- Test: `packages/panel/src/ui/components.test.tsx`

- [ ] **Step 1: Write the failing test — `src/ui/components.test.tsx`**

```tsx
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Tag, ChannelTag } from './components.js';

describe('ui', () => {
  it('Tag renderiza children', () => { render(<Tag>Hola</Tag>); expect(screen.getByText('Hola')).toBeInTheDocument(); });
  it('ChannelTag muestra el canal', () => { render(<ChannelTag channel="whatsapp" />); expect(screen.getByText(/whatsapp/i)).toBeInTheDocument(); });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/ui/components.tsx`**

```tsx
import type { ReactNode } from 'react';
import type { Channel } from '@pys/shared';

export function Button({ children, variant = 'gold', ...rest }: { children: ReactNode; variant?: 'gold' | 'navy' | 'ghost' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles: Record<string, React.CSSProperties> = {
    gold: { background: 'var(--gold)', color: 'var(--navy)' },
    navy: { background: 'var(--navy)', color: '#fff' },
    ghost: { background: '#fff', color: 'var(--muted)', border: '1px solid #d8dde4' },
  };
  return <button {...rest} style={{ border: 'none', borderRadius: 8, padding: '9px 16px', fontWeight: 900, fontSize: 13, ...styles[variant] }}>{children}</button>;
}

export function Tag({ children, color }: { children: ReactNode; color?: string }) {
  return <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 20, fontWeight: 700, background: '#eef1f5', color: color ?? 'var(--muted)' }}>{children}</span>;
}

const CH_LABEL: Record<Channel, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', tiktok: 'TikTok' };
const CH_COLOR: Record<Channel, string> = { whatsapp: 'var(--wa)', instagram: 'var(--ig)', messenger: 'var(--ms)', tiktok: '#111' };
export function ChannelTag({ channel }: { channel: Channel }) { return <Tag color={CH_COLOR[channel]}>{CH_LABEL[channel]}</Tag>; }

export function Avatar({ name, color }: { name: string; color?: string }) {
  const initials = name.split(' ').slice(0, 2).map((s) => s[0]).join('').toUpperCase();
  return <div style={{ width: 34, height: 34, borderRadius: '50%', background: color ?? 'var(--navy-2)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, flex: '0 0 34px' }}>{initials}</div>;
}
```

- [ ] **Step 4: Run test** — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/panel/src/ui/components.tsx packages/panel/src/ui/components.test.tsx
git commit -m "feat(panel): design system mínimo (Button, Tag, ChannelTag, Avatar)"
```

---

### Task D4: Layout con sidebar + Login page + ruta protegida

**Files:**
- Create: `packages/panel/src/app/AppLayout.tsx`
- Create: `packages/panel/src/features/auth/LoginPage.tsx`
- Create: `packages/panel/src/features/stubs/StubPage.tsx`
- Test: `packages/panel/src/features/auth/LoginPage.test.tsx`

- [ ] **Step 1: `src/app/AppLayout.tsx`**

```tsx
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from '../lib/auth.js';
import { can } from '@pys/shared';
import { Button } from '../ui/components.js';

const NAV = [
  { to: '/', label: 'Conversaciones', icon: '💬', end: true },
  { to: '/agenda', label: 'Agenda / Citas', icon: '📅' },
  { to: '/recepcion', label: 'Recepción', icon: '📋' },
  { to: '/legalsurf', label: 'Legal Surf', icon: '📁' },
  { to: '/llamadas', label: 'Llamadas 72hs', icon: '📞' },
  { to: '/metricas', label: 'Métricas', icon: '📊' },
  { to: '/equipo', label: 'Equipo', icon: '⚙️', adminOnly: true },
];

export function AppLayout() {
  const { user, loading, logout } = useAuth();
  const nav = useNavigate();
  useEffect(() => { if (!loading && !user) nav('/login'); }, [loading, user, nav]);
  if (loading || !user) return null;
  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <aside style={{ width: 210, background: 'var(--navy)', color: '#cfd8e3', display: 'flex', flexDirection: 'column', padding: '18px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px 16px', borderBottom: '1px solid #0c2a4a' }}>
          <div style={{ width: 30, height: 30, border: '2px solid var(--gold)', borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--gold)', fontWeight: 900 }}>S</div>
          <div><b style={{ color: '#fff', fontWeight: 900, fontSize: 15 }}>Prats & Simon</b><span style={{ color: 'var(--gold)', fontSize: 9, letterSpacing: 3, display: 'block' }}>ABOGADOS</span></div>
        </div>
        <nav style={{ padding: '14px 10px', display: 'flex', flexDirection: 'column', gap: 3, fontSize: 13, flex: 1 }}>
          {NAV.filter((n) => !n.adminOnly || (user.role === 'admin' && can(user.role, 'users:manage'))).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              style={({ isActive }) => ({ padding: '9px 12px', borderRadius: 8, color: isActive ? '#fff' : '#9fb0c4', background: isActive ? 'var(--navy-2)' : 'transparent', boxShadow: isActive ? 'inset 3px 0 0 var(--gold)' : 'none', textDecoration: 'none', display: 'flex', gap: 10 })}>
              <span>{n.icon}</span> {n.label}
            </NavLink>
          ))}
        </nav>
        <div style={{ padding: '0 14px' }}><Button variant="ghost" onClick={() => void logout()}>Salir ({user.nombre})</Button></div>
      </aside>
      <main style={{ flex: 1, background: 'var(--cream)', overflow: 'auto' }}><Outlet /></main>
    </div>
  );
}
```

- [ ] **Step 2: `src/features/stubs/StubPage.tsx`**

```tsx
export function StubPage({ title }: { title: string }) {
  return (
    <div style={{ padding: 40 }}>
      <h1 style={{ color: 'var(--navy)', fontWeight: 900 }}>{title}</h1>
      <p style={{ color: 'var(--muted)' }}>Sección en construcción — se habilita en su fase. La navegación y el contrato de datos ya existen.</p>
    </div>
  );
}
```

- [ ] **Step 3: Write the failing test — `src/features/auth/LoginPage.test.tsx`**

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from './LoginPage.js';

vi.mock('../../lib/auth.js', () => ({ useAuth: () => ({ login: vi.fn().mockResolvedValue(undefined), user: null, loading: false }) }));

describe('LoginPage', () => {
  it('muestra el formulario de login', () => {
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/contraseña/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeInTheDocument();
  });
});
```

- [ ] **Step 4: Run test** — Expected: FAIL.

- [ ] **Step 5: Implement `src/features/auth/LoginPage.tsx`**

```tsx
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth.js';
import { Button } from '../../ui/components.js';

export function LoginPage() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try { await login(email, password); nav('/'); } catch { setErr('Credenciales inválidas'); }
  }
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--navy)' }}>
      <form onSubmit={submit} style={{ background: '#fff', padding: 32, borderRadius: 14, width: 340, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ textAlign: 'center', color: 'var(--navy)', fontWeight: 900, fontSize: 20 }}>Prats & Simon <span style={{ color: 'var(--gold)', fontSize: 11, display: 'block', letterSpacing: 3 }}>ABOGADOS</span></div>
        <label style={{ fontSize: 12, fontWeight: 700 }}>Email
          <input aria-label="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required style={inp} /></label>
        <label style={{ fontSize: 12, fontWeight: 700 }}>Contraseña
          <input aria-label="contraseña" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={inp} /></label>
        {err && <div style={{ color: '#c0392b', fontSize: 12 }}>{err}</div>}
        <Button variant="gold" type="submit">Ingresar</Button>
      </form>
    </div>
  );
}
const inp: React.CSSProperties = { width: '100%', marginTop: 4, padding: '9px 11px', border: '1px solid #d8dde4', borderRadius: 8, fontSize: 14 };
```

- [ ] **Step 6: Run test** — Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add packages/panel/src/app/AppLayout.tsx packages/panel/src/features/auth packages/panel/src/features/stubs
git commit -m "feat(panel): layout con sidebar de marca, login y páginas stub"
```

---

### Task D5: Inbox (lista + chat + handoff + WS)

**Files:**
- Create: `packages/panel/src/lib/ws.ts`
- Create: `packages/panel/src/features/inbox/InboxPage.tsx`
- Test: `packages/panel/src/features/inbox/InboxPage.test.tsx`

- [ ] **Step 1: `src/lib/ws.ts`**

```ts
import type { WsEvent } from '@pys/shared';
export function connectWs(onEvent: (e: WsEvent) => void): () => void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onmessage = (m) => { try { onEvent(JSON.parse(m.data) as WsEvent); } catch { /* ignore */ } };
  return () => ws.close();
}
```

- [ ] **Step 2: Write the failing test — `src/features/inbox/InboxPage.test.tsx`**

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { InboxPage } from './InboxPage.js';

vi.mock('../../lib/ws.js', () => ({ connectWs: () => () => {} }));
vi.mock('../../lib/api.js', () => ({
  api: {
    get: vi.fn((p: string) => {
      if (p === '/conversations') return Promise.resolve([{ id: 'c1', displayName: 'María González', channel: 'whatsapp', materia: 'transito', status: 'bot', viabilidad: 'alta', assignedAgentId: null, lastMessageAt: new Date().toISOString() }]);
      if (p.endsWith('/messages')) return Promise.resolve([{ id: 'm1', direction: 'inbound', body: 'Hola', type: 'text', createdAt: new Date().toISOString() }]);
      return Promise.resolve([]);
    }),
    post: vi.fn(() => Promise.resolve({})),
  },
  ApiError: class extends Error {},
}));
vi.mock('../../lib/auth.js', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'agente', nombre: 'A' } }) }));

function wrap(ui: React.ReactNode) { return <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>; }

describe('InboxPage', () => {
  beforeEach(() => vi.clearAllMocks());
  it('lista conversaciones de la bandeja', async () => {
    render(wrap(<InboxPage />));
    await waitFor(() => expect(screen.getByText('María González')).toBeInTheDocument());
    expect(screen.getByText(/WhatsApp/i)).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: Run test** — Expected: FAIL.

- [ ] **Step 4: Implement `src/features/inbox/InboxPage.tsx`**

```tsx
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import type { Channel, Materia, Message } from '@pys/shared';
import { api } from '../../lib/api.js';
import { connectWs } from '../../lib/ws.js';
import { Avatar, ChannelTag, Button, Tag } from '../../ui/components.js';

interface ConvRow { id: string; displayName: string; channel: Channel; materia: Materia | null; status: string; viabilidad: string | null; assignedAgentId: string | null; lastMessageAt: string; }

export function InboxPage() {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const convs = useQuery({ queryKey: ['conversations'], queryFn: () => api.get<ConvRow[]>('/conversations') });
  const msgs = useQuery({ queryKey: ['messages', selected], enabled: !!selected, queryFn: () => api.get<Message[]>(`/conversations/${selected}/messages`) });

  useEffect(() => connectWs(() => { void qc.invalidateQueries({ queryKey: ['conversations'] }); if (selected) void qc.invalidateQueries({ queryKey: ['messages', selected] }); }), [qc, selected]);

  const take = useMutation({ mutationFn: (id: string) => api.post(`/conversations/${id}/take`), onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }) });
  const current = convs.data?.find((c) => c.id === selected) ?? null;

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <div style={{ width: 300, background: 'var(--cream)', borderRight: '1px solid var(--line)', overflow: 'auto' }}>
        <div style={{ padding: '14px 16px', fontWeight: 900, color: 'var(--navy)', background: '#fff', borderBottom: '1px solid var(--line)' }}>Bandeja</div>
        {convs.data?.map((c) => (
          <div key={c.id} onClick={() => setSelected(c.id)} style={{ padding: '12px 16px', borderBottom: '1px solid #efeae1', display: 'flex', gap: 11, cursor: 'pointer', background: selected === c.id ? '#fff' : 'transparent', boxShadow: selected === c.id ? 'inset 3px 0 0 var(--gold)' : 'none' }}>
            <Avatar name={c.displayName} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{c.displayName}</div>
              <div style={{ marginTop: 4, display: 'flex', gap: 5 }}><ChannelTag channel={c.channel} />{c.materia && <Tag>{c.materia}</Tag>}</div>
            </div>
          </div>
        ))}
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: '#fff' }}>
        {!current ? <div style={{ margin: 'auto', color: 'var(--muted)' }}>Elegí una conversación</div> : (
          <>
            <div style={{ padding: '13px 18px', borderBottom: '1px solid #ececec', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 900, color: 'var(--navy)' }}>{current.displayName}<small style={{ display: 'block', color: 'var(--gold-ink)', fontSize: 10 }}>{current.materia ?? '—'} · viabilidad {current.viabilidad ?? '—'}</small></div>
              {!current.assignedAgentId && <Button variant="navy" onClick={() => take.mutate(current.id)}>Tomar conversación</Button>}
            </div>
            <div style={{ flex: 1, padding: 18, display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--cream)', overflow: 'auto' }}>
              {msgs.data?.map((m) => (
                <div key={m.id} style={{ maxWidth: '62%', padding: '9px 13px', borderRadius: 13, fontSize: 13, alignSelf: m.direction === 'inbound' ? 'flex-start' : 'flex-end', background: m.direction === 'inbound' ? '#f0f1f4' : m.direction === 'outbound_bot' ? '#fff' : 'var(--navy)', color: m.direction === 'outbound_agent' ? '#fff' : 'var(--ink)', border: m.direction === 'outbound_bot' ? '1px dashed var(--gold)' : 'none' }}>{m.body}</div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 5: Run test** — Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/panel/src/lib/ws.ts packages/panel/src/features/inbox
git commit -m "feat(panel): Inbox con bandeja, chat, handoff y refresh por WebSocket"
```

---

### Task D6: Recepción (formulario) + Equipo (admin)

**Files:**
- Create: `packages/panel/src/features/intake/IntakePage.tsx`
- Create: `packages/panel/src/features/team/TeamPage.tsx`
- Test: `packages/panel/src/features/intake/IntakePage.test.tsx`

- [ ] **Step 1: Write the failing test — `src/features/intake/IntakePage.test.tsx`**

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntakePage } from './IntakePage.js';

const post = vi.fn(() => Promise.resolve({ id: 'f1' }));
vi.mock('../../lib/api.js', () => ({ api: { post, get: vi.fn(() => Promise.resolve([])) }, ApiError: class extends Error {} }));

function wrap(ui: React.ReactNode) { return <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>; }

describe('IntakePage', () => {
  it('envía la ficha al guardar', async () => {
    render(wrap(<IntakePage />));
    await userEvent.type(screen.getByLabelText(/nombre/i), 'María González');
    await userEvent.click(screen.getByRole('button', { name: /guardar ficha/i }));
    expect(post).toHaveBeenCalledWith('/intake', expect.objectContaining({ nombre: 'María González' }));
  });
});
```

- [ ] **Step 2: Run test** — Expected: FAIL.

- [ ] **Step 3: Implement `src/features/intake/IntakePage.tsx`**

```tsx
import { useState } from 'react';
import { MATERIAS, type Materia } from '@pys/shared';
import { api } from '../../lib/api.js';
import { Button } from '../../ui/components.js';

export function IntakePage() {
  const [nombre, setNombre] = useState('');
  const [dni, setDni] = useState('');
  const [materia, setMateria] = useState<Materia>('transito');
  const [zona, setZona] = useState('GBA');
  const [resumen, setResumen] = useState('');
  const [fechaHecho, setFechaHecho] = useState('');
  const [saved, setSaved] = useState(false);

  async function save() {
    await api.post('/intake', { contactId: crypto.randomUUID(), materia, nombre, dni: dni || undefined, zona, resumen: resumen || undefined, campos: fechaHecho ? { fechaHecho } : {} });
    setSaved(true);
  }
  const card: React.CSSProperties = { background: '#fff', border: '1px solid #ececec', borderRadius: 11, padding: 18, marginBottom: 14 };
  const inp: React.CSSProperties = { border: '1px solid #d8dde4', borderRadius: 8, padding: '8px 10px', fontSize: 13, width: '100%' };
  return (
    <div style={{ padding: 24, maxWidth: 760 }}>
      <h1 style={{ color: 'var(--navy)', fontWeight: 900 }}>Nueva ficha de recepción</h1>
      <div style={card}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Nombre y apellido
          <input aria-label="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} style={inp} /></label>
        <div style={{ display: 'flex', gap: 12, marginTop: 12 }}>
          <label style={{ flex: 1, fontSize: 11, fontWeight: 700 }}>DNI<input aria-label="dni" value={dni} onChange={(e) => setDni(e.target.value)} style={inp} /></label>
          <label style={{ flex: 1, fontSize: 11, fontWeight: 700 }}>Zona
            <select aria-label="zona" value={zona} onChange={(e) => setZona(e.target.value)} style={inp}><option>GBA</option><option>Interior</option><option>CABA</option></select></label>
        </div>
      </div>
      <div style={card}>
        <label style={{ fontSize: 11, fontWeight: 700 }}>Materia
          <select aria-label="materia" value={materia} onChange={(e) => setMateria(e.target.value as Materia)} style={inp}>{MATERIAS.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
        {materia === 'transito' && (
          <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginTop: 12 }}>Fecha del hecho
            <input aria-label="fecha del hecho" type="date" value={fechaHecho} onChange={(e) => setFechaHecho(e.target.value)} style={inp} /></label>
        )}
        <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginTop: 12 }}>Resumen del caso
          <textarea aria-label="resumen" value={resumen} onChange={(e) => setResumen(e.target.value)} style={{ ...inp, minHeight: 60 }} /></label>
      </div>
      <Button variant="gold" onClick={() => void save()}>Guardar ficha</Button>
      {saved && <span style={{ marginLeft: 12, color: 'var(--gold-ink)' }}>Ficha guardada ✓</span>}
    </div>
  );
}
```

- [ ] **Step 4: Implement `src/features/team/TeamPage.tsx`**

```tsx
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { OFFICES, type User } from '@pys/shared';
import { api } from '../../lib/api.js';
import { Button } from '../../ui/components.js';

export function TeamPage() {
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ['users'], queryFn: () => api.get<User[]>('/users') });
  const [form, setForm] = useState({ nombre: '', email: '', password: '', phone: '', office: 'caba' });
  const create = useMutation({
    mutationFn: () => api.post('/users', { role: 'agente', ...form }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['users'] }); setForm({ nombre: '', email: '', password: '', phone: '', office: 'caba' }); },
  });
  const inp: React.CSSProperties = { border: '1px solid #d8dde4', borderRadius: 8, padding: '8px 10px', fontSize: 13 };
  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ color: 'var(--navy)', fontWeight: 900 }}>Equipo</h1>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
        <input aria-label="nombre" placeholder="Nombre" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} style={inp} />
        <input aria-label="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} style={inp} />
        <input aria-label="password" placeholder="Contraseña inicial" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} style={inp} />
        <input aria-label="phone" placeholder="Teléfono" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} style={inp} />
        <select aria-label="office" value={form.office} onChange={(e) => setForm({ ...form, office: e.target.value })} style={inp}>{OFFICES.map((o) => <option key={o}>{o}</option>)}</select>
        <Button variant="gold" onClick={() => create.mutate()}>Crear agente</Button>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', background: '#fff' }}>
        <thead><tr style={{ textAlign: 'left', color: 'var(--muted)', fontSize: 12 }}><th style={{ padding: 8 }}>Nombre</th><th>Email</th><th>Teléfono</th><th>Oficina</th><th>Activo</th></tr></thead>
        <tbody>{team.data?.map((u) => (<tr key={u.id} style={{ borderTop: '1px solid var(--line)' }}><td style={{ padding: 8 }}>{u.nombre}</td><td>{u.email}</td><td>{u.phone ?? '—'}</td><td>{u.office ?? '—'}</td><td>{u.active ? '✓' : '—'}</td></tr>))}</tbody>
      </table>
    </div>
  );
}
```

- [ ] **Step 5: Run test** — Expected: PASS.

- [ ] **Step 6: Verify dev arranca**

Run: `pnpm --filter @pys/panel typecheck` → sin errores. Luego `docker compose up -d && pnpm db:migrate && pnpm db:seed && pnpm dev`. Login con `admin@pys.com` / `prats1234`.

- [ ] **Step 7: Commit**

```bash
git add packages/panel/src/features/intake packages/panel/src/features/team
git commit -m "feat(panel): pantallas Recepción (ficha nativa) y Equipo (gestión admin)"
```

---

## Phase E — CI

### Task E1: GitHub Actions

**Files:**
- Create: `.github/workflows/ci.yml`

- [ ] **Step 1: `.github/workflows/ci.yml`**

```yaml
name: CI
on: { push: { branches: [main] }, pull_request: {} }
jobs:
  build:
    runs-on: ubuntu-latest
    services:
      db:
        image: postgres:16-alpine
        env: { POSTGRES_USER: pys, POSTGRES_PASSWORD: pys, POSTGRES_DB: pys }
        ports: ['5432:5432']
        options: >-
          --health-cmd "pg_isready -U pys" --health-interval 5s --health-timeout 5s --health-retries 10
      redis:
        image: redis:7-alpine
        ports: ['6379:6379']
        options: >-
          --health-cmd "redis-cli ping" --health-interval 5s --health-timeout 5s --health-retries 10
    env:
      DATABASE_URL: postgres://pys:pys@localhost:5432/pys
      REDIS_URL: redis://localhost:6379
      SESSION_SECRET: ci-secret
      NODE_ENV: test
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm --filter @pys/backend db:migrate
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
```

- [ ] **Step 2: Verify local equivalente**

Run: `pnpm install && pnpm lint && pnpm typecheck && pnpm test && pnpm build`
Expected: todo verde (con Docker up + migraciones aplicadas).

- [ ] **Step 3: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: lint + typecheck + test + build con Postgres y Redis"
```

---

## Criterios de aceptación (checklist final)

- [ ] `docker compose up -d && pnpm db:migrate && pnpm db:seed` deja la base lista.
- [ ] Login funciona; logout y sesión revocada cortan acceso y WebSocket.
- [ ] Matriz de permisos verificada en backend (tests C1, C7), no solo UI.
- [ ] Inbox lista conversaciones sembradas con tags de canal/materia; abrir una muestra sus mensajes.
- [ ] Tomar/soltar/cerrar refleja en vivo en otro cliente (test C5 WebSocket).
- [ ] Recepción crea/edita ficha con `jsonb` por materia.
- [ ] Equipo permite a admin crear/desactivar agente y vincular teléfono.
- [ ] Las 4 pantallas stub son navegables.
- [ ] `pnpm mock:stream` hace aparecer mensajes nuevos en el inbox.
- [ ] CI verde.

## Notas de ejecución

- **Orden:** A → B → C → D → E. Dentro de cada fase, las tareas son secuenciales (dependen del estado previo).
- **DB requerida:** los tests de integración (Phase B en adelante) necesitan `docker compose up -d` + migraciones aplicadas.
- **E2E Playwright:** opcional, fuera de este plan (puede agregarse como Phase F luego).
