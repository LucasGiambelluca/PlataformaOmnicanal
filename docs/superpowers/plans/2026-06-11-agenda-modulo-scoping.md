# Módulo Agenda + nodo `agendarCita` — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agendamiento nativo — un nodo `agendarCita` en el builder ofrece turnos reales de la disponibilidad de los abogados, el lead elige uno, se crea la cita y la conversación pasa a `agendada`; un panel `/agenda` lista las citas con scoping admin/agente.

**Architecture:** Motor de slots puro (`scheduling/slots.ts`) sobre datos leídos por un port Drizzle; el nodo es un executor del flow-engine que emite la Action `bookSlot`; el processor hace el DB write. Rutas REST con scoping por rol (`req.user`). Panel `/agenda` con tabs Citas / Disponibilidad.

**Tech Stack:** Node 20, Fastify 4, Drizzle ORM, BullMQ, PostgreSQL, **luxon** (nuevo), React 18 + Vite, Vitest.

**Spec:** `docs/superpowers/specs/2026-06-11-agenda-modulo-scoping-design.md`

**Branch:** `feat-agenda-p3a` (ya creado). Stack local levantado (Docker pg+redis, backend, worker, panel). Para correr migraciones/tests la DB tiene que estar arriba (`docker compose up -d`).

---

## File Structure

**Backend (crear):**
- `packages/backend/src/scheduling/slots.ts` — `findSlots` puro + tipos `Slot`/`SchedulingData`/`FindSlotsInput`.
- `packages/backend/src/scheduling/drizzle-scheduling.ts` — `DrizzleSchedulingPort` (carga datos + llama al puro) + `loadSchedulingData`.
- `packages/backend/src/engine/flow/executors/agendar-cita.ts` — executor `agendarCitaExec`.
- `packages/backend/src/modules/appointments/routes.ts` — GET/cancel/complete con scoping.
- `packages/backend/src/modules/scheduling/routes.ts` — config de disponibilidad + materia-map con scoping.
- Tests: `scheduling-slots.test.ts`, `flow-agendar-cita.test.ts`, `appointments.routes.test.ts`, `scheduling.routes.test.ts`.

**Backend (modificar):**
- `packages/backend/src/db/schema.ts` — `appointments` (enum status + durationMin + canceledAt − googleEventId), `agentAvailability`, `materiaAbogado`, `users.slotDurationMin`.
- `packages/backend/src/engine/policy.ts` — Action `bookSlot`.
- `packages/backend/src/engine/processor.ts` — case `bookSlot`.
- `packages/backend/src/engine/flow/types.ts` — `SchedulingPort` en `ExecutorContext`.
- `packages/backend/src/engine/flow/engine.ts` — thread `scheduling` en `advance` + ExecutorContext.
- `packages/backend/src/engine/flow/flow-policy.ts` — recibe e inyecta `scheduling`.
- `packages/backend/src/engine/flow/bootstrap.ts` — registra `agendarCitaExec`.
- `packages/backend/src/workers/runtime.ts` — crea `DrizzleSchedulingPort` y lo pasa a `createFlowPolicy`.
- `packages/backend/src/app.ts` — registra los 2 módulos nuevos.
- `packages/backend/src/db/seed.ts` — seed availability + truncate list.
- `packages/backend/test/helpers/db.ts` — truncate list.

**Shared (modificar):**
- `packages/shared/src/flow.ts` — `'agendarCita'` en `NODE_TYPES`.
- `packages/shared/src/permissions.ts` — actions `agenda:view`, `agenda:manageOwn`.
- `packages/shared/src/types.ts` — DTOs `Appointment`, `AgentSchedule` (para el panel).

**Panel (crear):**
- `packages/panel/src/features/agenda/agendaApi.ts`, `schedulingApi.ts`.
- `packages/panel/src/features/agenda/AgendaPage.tsx` (tabs), `CitasTab.tsx`, `DisponibilidadTab.tsx`.

**Panel (modificar):**
- `packages/panel/src/features/flows/nodeCatalog.ts`, `NodeConfigPanel.tsx`.
- `packages/panel/src/app/router.tsx` — ruta `/agenda` → `AgendaPage`.

---

## Task 1: Deps + shared (NodeType, permisos, DTOs)

**Files:**
- Modify: `packages/backend/package.json` (dep luxon)
- Modify: `packages/shared/src/flow.ts:3-7`, `packages/shared/src/permissions.ts`, `packages/shared/src/types.ts`

- [ ] **Step 1: Instalar luxon**

Run:
```bash
pnpm -C packages/backend add luxon && pnpm -C packages/backend add -D @types/luxon
```
Expected: añade `luxon` y `@types/luxon` a package.json.

- [ ] **Step 2: Agregar `agendarCita` a NODE_TYPES**

En `packages/shared/src/flow.ts`, en el array `NODE_TYPES` agregar `'agendarCita'` al final de la línea de legales:
```ts
export const NODE_TYPES = [
  'start', 'message', 'question', 'condition', 'switch', 'keyword',
  'setMateria', 'setViabilidad', 'setFollowUp', 'setState', 'handoff', 'close', 'agendarCita',
  'aiAgent', 'aiOrchestrator',
] as const;
```
Y al final del archivo agregar la interfaz de data del nodo:
```ts
export interface AgendarCitaData { daysAhead: number; slotsToOffer: number }
```

- [ ] **Step 3: Agregar permisos de agenda**

En `packages/shared/src/permissions.ts`, agregar las 2 actions a `ACTIONS` y a `AGENT_ALLOWED`:
```ts
export const ACTIONS = [
  'inbox:view', 'conversation:take', 'conversation:respond', 'conversation:close',
  'conversation:reassign', 'intake:write', 'metrics:own', 'metrics:global',
  'users:manage', 'users:linkPhone', 'config:global',
  'agenda:view', 'agenda:manageOwn',
] as const;
```
```ts
const AGENT_ALLOWED: ReadonlySet<Action> = new Set<Action>([
  'inbox:view', 'conversation:take', 'conversation:respond', 'conversation:close',
  'intake:write', 'metrics:own',
  'agenda:view', 'agenda:manageOwn',
]);
```

- [ ] **Step 4: Agregar DTOs para el panel**

En `packages/shared/src/types.ts`, al final agregar:
```ts
export interface Appointment {
  id: string;
  conversationId: string | null;
  contactId: string;
  contactName: string;
  agentId: string | null;
  agentNombre: string | null;
  office: Office;
  scheduledAt: string;   // ISO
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
```
Verificá que `Office` y `Materia` estén importados arriba en types.ts; si no, agregá al import existente de `./enums.js`: `Office`, `Materia`.

- [ ] **Step 5: Typecheck shared + commit**

Run: `pnpm -C packages/shared build && pnpm -C packages/backend typecheck`
Expected: sin errores (NodeType nuevo todavía sin executor da error sólo si algo lo referencia; aún no).
```bash
git add packages/shared packages/backend/package.json
git commit -m "feat(agenda): NodeType agendarCita, permisos agenda, DTOs y dep luxon"
```

---

## Task 2: Schema + migración

**Files:**
- Modify: `packages/backend/src/db/schema.ts:120-130` (appointments) + nuevas tablas + `users.slotDurationMin`
- Create: migración SQL en `packages/backend/drizzle/`

- [ ] **Step 1: Editar schema — enums, appointments, tablas nuevas, columna users**

En `packages/backend/src/db/schema.ts`:

(a) Agregar el enum de estado de cita junto a los otros `pgEnum` (después de `handoffActionEnum`):
```ts
export const apptStatusEnum = pgEnum('appt_status', ['pendiente', 'confirmada', 'cancelada', 'realizada', 'no_show']);
```

(b) En la tabla `users`, agregar la columna antes del cierre `}, (t) => ...`:
```ts
  slotDurationMin: integer('slot_duration_min').notNull().default(30),
```

(c) Reemplazar la tabla `appointments` entera por:
```ts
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
```

(d) Después de `appointments`, agregar las 2 tablas:
```ts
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
```

- [ ] **Step 2: Generar la migración**

Run: `pnpm -C packages/backend run db:generate`
Expected: crea `packages/backend/drizzle/0006_*.sql`. Abrir ese archivo.

- [ ] **Step 3: Arreglar la conversión de `status` a enum (USING)**

drizzle-kit genera el cambio de `status` de text→enum como `ALTER COLUMN ... SET DATA TYPE appt_status` SIN cláusula `USING`, que Postgres rechaza. Editar la línea del `ALTER ... status ... SET DATA TYPE appt_status` en el SQL generado para que sea:
```sql
ALTER TABLE "appointments" ALTER COLUMN "status" SET DATA TYPE appt_status USING "status"::appt_status;
```
(Si el `default 'pendiente'` da problema en el orden, mover el `DROP DEFAULT` antes del cambio de tipo y `SET DEFAULT 'pendiente'` después; drizzle suele ordenarlo bien. Como `appointments` está vacía en dev, el cast nunca falla.)

- [ ] **Step 4: Aplicar la migración**

Run: `pnpm -C packages/backend run db:migrate`
Expected: `migrations applied`, sin error de Postgres.

- [ ] **Step 5: Verificar el schema en DB**

Run:
```bash
docker exec plataformapratsysimon-db-1 psql -U pys -d pys -c "\d appointments" -c "\d agent_availability" -c "\d materia_abogado"
```
Expected: `appointments.status` tipo `appt_status`, `durationMin`, `canceled_at`; existen `agent_availability` y `materia_abogado`.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/db/schema.ts packages/backend/drizzle
git commit -m "feat(agenda): schema appointments(enum)+availability+materia_abogado+slotDuration"
```

---

## Task 3: Motor de slots puro (`scheduling/slots.ts`)

**Files:**
- Create: `packages/backend/src/scheduling/slots.ts`
- Test: `packages/backend/test/scheduling-slots.test.ts`

- [ ] **Step 1: Escribir el test que falla**

`packages/backend/test/scheduling-slots.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { findSlots, type SchedulingData } from '../src/scheduling/slots.js';

// Lunes 2026-06-15 12:00 ART como "ahora" para tests deterministas.
const NOW = new Date('2026-06-15T15:00:00.000Z'); // 12:00 ART (UTC-3)

function baseData(over: Partial<SchedulingData> = {}): SchedulingData {
  return {
    agents: [{ id: 'a1', nombre: 'Ana', office: 'caba', slotDurationMin: 60 }],
    availability: [{ agentId: 'a1', weekday: 1, startMin: 540, endMin: 720 }], // Lun 09:00-12:00
    materiaMap: [],
    takenAppointments: [],
    ...over,
  };
}

describe('findSlots', () => {
  it('genera slots de la franja menos el pasado (mismo día)', () => {
    // Lun 09:00-12:00, slot 60min, ahora 12:00 → todos los slots del lunes ya pasaron;
    // el próximo lunes (22) sí tiene 09,10,11.
    const slots = findSlots({ materia: null, daysAhead: 8, limit: 10 }, baseData(), NOW);
    const lun22 = slots.filter((s) => s.scheduledAt.startsWith('2026-06-22'));
    expect(lun22.length).toBe(3); // 09,10,11 ART
    expect(slots.every((s) => new Date(s.scheduledAt) > NOW)).toBe(true);
  });

  it('respeta slotDurationMin', () => {
    const slots = findSlots({ materia: null, daysAhead: 8, limit: 10 },
      baseData({ agents: [{ id: 'a1', nombre: 'Ana', office: 'caba', slotDurationMin: 30 }] }), NOW);
    const lun22 = slots.filter((s) => s.scheduledAt.startsWith('2026-06-22'));
    expect(lun22.length).toBe(6); // 09:00,09:30,...,11:30
  });

  it('descarta slots ocupados (solape)', () => {
    const taken = [{ agentId: 'a1', scheduledAt: '2026-06-22T13:00:00.000Z', durationMin: 60 }]; // 10:00 ART
    const slots = findSlots({ materia: null, daysAhead: 8, limit: 10 }, baseData({ takenAppointments: taken }), NOW);
    const lun22 = slots.filter((s) => s.scheduledAt.startsWith('2026-06-22'));
    expect(lun22.length).toBe(2); // 09 y 11 (10 ocupado)
  });

  it('filtra abogados por materia (mapeo); sin mapeo = todos', () => {
    const data = baseData({
      agents: [
        { id: 'a1', nombre: 'Ana', office: 'caba', slotDurationMin: 60 },
        { id: 'a2', nombre: 'Beto', office: 'quilmes', slotDurationMin: 60 },
      ],
      availability: [
        { agentId: 'a1', weekday: 1, startMin: 540, endMin: 600 },
        { agentId: 'a2', weekday: 1, startMin: 540, endMin: 600 },
      ],
      materiaMap: [{ materia: 'transito', agentId: 'a2' }],
    });
    const conMateria = findSlots({ materia: 'transito', daysAhead: 8, limit: 10 }, data, NOW);
    expect(conMateria.every((s) => s.agentId === 'a2')).toBe(true);
    const sinMapeo = findSlots({ materia: 'jubilaciones', daysAhead: 8, limit: 10 }, data, NOW);
    expect(new Set(sinMapeo.map((s) => s.agentId))).toEqual(new Set(['a1', 'a2']));
  });

  it('ordena por fecha y limita', () => {
    const slots = findSlots({ materia: null, daysAhead: 30, limit: 2 }, baseData(), NOW);
    expect(slots.length).toBe(2);
    expect(new Date(slots[0]!.scheduledAt) <= new Date(slots[1]!.scheduledAt)).toBe(true);
  });
});
```

- [ ] **Step 2: Correr el test (debe fallar)**

Run: `pnpm -C packages/backend exec vitest run test/scheduling-slots.test.ts`
Expected: FAIL — `Cannot find module '../src/scheduling/slots.js'`.

- [ ] **Step 3: Implementar `slots.ts`**

`packages/backend/src/scheduling/slots.ts`:
```ts
import { DateTime } from 'luxon';
import type { Materia, Office } from '@pys/shared';

const TZ = 'America/Argentina/Buenos_Aires';

export interface Slot { agentId: string; agentNombre: string; office: Office; scheduledAt: string /* ISO UTC */ }
export interface FindSlotsInput { materia: Materia | null; daysAhead?: number; limit?: number }

export interface SchedulingAgent { id: string; nombre: string; office: Office; slotDurationMin: number }
export interface SchedulingData {
  agents: SchedulingAgent[];
  availability: { agentId: string; weekday: number; startMin: number; endMin: number }[];
  materiaMap: { materia: Materia; agentId: string }[];
  takenAppointments: { agentId: string | null; scheduledAt: string; durationMin: number }[];
}

/** Slots libres ordenados por fecha. Función pura: `now` se inyecta para tests. */
export function findSlots(input: FindSlotsInput, data: SchedulingData, now: Date = new Date()): Slot[] {
  const daysAhead = input.daysAhead ?? 14;
  const limit = input.limit ?? 5;

  // 1. Abogados elegibles
  const mapped = data.materiaMap.filter((m) => m.materia === input.materia).map((m) => m.agentId);
  const eligible = input.materia && mapped.length
    ? data.agents.filter((a) => mapped.includes(a.id))
    : data.agents;

  const nowDt = DateTime.fromJSDate(now, { zone: TZ });
  const taken = data.takenAppointments.map((t) => ({
    agentId: t.agentId, start: DateTime.fromISO(t.scheduledAt), end: DateTime.fromISO(t.scheduledAt).plus({ minutes: t.durationMin }),
  }));

  const out: Slot[] = [];
  for (const agent of eligible) {
    const avail = data.availability.filter((v) => v.agentId === agent.id);
    for (let d = 0; d < daysAhead; d++) {
      const day = nowDt.startOf('day').plus({ days: d });
      const weekday = day.weekday % 7; // luxon: 1=Lun..7=Dom → 0=Dom..6=Sáb
      for (const v of avail.filter((x) => x.weekday === weekday)) {
        for (let m = v.startMin; m + agent.slotDurationMin <= v.endMin; m += agent.slotDurationMin) {
          const start = day.plus({ minutes: m });
          if (start <= nowDt) continue;
          const end = start.plus({ minutes: agent.slotDurationMin });
          const overlap = taken.some((t) => t.agentId === agent.id && t.start < end && start < t.end);
          if (overlap) continue;
          out.push({ agentId: agent.id, agentNombre: agent.nombre, office: agent.office, scheduledAt: start.toUTC().toISO()! });
        }
      }
    }
  }
  out.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  return out.slice(0, limit);
}
```

- [ ] **Step 4: Correr el test (debe pasar)**

Run: `pnpm -C packages/backend exec vitest run test/scheduling-slots.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/scheduling/slots.ts packages/backend/test/scheduling-slots.test.ts
git commit -m "feat(agenda): motor de slots puro con luxon + tests"
```

---

## Task 4: Port Drizzle de scheduling (`drizzle-scheduling.ts`)

**Files:**
- Create: `packages/backend/src/scheduling/drizzle-scheduling.ts`

- [ ] **Step 1: Implementar el loader + port**

`packages/backend/src/scheduling/drizzle-scheduling.ts`:
```ts
import { and, eq, gte, ne } from 'drizzle-orm';
import { db } from '../db/client.js';
import { users, agentAvailability, materiaAbogado, appointments } from '../db/schema.js';
import { findSlots, type FindSlotsInput, type Slot, type SchedulingData } from './slots.js';
import type { Office, Materia } from '@pys/shared';

export async function loadSchedulingData(now: Date = new Date()): Promise<SchedulingData> {
  const agentRows = await db.select().from(users).where(and(eq(users.role, 'agente'), eq(users.active, true)));
  const avail = await db.select().from(agentAvailability);
  const map = await db.select().from(materiaAbogado);
  const taken = await db.select().from(appointments)
    .where(and(gte(appointments.scheduledAt, now), ne(appointments.status, 'cancelada')));
  return {
    agents: agentRows.map((a) => ({ id: a.id, nombre: a.nombre, office: (a.office ?? 'caba') as Office, slotDurationMin: a.slotDurationMin })),
    availability: avail.map((v) => ({ agentId: v.agentId, weekday: v.weekday, startMin: v.startMin, endMin: v.endMin })),
    materiaMap: map.map((m) => ({ materia: m.materia as Materia, agentId: m.agentId })),
    takenAppointments: taken.map((t) => ({ agentId: t.agentId, scheduledAt: t.scheduledAt.toISOString(), durationMin: t.durationMin })),
  };
}

/** SchedulingPort de producción: carga datos y delega al motor puro. */
export class DrizzleSchedulingPort {
  async findSlots(input: FindSlotsInput): Promise<Slot[]> {
    const now = new Date();
    const data = await loadSchedulingData(now);
    return findSlots(input, data, now);
  }
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm -C packages/backend typecheck`
Expected: sin errores.

- [ ] **Step 3: Commit**

```bash
git add packages/backend/src/scheduling/drizzle-scheduling.ts
git commit -m "feat(agenda): port Drizzle de scheduling (loader + findSlots)"
```

---

## Task 5: Action `bookSlot` + processor

**Files:**
- Modify: `packages/backend/src/engine/policy.ts`
- Modify: `packages/backend/src/engine/processor.ts`
- Test: `packages/backend/test/processor.test.ts` (agregar casos)

- [ ] **Step 1: Agregar la Action al union**

En `packages/backend/src/engine/policy.ts`, importar `Office` y agregar el miembro al union `Action`:
```ts
import type { Conversation, Message, ConvState, Materia, Viabilidad, FollowUp, Office } from '@pys/shared';
```
```ts
  | { kind: 'handoff'; reason: string }
  | { kind: 'bookSlot'; agentId: string | null; office: Office; scheduledAt: string; durationMin: number }
  | { kind: 'close' };
```

- [ ] **Step 2: Escribir el test del processor (debe fallar)**

En `packages/backend/test/processor.test.ts`, agregar dentro del `describe` existente (mirá los imports del archivo; reusa el patrón de seteo de conversación que ya tiene). Test nuevo:
```ts
it('bookSlot inserta appointment y pasa la conversación a agendada', async () => {
  const { convId, contactId } = await seedBotConversation(); // helper ya usado en el archivo
  const slotIso = '2026-06-22T13:00:00.000Z';
  const policy = { decide: async () => ({ actions: [
    { kind: 'bookSlot', agentId: null, office: 'caba', scheduledAt: slotIso, durationMin: 30 },
  ] }) };
  await step(convId, policy as never);
  const appts = await db.select().from(appointments).where(eq(appointments.contactId, contactId));
  expect(appts.length).toBe(1);
  expect(appts[0]!.scheduledAt.toISOString()).toBe(slotIso);
  const [c] = await db.select().from(conversations).where(eq(conversations.id, convId));
  expect(c!.status).toBe('agendada');
});
```
> Nota: si `processor.test.ts` no tiene un helper `seedBotConversation`, crearlo arriba del describe replicando cómo el archivo inserta contact+channelIdentity+conversation(status 'bot')+un inbound nuevo. Importar `appointments` de schema y `eq` de drizzle-orm si faltan.

- [ ] **Step 3: Correr (debe fallar)**

Run: `pnpm -C packages/backend exec vitest run test/processor.test.ts -t bookSlot`
Expected: FAIL — `status` queda 'bot' / no inserta (no existe el case).

- [ ] **Step 4: Implementar el case en el processor**

En `packages/backend/src/engine/processor.ts`:
(a) Agregar imports: `appointments` al import de schema, y `ne` a drizzle-orm:
```ts
import { and, asc, eq, gt, ne } from 'drizzle-orm';
import { conversations, messages, channelIdentities, appointments } from '../db/schema.js';
```
(b) En el `switch (a.kind)`, antes de `case 'close'`, agregar:
```ts
case 'bookSlot': {
  if (a.agentId) {
    const clash = await db.select().from(appointments).where(and(
      eq(appointments.agentId, a.agentId),
      eq(appointments.scheduledAt, new Date(a.scheduledAt)),
      ne(appointments.status, 'cancelada'),
    ));
    if (clash.length) break; // slot tomado; no inserta, se re-ofrece en el próximo turno
  }
  await db.insert(appointments).values({
    conversationId: convId, contactId: conv.contactId, agentId: a.agentId,
    office: a.office, scheduledAt: new Date(a.scheduledAt), durationMin: a.durationMin, status: 'pendiente',
  });
  patch.status = 'agendada';
  if (a.agentId) patch.assignedAgentId = a.agentId;
  break;
}
```
> `'agendada'` ya es un valor válido de `CONV_STATUS` (no pasa por `canTransition`, es status no state).

- [ ] **Step 5: Correr (debe pasar)**

Run: `pnpm -C packages/backend exec vitest run test/processor.test.ts -t bookSlot`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/engine/policy.ts packages/backend/src/engine/processor.ts packages/backend/test/processor.test.ts
git commit -m "feat(agenda): Action bookSlot + processor inserta cita y agenda la conversación"
```

---

## Task 6: SchedulingPort en el flow-engine

**Files:**
- Modify: `packages/backend/src/engine/flow/types.ts`
- Modify: `packages/backend/src/engine/flow/engine.ts`
- Modify: `packages/backend/src/engine/flow/flow-policy.ts`
- Modify: `packages/backend/src/workers/runtime.ts`

- [ ] **Step 1: Agregar el port a types.ts**

En `packages/backend/src/engine/flow/types.ts`, importar los tipos y extender `ExecutorContext`:
```ts
import type { FindSlotsInput, Slot } from '../../scheduling/slots.js';
```
```ts
export interface SchedulingPort { findSlots(input: FindSlotsInput): Promise<Slot[]> }

export interface ExecutorContext {
  context: Record<string, unknown>;
  input: string;
  conversation: Conversation;
  aiClient?: AiClient;
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient;
  scheduling?: SchedulingPort;
  resuming: boolean;
}
```

- [ ] **Step 2: Thread `scheduling` en `advance`**

En `packages/backend/src/engine/flow/engine.ts`:
(a) Importar el tipo:
```ts
import type { ExecutionState, SchedulingPort } from './types.js';
```
(b) Agregar el parámetro a `advance` (después de `aiClientFactory`):
```ts
export async function advance(
  flow: FlowDefinition,
  state: ExecutionState,
  input: string,
  conversation: Conversation,
  aiClient?: AiClient,
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient,
  scheduling?: SchedulingPort,
): Promise<{ actions: Action[]; status: ExecutionState['status'] }> {
```
(c) Pasarlo al ExecutorContext en la llamada a `run`:
```ts
    const res = await getExecutor(node.type).run(node, { context, input, conversation, aiClient, aiClientFactory, scheduling, resuming });
```

- [ ] **Step 3: Inyectar en flow-policy**

En `packages/backend/src/engine/flow/flow-policy.ts`:
(a) Importar:
```ts
import type { SchedulingPort } from './types.js';
```
(b) Agregar parámetro a `createFlowPolicy` y pasarlo a `advance`:
```ts
export function createFlowPolicy(
  dataSource: FlowDataSource,
  aiClient?: AiClient,
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient,
  scheduling?: SchedulingPort,
): Policy {
```
```ts
        const { actions } = await advance(flow, state, input, ctx.conversation, aiClient, aiClientFactory, scheduling);
```

- [ ] **Step 4: Wire en el worker**

En `packages/backend/src/workers/runtime.ts`:
(a) Importar:
```ts
import { DrizzleSchedulingPort } from '../scheduling/drizzle-scheduling.js';
```
(b) En `selectPolicy`, pasar el port:
```ts
    return createFlowPolicy(new DrizzleFlowDataSource(), aiClient, createOpenAiClientWith, new DrizzleSchedulingPort());
```

- [ ] **Step 5: Typecheck + suite de flow (no romper nada)**

Run: `pnpm -C packages/backend typecheck && pnpm -C packages/backend exec vitest run test/flow-engine.test.ts test/flow-policy.test.ts`
Expected: typecheck limpio; tests verdes (los params nuevos son opcionales, no rompen llamadas existentes).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/engine/flow/types.ts packages/backend/src/engine/flow/engine.ts packages/backend/src/engine/flow/flow-policy.ts packages/backend/src/workers/runtime.ts
git commit -m "feat(agenda): SchedulingPort inyectado a través del flow-engine"
```

---

## Task 7: Executor `agendarCita`

**Files:**
- Create: `packages/backend/src/engine/flow/executors/agendar-cita.ts`
- Modify: `packages/backend/src/engine/flow/bootstrap.ts`
- Test: `packages/backend/test/flow-agendar-cita.test.ts`

- [ ] **Step 1: Escribir el test (debe fallar)**

`packages/backend/test/flow-agendar-cita.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { agendarCitaExec } from '../src/engine/flow/executors/agendar-cita.js';
import type { ExecutorContext, SchedulingPort } from '../src/engine/flow/types.js';
import type { Slot } from '../src/scheduling/slots.js';

const conv = { id: 'c1', materia: 'transito', state: 'calificando' } as unknown as Conversation;
function node(data: Record<string, unknown> = { daysAhead: 14, slotsToOffer: 5 }): FlowNode {
  return { id: 'n', type: 'agendarCita' as FlowNode['type'], data, position: { x: 0, y: 0 } };
}
const SLOTS: Slot[] = [
  { agentId: 'a1', agentNombre: 'Ana', office: 'caba', scheduledAt: '2026-06-22T13:00:00.000Z' },
  { agentId: 'a2', agentNombre: 'Beto', office: 'quilmes', scheduledAt: '2026-06-22T14:00:00.000Z' },
];
function ctx(over: Partial<ExecutorContext>): ExecutorContext {
  return { context: {}, input: '', conversation: conv, resuming: false,
    scheduling: { findSlots: async () => SLOTS } as SchedulingPort, ...over };
}

describe('agendarCitaExec', () => {
  it('1ª visita con slots → reply numerado + offeredSlots + waitForInput', async () => {
    const r = await agendarCitaExec.run(node(), ctx({}));
    expect(r.waitForInput).toBe(true);
    expect(r.context!.offeredSlots).toEqual(SLOTS);
    expect((r.actions![0] as { kind: string; text: string }).text).toMatch(/1[).]/);
  });

  it('sin slots → reply + handoff + end', async () => {
    const r = await agendarCitaExec.run(node(), ctx({ scheduling: { findSlots: async () => [] } as SchedulingPort }));
    expect(r.end).toBe(true);
    expect(r.actions!.some((a) => a.kind === 'handoff')).toBe(true);
  });

  it('resume válido ("2") → Action bookSlot con el slot elegido + reply', async () => {
    const r = await agendarCitaExec.run(node(), ctx({ resuming: true, input: '2', context: { offeredSlots: SLOTS } }));
    const book = r.actions!.find((a) => a.kind === 'bookSlot') as { kind: string; agentId: string; scheduledAt: string };
    expect(book.agentId).toBe('a2');
    expect(book.scheduledAt).toBe('2026-06-22T14:00:00.000Z');
    expect(r.waitForInput).toBeFalsy();
  });

  it('resume inválido → re-pregunta y conserva la oferta', async () => {
    const r = await agendarCitaExec.run(node(), ctx({ resuming: true, input: 'mañana', context: { offeredSlots: SLOTS } }));
    expect(r.waitForInput).toBe(true);
    expect(r.actions!.every((a) => a.kind === 'reply')).toBe(true);
  });
});
```

- [ ] **Step 2: Correr (debe fallar)**

Run: `pnpm -C packages/backend exec vitest run test/flow-agendar-cita.test.ts`
Expected: FAIL — módulo no existe.

- [ ] **Step 3: Implementar el executor**

`packages/backend/src/engine/flow/executors/agendar-cita.ts`:
```ts
import { DateTime } from 'luxon';
import type { NodeExecutor, ExecutorContext } from '../types.js';
import type { Slot } from '../../../scheduling/slots.js';
import type { Action } from '../../policy.js';

const TZ = 'America/Argentina/Buenos_Aires';
const OFFICE_LABEL: Record<string, string> = { caba: 'CABA', quilmes: 'Quilmes', haedo: 'Haedo', videollamada: 'Videollamada' };

function fmt(slot: Slot): string {
  const dt = DateTime.fromISO(slot.scheduledAt).setZone(TZ).setLocale('es');
  const fecha = dt.toFormat("cccc d 'de' LLLL HH:mm'hs'");
  return `${fecha} — ${slot.agentNombre} (${OFFICE_LABEL[slot.office] ?? slot.office})`;
}

export const agendarCitaExec: NodeExecutor = {
  type: 'agendarCita',
  async run(node, ctx: ExecutorContext) {
    if (!ctx.scheduling) {
      return { actions: [{ kind: 'reply', text: 'No puedo agendar en este momento, te contacta un asesor.' }, { kind: 'handoff', reason: 'scheduling_port_missing' }], end: true };
    }

    if (!ctx.resuming) {
      const daysAhead = Number(node.data.daysAhead ?? 14);
      const limit = Number(node.data.slotsToOffer ?? 5);
      const materia = (ctx.conversation.materia ?? null) as Parameters<NonNullable<ExecutorContext['scheduling']>['findSlots']>[0]['materia'];
      const slots = await ctx.scheduling.findSlots({ materia, daysAhead, limit });
      if (slots.length === 0) {
        return { actions: [{ kind: 'reply', text: 'No tengo turnos disponibles ahora, te contacta un asesor.' }, { kind: 'handoff', reason: 'sin_slots' }], end: true };
      }
      const lines = slots.map((s, i) => `${i + 1}) ${fmt(s)}`).join('\n');
      return {
        actions: [{ kind: 'reply', text: `Estos son los próximos turnos disponibles:\n${lines}\n\nRespondé con el número del turno que preferís.` }],
        context: { offeredSlots: slots },
        waitForInput: true,
      };
    }

    // Resume: parsear el número contra la oferta
    const offered = (ctx.context.offeredSlots as Slot[] | undefined) ?? [];
    const n = parseInt(ctx.input.trim(), 10);
    if (!Number.isInteger(n) || n < 1 || n > offered.length) {
      return { actions: [{ kind: 'reply', text: 'No te entendí. Respondé con el número del turno (por ejemplo, 1).' }], waitForInput: true };
    }
    const chosen = offered[n - 1]!;
    const book: Action = { kind: 'bookSlot', agentId: chosen.agentId, office: chosen.office, scheduledAt: chosen.scheduledAt, durationMin: 30 };
    const confirmText = `¡Listo! Te agendé para ${fmt(chosen)}. Te esperamos.`;
    return { actions: [book, { kind: 'reply', text: confirmText }] };
  },
};
```
> `durationMin: 30` fijo en el MVP (el slot ya se generó con la duración del abogado; el dato exacto no se propaga en el Slot, y 30 es el default del estudio). Si más adelante se quiere el real, agregar `durationMin` al tipo `Slot`.

- [ ] **Step 4: Registrar en bootstrap**

En `packages/backend/src/engine/flow/bootstrap.ts`:
```ts
import { agendarCitaExec } from './executors/agendar-cita.js';
```
y agregarlo al array de `register`:
```ts
  [startExec, messageExec, questionExec, conditionExec, switchExec, keywordExec,
   setMateriaExec, setViabilidadExec, setFollowUpExec, setStateExec, handoffExec, closeExec, agendarCitaExec,
   aiAgentExec, aiOrchestratorExec].forEach(register);
```

- [ ] **Step 5: Correr (debe pasar)**

Run: `pnpm -C packages/backend exec vitest run test/flow-agendar-cita.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/engine/flow/executors/agendar-cita.ts packages/backend/src/engine/flow/bootstrap.ts packages/backend/test/flow-agendar-cita.test.ts
git commit -m "feat(agenda): executor agendarCita (oferta/resume/sin-slots) + registro"
```

---

## Task 8: Rutas `appointments` con scoping

**Files:**
- Create: `packages/backend/src/modules/appointments/routes.ts`
- Test: `packages/backend/test/appointments.routes.test.ts`

- [ ] **Step 1: Escribir el test (debe fallar)**

`packages/backend/test/appointments.routes.test.ts`:
```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, contacts, appointments } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function login(email: string, role: 'admin' | 'agente') {
  const [u] = await db.insert(users).values({ role, nombre: email, email, passwordHash: await hashPassword('x') }).returning();
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  return { sid: r.cookies.find((c) => c.name === 'pys_sid')!.value, id: u!.id };
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('appointments routes (scoping)', () => {
  it('agente ve solo sus citas; admin ve todas', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const beto = await login('beto@pys.com', 'agente');
    const admin = await login('admin@pys.com', 'admin');
    const [c] = await db.insert(contacts).values({ displayName: 'Lead' }).returning();
    await db.insert(appointments).values([
      { contactId: c!.id, agentId: ana.id, office: 'caba', scheduledAt: new Date('2026-07-01T13:00:00Z'), durationMin: 30, status: 'pendiente' },
      { contactId: c!.id, agentId: beto.id, office: 'quilmes', scheduledAt: new Date('2026-07-01T14:00:00Z'), durationMin: 30, status: 'pendiente' },
    ]);
    const rAna = await app.inject({ method: 'GET', url: '/appointments', cookies: { pys_sid: ana.sid } });
    expect(rAna.json().length).toBe(1);
    expect(rAna.json()[0].agentId).toBe(ana.id);
    const rAdmin = await app.inject({ method: 'GET', url: '/appointments', cookies: { pys_sid: admin.sid } });
    expect(rAdmin.json().length).toBe(2);
  });

  it('agente no puede cancelar cita ajena (403); sí la propia', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const beto = await login('beto@pys.com', 'agente');
    const [c] = await db.insert(contacts).values({ displayName: 'Lead' }).returning();
    const [appt] = await db.insert(appointments).values({ contactId: c!.id, agentId: beto.id, office: 'caba', scheduledAt: new Date('2026-07-01T13:00:00Z'), durationMin: 30, status: 'pendiente' }).returning();
    const forbidden = await app.inject({ method: 'POST', url: `/appointments/${appt!.id}/cancel`, cookies: { pys_sid: ana.sid } });
    expect(forbidden.statusCode).toBe(403);
    const own = await app.inject({ method: 'POST', url: `/appointments/${appt!.id}/cancel`, cookies: { pys_sid: beto.sid } });
    expect(own.statusCode).toBe(200);
    const [after] = await db.select().from(appointments).where((await import('drizzle-orm')).eq(appointments.id, appt!.id));
    expect(after!.status).toBe('cancelada');
  });
});
```

- [ ] **Step 2: Correr (debe fallar)**

Run: `pnpm -C packages/backend exec vitest run test/appointments.routes.test.ts`
Expected: FAIL — 404 (ruta no registrada).

- [ ] **Step 3: Implementar las rutas**

`packages/backend/src/modules/appointments/routes.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte } from 'drizzle-orm';
import { requireCan } from '../../core/auth/middleware.js';
import { NotFound, Forbidden } from '../../core/errors.js';
import { db } from '../../db/client.js';
import { appointments, contacts, users } from '../../db/schema.js';

export async function appointmentsRoutes(app: FastifyInstance) {
  app.get('/appointments', async (req) => {
    const u = requireCan(req, 'agenda:view');
    const q = req.query as { agentId?: string; from?: string };
    const filters = [];
    if (u.role === 'admin') {
      if (q.agentId) filters.push(eq(appointments.agentId, q.agentId));
    } else {
      filters.push(eq(appointments.agentId, u.id)); // agente: forzado a lo propio
    }
    if (q.from) filters.push(gte(appointments.scheduledAt, new Date(q.from)));
    const rows = await db.select({
      id: appointments.id, conversationId: appointments.conversationId, contactId: appointments.contactId,
      contactName: contacts.displayName, agentId: appointments.agentId, agentNombre: users.nombre,
      office: appointments.office, scheduledAt: appointments.scheduledAt, durationMin: appointments.durationMin, status: appointments.status,
    }).from(appointments)
      .leftJoin(contacts, eq(contacts.id, appointments.contactId))
      .leftJoin(users, eq(users.id, appointments.agentId))
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(asc(appointments.scheduledAt));
    return rows.map((r) => ({ ...r, scheduledAt: r.scheduledAt.toISOString() }));
  });

  app.post('/appointments/:id/cancel', async (req) => setStatus(req, 'cancelada'));
  app.post('/appointments/:id/complete', async (req) => setStatus(req, 'realizada'));
}

async function setStatus(req: Parameters<Parameters<FastifyInstance['post']>[1]>[0], status: 'cancelada' | 'realizada') {
  const u = requireCan(req, 'agenda:manageOwn');
  const { id } = req.params as { id: string };
  const [appt] = await db.select().from(appointments).where(eq(appointments.id, id));
  if (!appt) throw NotFound('cita no encontrada');
  if (u.role !== 'admin' && appt.agentId !== u.id) throw Forbidden();
  await db.update(appointments)
    .set({ status, ...(status === 'cancelada' ? { canceledAt: new Date() } : {}) })
    .where(eq(appointments.id, id));
  return { ok: true, status };
}
```
> Si `core/errors.js` no exporta `NotFound`, usá el patrón existente (mirá `BadRequest`/`Forbidden` en ese archivo y agregá `NotFound` igual, o reemplazá por `BadRequest('cita no encontrada')`).

- [ ] **Step 4: Registrar en app.ts**

En `packages/backend/src/app.ts`, importar y registrar:
```ts
import { appointmentsRoutes } from './modules/appointments/routes.js';
```
```ts
  await app.register(appointmentsRoutes);
```

- [ ] **Step 5: Correr (debe pasar)**

Run: `pnpm -C packages/backend exec vitest run test/appointments.routes.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/appointments packages/backend/src/app.ts packages/backend/test/appointments.routes.test.ts
git commit -m "feat(agenda): rutas /appointments con scoping admin/agente"
```

---

## Task 9: Rutas `scheduling` (disponibilidad + materia-map) con scoping

**Files:**
- Create: `packages/backend/src/modules/scheduling/routes.ts`
- Test: `packages/backend/test/scheduling.routes.test.ts`

- [ ] **Step 1: Escribir el test (debe fallar)**

`packages/backend/test/scheduling.routes.test.ts`:
```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { users, agentAvailability, materiaAbogado } from '../src/db/schema.js';
import { hashPassword } from '../src/core/auth/password.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';

let app: FastifyInstance;
async function login(email: string, role: 'admin' | 'agente') {
  const [u] = await db.insert(users).values({ role, nombre: email, email, passwordHash: await hashPassword('x') }).returning();
  const r = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'x' } });
  return { sid: r.cookies.find((c) => c.name === 'pys_sid')!.value, id: u!.id };
}
beforeAll(async () => { app = await buildApp(); await app.ready(); });
afterAll(async () => { await app.close(); await redis.quit(); });
beforeEach(async () => { await resetDb(); });

describe('scheduling routes (scoping)', () => {
  it('agente edita su propia disponibilidad (self)', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const res = await app.inject({ method: 'PUT', url: '/scheduling/agents/self/availability', cookies: { pys_sid: ana.sid },
      payload: { slotDurationMin: 45, availability: [{ weekday: 1, startMin: 540, endMin: 1080 }] } });
    expect(res.statusCode).toBe(200);
    const rows = await db.select().from(agentAvailability).where(eq(agentAvailability.agentId, ana.id));
    expect(rows.length).toBe(1);
    const [u] = await db.select().from(users).where(eq(users.id, ana.id));
    expect(u!.slotDurationMin).toBe(45);
  });

  it('agente NO puede editar disponibilidad ajena (403)', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const beto = await login('beto@pys.com', 'agente');
    const res = await app.inject({ method: 'PUT', url: `/scheduling/agents/${beto.id}/availability`, cookies: { pys_sid: ana.sid },
      payload: { slotDurationMin: 30, availability: [] } });
    expect(res.statusCode).toBe(403);
  });

  it('materia-map solo admin (agente 403)', async () => {
    const ana = await login('ana@pys.com', 'agente');
    const admin = await login('admin@pys.com', 'admin');
    const forbidden = await app.inject({ method: 'PUT', url: '/scheduling/materia-map', cookies: { pys_sid: ana.sid }, payload: { map: [] } });
    expect(forbidden.statusCode).toBe(403);
    const ok = await app.inject({ method: 'PUT', url: '/scheduling/materia-map', cookies: { pys_sid: admin.sid },
      payload: { map: [{ materia: 'transito', agentId: ana.id }] } });
    expect(ok.statusCode).toBe(200);
    expect((await db.select().from(materiaAbogado)).length).toBe(1);
  });

  it('agente ve solo su propia fila en GET /scheduling/agents', async () => {
    const ana = await login('ana@pys.com', 'agente');
    await login('beto@pys.com', 'agente');
    const res = await app.inject({ method: 'GET', url: '/scheduling/agents', cookies: { pys_sid: ana.sid } });
    expect(res.json().length).toBe(1);
    expect(res.json()[0].agentId).toBe(ana.id);
  });
});
```

- [ ] **Step 2: Correr (debe fallar)**

Run: `pnpm -C packages/backend exec vitest run test/scheduling.routes.test.ts`
Expected: FAIL — 404.

- [ ] **Step 3: Implementar las rutas**

`packages/backend/src/modules/scheduling/routes.ts`:
```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { MATERIAS } from '@pys/shared';
import { requireCan, requireAuth } from '../../core/auth/middleware.js';
import { Forbidden } from '../../core/errors.js';
import { db } from '../../db/client.js';
import { users, agentAvailability, materiaAbogado } from '../../db/schema.js';

const availSchema = z.object({
  slotDurationMin: z.number().int().min(5).max(240),
  availability: z.array(z.object({
    weekday: z.number().int().min(0).max(6),
    startMin: z.number().int().min(0).max(1440),
    endMin: z.number().int().min(0).max(1440),
  })),
});
const mapSchema = z.object({
  map: z.array(z.object({ materia: z.enum(MATERIAS), agentId: z.string().uuid() })),
});

export async function schedulingRoutes(app: FastifyInstance) {
  app.get('/scheduling/agents', async (req) => {
    const u = requireCan(req, 'agenda:view');
    const agents = await db.select().from(users).where(eq(users.role, 'agente'));
    const scoped = u.role === 'admin' ? agents : agents.filter((a) => a.id === u.id);
    const avail = await db.select().from(agentAvailability);
    const map = await db.select().from(materiaAbogado);
    return scoped.map((a) => ({
      agentId: a.id, nombre: a.nombre, slotDurationMin: a.slotDurationMin,
      availability: avail.filter((v) => v.agentId === a.id).map((v) => ({ weekday: v.weekday, startMin: v.startMin, endMin: v.endMin })),
      materias: map.filter((m) => m.agentId === a.id).map((m) => m.materia),
    }));
  });

  app.put('/scheduling/agents/:agentId/availability', async (req) => {
    const u = requireCan(req, 'agenda:manageOwn');
    const { agentId } = req.params as { agentId: string };
    const targetId = agentId === 'self' ? u.id : agentId;
    if (u.role !== 'admin' && targetId !== u.id) throw Forbidden();
    const body = availSchema.parse(req.body);
    await db.update(users).set({ slotDurationMin: body.slotDurationMin }).where(eq(users.id, targetId));
    await db.delete(agentAvailability).where(eq(agentAvailability.agentId, targetId));
    if (body.availability.length) {
      await db.insert(agentAvailability).values(body.availability.map((v) => ({ agentId: targetId, ...v })));
    }
    return { ok: true };
  });

  app.put('/scheduling/materia-map', async (req) => {
    requireCan(req, 'config:global'); // solo admin
    const body = mapSchema.parse(req.body);
    await db.delete(materiaAbogado);
    if (body.map.length) await db.insert(materiaAbogado).values(body.map);
    return { ok: true };
  });
}
```
> `requireAuth` queda importado por consistencia con el patrón aunque acá usamos `requireCan`; si el linter se queja de import sin uso, quitalo.

- [ ] **Step 4: Registrar en app.ts**

```ts
import { schedulingRoutes } from './modules/scheduling/routes.js';
```
```ts
  await app.register(schedulingRoutes);
```

- [ ] **Step 5: Correr (debe pasar)**

Run: `pnpm -C packages/backend exec vitest run test/scheduling.routes.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/modules/scheduling packages/backend/src/app.ts packages/backend/test/scheduling.routes.test.ts
git commit -m "feat(agenda): rutas /scheduling (disponibilidad self + materia-map admin)"
```

---

## Task 10: Seed + helper de tests

**Files:**
- Modify: `packages/backend/src/db/seed.ts`
- Modify: `packages/backend/test/helpers/db.ts`

- [ ] **Step 1: Agregar tablas nuevas al TRUNCATE del seed**

En `packages/backend/src/db/seed.ts`, la primera línea `TRUNCATE TABLE ...` debe incluir las nuevas:
```ts
  await sql`TRUNCATE TABLE agent_availability, materia_abogado, handoff_events, messages, intake_forms, appointments, legalsurf_orders, conversations, channel_identities, contacts, users, offices RESTART IDENTITY CASCADE`;
```

- [ ] **Step 2: Sembrar disponibilidad Lun-Vie 9-18 para los agentes**

En `seed.ts`, importar las tablas:
```ts
import { users, contacts, channelIdentities, conversations, messages, intakeForms, offices, flows, agentAvailability } from './schema.js';
```
Después del `insert(users)...returning(...)` (donde ya existe `insertedUsers`), agregar — necesitás los IDs de agentes; ampliá el returning a incluir id (ya lo hace). Insertá la disponibilidad:
```ts
  const agentIds = insertedUsers.filter((u) => u.role === 'agente').map((u) => u.id);
  const availRows = agentIds.flatMap((agentId) =>
    [1, 2, 3, 4, 5].map((weekday) => ({ agentId, weekday, startMin: 540, endMin: 1080 })));
  if (availRows.length) await db.insert(agentAvailability).values(availRows);
```
> `slotDurationMin` ya queda en 30 por el default de la columna. El mapeo materia→abogado se deja vacío (todos elegibles).

- [ ] **Step 3: Agregar tablas al helper resetDb**

En `packages/backend/test/helpers/db.ts`:
```ts
  await sql`TRUNCATE TABLE
    agent_availability, materia_abogado, channel_connections, flow_executions, flows,
    handoff_events, messages, intake_forms, appointments, legalsurf_orders,
    conversations, channel_identities, contacts, users, offices
    RESTART IDENTITY CASCADE`;
```

- [ ] **Step 4: Re-seed y verificar**

Run:
```bash
pnpm -C packages/backend run db:seed && docker exec plataformapratsysimon-db-1 psql -U pys -d pys -t -A -c "SELECT count(*) FROM agent_availability;"
```
Expected: `seed OK` y count > 0 (6 agentes × 5 días = 30).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/db/seed.ts packages/backend/test/helpers/db.ts
git commit -m "feat(agenda): seed de disponibilidad Lun-Vie 9-18 + truncate de tablas nuevas"
```

---

## Task 11: Nodo en el builder (catálogo + config panel)

**Files:**
- Modify: `packages/panel/src/features/flows/nodeCatalog.ts`
- Modify: `packages/panel/src/features/flows/NodeConfigPanel.tsx`

- [ ] **Step 1: Agregar al catálogo**

En `packages/panel/src/features/flows/nodeCatalog.ts`, dentro de `NODE_CATALOG`, después de `handoff`:
```ts
  { type: 'agendarCita', label: 'Agendar cita', category: 'Legal', defaultData: { daysAhead: 14, slotsToOffer: 5 } },
```

- [ ] **Step 2: Agregar el caso al NodeConfigPanel**

En `packages/panel/src/features/flows/NodeConfigPanel.tsx`, antes del bloque `aiOrchestrator`, agregar:
```tsx
      {type === 'agendarCita' && (
        <>
          <label style={labelStyle}>Días a futuro a ofrecer</label>
          <input style={inputStyle} type="number" value={String(d.daysAhead ?? 14)} onChange={(e) => set({ daysAhead: Number(e.target.value) })} />
          <label style={labelStyle}>Cuántos turnos ofrecer</label>
          <input style={inputStyle} type="number" value={String(d.slotsToOffer ?? 5)} onChange={(e) => set({ slotsToOffer: Number(e.target.value) })} />
          <div style={{ color: '#888', marginTop: 8, fontSize: 12 }}>La materia se toma de la conversación (nodos previos).</div>
        </>
      )}
```

- [ ] **Step 3: Typecheck panel**

Run: `pnpm -C packages/panel typecheck`
Expected: sin errores (NodeType `agendarCita` ya existe en shared).

- [ ] **Step 4: Commit**

```bash
git add packages/panel/src/features/flows/nodeCatalog.ts packages/panel/src/features/flows/NodeConfigPanel.tsx
git commit -m "feat(agenda): nodo agendarCita en la paleta y panel de configuración del builder"
```

---

## Task 12: Clientes API del panel

**Files:**
- Create: `packages/panel/src/features/agenda/agendaApi.ts`, `schedulingApi.ts`

- [ ] **Step 1: agendaApi.ts**

`packages/panel/src/features/agenda/agendaApi.ts`:
```ts
import { api } from '../../lib/api.js';
import type { Appointment } from '@pys/shared';

export const agendaApi = {
  list: (agentId?: string) => api.get<Appointment[]>(`/appointments${agentId ? `?agentId=${agentId}` : ''}`),
  cancel: (id: string) => api.post<{ ok: boolean }>(`/appointments/${id}/cancel`),
  complete: (id: string) => api.post<{ ok: boolean }>(`/appointments/${id}/complete`),
};
```

- [ ] **Step 2: schedulingApi.ts**

`packages/panel/src/features/agenda/schedulingApi.ts`:
```ts
import { api } from '../../lib/api.js';
import type { AgentSchedule, AvailabilityRow, Materia } from '@pys/shared';

export const schedulingApi = {
  agents: () => api.get<AgentSchedule[]>('/scheduling/agents'),
  putAvailability: (agentId: string, slotDurationMin: number, availability: AvailabilityRow[]) =>
    api.put<{ ok: boolean }>(`/scheduling/agents/${agentId}/availability`, { slotDurationMin, availability }),
  putMateriaMap: (map: { materia: Materia; agentId: string }[]) =>
    api.put<{ ok: boolean }>('/scheduling/materia-map', { map }),
};
```

- [ ] **Step 3: Typecheck + commit**

Run: `pnpm -C packages/panel typecheck`
Expected: sin errores.
```bash
git add packages/panel/src/features/agenda/agendaApi.ts packages/panel/src/features/agenda/schedulingApi.ts
git commit -m "feat(agenda): clientes API del panel (agenda + scheduling)"
```

---

## Task 13: Tab Citas (`CitasTab.tsx`)

**Files:**
- Create: `packages/panel/src/features/agenda/CitasTab.tsx`

- [ ] **Step 1: Implementar CitasTab**

`packages/panel/src/features/agenda/CitasTab.tsx`:
```tsx
import { useEffect, useState } from 'react';
import type { Appointment, AgentSchedule } from '@pys/shared';
import { agendaApi } from './agendaApi.js';
import { schedulingApi } from './schedulingApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const STATUS_COLOR: Record<string, string> = { pendiente: '#b8860b', confirmada: '#1a7f37', cancelada: '#900', realizada: '#555', no_show: '#900' };

export function CitasTab() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [list, setList] = useState<Appointment[]>([]);
  const [agents, setAgents] = useState<AgentSchedule[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = () => agendaApi.list(isAdmin && filter ? filter : undefined).then(setList).catch((e) => setError(String(e)));
  useEffect(() => { void load(); }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isAdmin) schedulingApi.agents().then(setAgents).catch(() => {}); }, [isAdmin]);

  async function act(id: string, kind: 'cancel' | 'complete') {
    if (kind === 'cancel' && !confirm('¿Cancelar esta cita?')) return;
    await (kind === 'cancel' ? agendaApi.cancel(id) : agendaApi.complete(id));
    void load();
  }
  const fmt = (iso: string) => new Date(iso).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div>
      {isAdmin && (
        <div style={{ marginBottom: 12 }}>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc' }}>
            <option value="">Todos los abogados</option>
            {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.nombre}</option>)}
          </select>
        </div>
      )}
      {error && <div style={{ color: '#900' }}>{error}</div>}
      {list.length === 0 ? <div style={{ color: '#888' }}>No hay citas próximas.</div> : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr style={{ textAlign: 'left', color: 'var(--navy)' }}>
            <th style={{ padding: 8 }}>Fecha/hora</th><th>Lead</th><th>Abogado</th><th>Sede</th><th>Estado</th><th></th>
          </tr></thead>
          <tbody>
            {list.map((a) => (
              <tr key={a.id} style={{ borderTop: '1px solid #eee' }}>
                <td style={{ padding: 8 }}>{fmt(a.scheduledAt)}</td>
                <td>{a.contactName}</td>
                <td>{a.agentNombre ?? '—'}</td>
                <td>{a.office}</td>
                <td><span style={{ color: STATUS_COLOR[a.status] ?? '#555', fontWeight: 700 }}>{a.status}</span></td>
                <td style={{ display: 'flex', gap: 6 }}>
                  {a.status === 'pendiente' || a.status === 'confirmada' ? (
                    <>
                      <Button variant="ghost" onClick={() => void act(a.id, 'complete')}>Realizada</Button>
                      <Button variant="ghost" onClick={() => void act(a.id, 'cancel')}>Cancelar</Button>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Typecheck + commit**

Run: `pnpm -C packages/panel typecheck`
Expected: sin errores.
```bash
git add packages/panel/src/features/agenda/CitasTab.tsx
git commit -m "feat(agenda): tab Citas (lista + cancelar/realizar, filtro admin)"
```

---

## Task 14: Tab Disponibilidad + AgendaPage + router

**Files:**
- Create: `packages/panel/src/features/agenda/DisponibilidadTab.tsx`, `AgendaPage.tsx`
- Modify: `packages/panel/src/app/router.tsx`

- [ ] **Step 1: DisponibilidadTab.tsx**

`packages/panel/src/features/agenda/DisponibilidadTab.tsx`:
```tsx
import { useEffect, useState } from 'react';
import type { AgentSchedule, AvailabilityRow } from '@pys/shared';
import { MATERIAS } from '@pys/shared';
import { schedulingApi } from './schedulingApi.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

const DOW = [['Lun', 1], ['Mar', 2], ['Mié', 3], ['Jue', 4], ['Vie', 5], ['Sáb', 6], ['Dom', 0]] as const;
const toHHMM = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return (h ?? 0) * 60 + (m ?? 0); };

export function DisponibilidadTab() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [agents, setAgents] = useState<AgentSchedule[]>([]);
  const [sel, setSel] = useState<string>('self');
  const [days, setDays] = useState<Set<number>>(new Set());
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('18:00');
  const [dur, setDur] = useState(30);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => schedulingApi.agents().then((a) => {
    setAgents(a);
    const mine = isAdmin ? a.find((x) => x.agentId === sel) ?? a[0] : a[0];
    if (mine) {
      if (isAdmin && sel === 'self') setSel(mine.agentId);
      setDays(new Set(mine.availability.map((v) => v.weekday)));
      setDur(mine.slotDurationMin);
      const first = mine.availability[0];
      if (first) { setStart(toHHMM(first.startMin)); setEnd(toHHMM(first.endMin)); }
    }
  }).catch(() => {});
  useEffect(() => { void load(); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  function toggle(wd: number) { const n = new Set(days); n.has(wd) ? n.delete(wd) : n.add(wd); setDays(n); }
  async function save() {
    const availability: AvailabilityRow[] = [...days].map((weekday) => ({ weekday, startMin: toMin(start), endMin: toMin(end) }));
    const target = isAdmin ? sel : 'self';
    await schedulingApi.putAvailability(target, dur, availability);
    setMsg('Guardado'); setTimeout(() => setMsg(null), 1500);
  }

  return (
    <div style={{ maxWidth: 560 }}>
      {isAdmin && (
        <div style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>Abogado</label><br />
          <select value={sel} onChange={(e) => setSel(e.target.value)} style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc' }}>
            {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.nombre}</option>)}
          </select>
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {DOW.map(([label, wd]) => (
          <label key={wd} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={days.has(wd)} onChange={() => toggle(wd)} /> {label}
          </label>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
        <div><label style={{ fontSize: 12 }}>Desde</label><br /><input type="time" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div><label style={{ fontSize: 12 }}>Hasta</label><br /><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        <div><label style={{ fontSize: 12 }}>Duración (min)</label><br /><input type="number" value={dur} onChange={(e) => setDur(Number(e.target.value))} style={{ width: 70 }} /></div>
      </div>
      <Button onClick={() => void save()}>Guardar disponibilidad</Button>
      {msg && <span style={{ marginLeft: 10, color: '#1a7f37' }}>{msg}</span>}
      {isAdmin && <MateriaMap agents={agents} onSaved={load} />}
    </div>
  );
}

function MateriaMap({ agents, onSaved }: { agents: AgentSchedule[]; onSaved: () => void }) {
  const [map, setMap] = useState<Record<string, string>>({}); // materia -> agentId ('' = ninguno)
  useEffect(() => {
    const m: Record<string, string> = {};
    for (const a of agents) for (const mat of a.materias) m[mat] = a.agentId;
    setMap(m);
  }, [agents]);
  async function save() {
    const arr = Object.entries(map).filter(([, v]) => v).map(([materia, agentId]) => ({ materia: materia as (typeof MATERIAS)[number], agentId }));
    await schedulingApi.putMateriaMap(arr); onSaved();
  }
  return (
    <div style={{ marginTop: 24, borderTop: '1px solid #eee', paddingTop: 16 }}>
      <b style={{ color: 'var(--navy)' }}>Materia → Abogado</b>
      <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 6, marginTop: 10 }}>
        {MATERIAS.map((mat) => (
          <Fragmentish key={mat} mat={mat} value={map[mat] ?? ''} agents={agents} onChange={(v) => setMap({ ...map, [mat]: v })} />
        ))}
      </div>
      <div style={{ marginTop: 12 }}><Button onClick={() => void save()}>Guardar mapeo</Button></div>
    </div>
  );
}
function Fragmentish({ mat, value, agents, onChange }: { mat: string; value: string; agents: AgentSchedule[]; onChange: (v: string) => void }) {
  return (<>
    <div style={{ fontSize: 13, alignSelf: 'center' }}>{mat}</div>
    <select value={value} onChange={(e) => onChange(e.target.value)} style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid #ccc' }}>
      <option value="">— (todos)</option>
      {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.nombre}</option>)}
    </select>
  </>);
}
```

- [ ] **Step 2: AgendaPage.tsx (tabs)**

`packages/panel/src/features/agenda/AgendaPage.tsx`:
```tsx
import { useState } from 'react';
import { CitasTab } from './CitasTab.js';
import { DisponibilidadTab } from './DisponibilidadTab.js';

export function AgendaPage() {
  const [tab, setTab] = useState<'citas' | 'disp'>('citas');
  const tabStyle = (active: boolean): React.CSSProperties => ({
    padding: '8px 16px', border: 'none', background: 'transparent', cursor: 'pointer',
    borderBottom: active ? '2px solid var(--gold)' : '2px solid transparent',
    color: active ? 'var(--navy)' : '#888', fontWeight: active ? 700 : 400,
  });
  return (
    <div style={{ padding: 20 }}>
      <h2 style={{ color: 'var(--navy)', marginTop: 0 }}>Agenda</h2>
      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid #eee', marginBottom: 16 }}>
        <button style={tabStyle(tab === 'citas')} onClick={() => setTab('citas')}>Citas</button>
        <button style={tabStyle(tab === 'disp')} onClick={() => setTab('disp')}>Disponibilidad</button>
      </div>
      {tab === 'citas' ? <CitasTab /> : <DisponibilidadTab />}
    </div>
  );
}
```

- [ ] **Step 3: Router — reemplazar el stub de /agenda**

En `packages/panel/src/app/router.tsx`:
(a) Importar:
```ts
import { AgendaPage } from '../features/agenda/AgendaPage.js';
```
(b) Reemplazar la línea del stub:
```ts
    { path: 'agenda', element: <AgendaPage /> },
```

- [ ] **Step 4: Typecheck + build panel**

Run: `pnpm -C packages/panel typecheck && pnpm -C packages/panel build`
Expected: sin errores; build OK.

- [ ] **Step 5: Commit**

```bash
git add packages/panel/src/features/agenda/DisponibilidadTab.tsx packages/panel/src/features/agenda/AgendaPage.tsx packages/panel/src/app/router.tsx
git commit -m "feat(agenda): tab Disponibilidad (self + admin materia-map) + AgendaPage con tabs + ruta"
```

---

## Task 15: E2E — flujo con `agendarCita`

**Files:**
- Test: `packages/backend/test/agenda.e2e.test.ts`

- [ ] **Step 1: Escribir el e2e (debe fallar primero por datos, no por código)**

`packages/backend/test/agenda.e2e.test.ts`:
```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/client.js';
import { users, contacts, channelIdentities, conversations, flows, agentAvailability, appointments } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { step } from '../src/engine/processor.js';
import { createFlowPolicy } from '../src/engine/flow/flow-policy.js';
import { DrizzleFlowDataSource } from '../src/engine/flow/drizzle-data-source.js';
import { DrizzleSchedulingPort } from '../src/scheduling/drizzle-scheduling.js';
import { registerExecutors } from '../src/engine/flow/bootstrap.js';

registerExecutors();
const policy = createFlowPolicy(new DrizzleFlowDataSource(), undefined, undefined, new DrizzleSchedulingPort());

async function insertInbound(convId: string, body: string) {
  await db.insert((await import('../src/db/schema.js')).messages).values({ conversationId: convId, direction: 'inbound', type: 'text', body, status: 'received' });
}

describe('e2e agendar cita', () => {
  beforeAll(async () => {});
  afterAll(async () => { await redis.quit(); });
  beforeEach(async () => { await resetDb(); });

  it('un flujo con agendarCita crea la cita y agenda la conversación', async () => {
    const [agent] = await db.insert(users).values({ role: 'agente', nombre: 'Ana', email: 'ana@pys.com', passwordHash: 'x', office: 'caba', slotDurationMin: 60 }).returning();
    // disponibilidad amplia para garantizar slots en los próximos días
    await db.insert(agentAvailability).values([0,1,2,3,4,5,6].map((weekday) => ({ agentId: agent!.id, weekday, startMin: 0, endMin: 1439 })));
    const [c] = await db.insert(contacts).values({ displayName: 'Lead' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: c!.id, channel: 'whatsapp', externalId: 'wa-1' }).returning();
    const [conv] = await db.insert(conversations).values({ contactId: c!.id, channelIdentityId: ci!.id, channel: 'whatsapp', status: 'bot', state: 'calificando', materia: 'transito' }).returning();
    await db.insert(flows).values({
      name: 'Flujo agenda', trigger: { channel: 'whatsapp' }, isActive: true, isDefault: true,
      nodes: [
        { id: 's', type: 'start', data: {}, position: { x: 0, y: 0 } },
        { id: 'ag', type: 'agendarCita', data: { daysAhead: 14, slotsToOffer: 5 }, position: { x: 0, y: 100 } },
      ],
      edges: [{ id: 'e1', source: 's', target: 'ag' }],
    });

    // Turno 1: ofrece slots
    await insertInbound(conv!.id, 'quiero un turno');
    await step(conv!.id, policy);
    // Turno 2: el lead elige el 1
    await insertInbound(conv!.id, '1');
    await step(conv!.id, policy);

    const appts = await db.select().from(appointments).where(eq(appointments.contactId, c!.id));
    expect(appts.length).toBe(1);
    const [updated] = await db.select().from(conversations).where(eq(conversations.id, conv!.id));
    expect(updated!.status).toBe('agendada');
  });
});
```

- [ ] **Step 2: Correr (debe pasar)**

Run: `pnpm -C packages/backend exec vitest run test/agenda.e2e.test.ts`
Expected: PASS. Si falla por `status` de inbound (`received` inválido), usar el valor que use el resto de la suite (mirá otro test que inserte inbound; probablemente `'received'` es válido en `MSG_STATUS`).

- [ ] **Step 3: Commit**

```bash
git add packages/backend/test/agenda.e2e.test.ts
git commit -m "test(agenda): e2e flujo agendarCita crea cita y agenda la conversación"
```

---

## Task 16: Suite completa + verificación final

- [ ] **Step 1: Typecheck monorepo**

Run: `pnpm -r typecheck`
Expected: sin errores en shared/backend/panel.

- [ ] **Step 2: Suite backend completa**

Run: `pnpm -C packages/backend test`
Expected: todo verde salvo el flake e2e 'camino feliz' preexistente (si aparece, re-correr aislado para confirmar que no es regresión). Nada nuevo roto.

- [ ] **Step 3: Build panel**

Run: `pnpm -C packages/panel build`
Expected: build OK.

- [ ] **Step 4: Verificación manual (stack ya levantado)**

Reiniciar backend/worker para tomar el executor nuevo (tocar entrypoints o reiniciar procesos). Luego:
```bash
pnpm -C packages/backend run sim:inbound -- --channel whatsapp --user 5491160000001 --text "quiero un turno"
```
Esperar ~8s, repetir con `--text "1"`. Verificar:
```bash
docker exec plataformapratsysimon-db-1 psql -U pys -d pys -t -A -c "SELECT status FROM conversations ORDER BY created_at DESC LIMIT 1;" -c "SELECT count(*) FROM appointments;"
```
Expected: conversación `agendada` + 1 appointment. En el panel `/agenda` (login admin) la cita aparece; como agente solo ve las suyas.
> Para que el flujo llegue al nodo, el flujo activo debe tener un nodo `agendarCita`. Armarlo en el builder `/flujos` (arrastrar "Agendar cita" después de un setMateria) o seedear un flujo como el del e2e.

- [ ] **Step 5: Commit final (si hubo ajustes) + resumen**

```bash
git add -A && git commit -m "chore(agenda): ajustes finales tras verificación"
```

---

## Notas de verificación (self-review del plan)

- **Cobertura del spec:** datos (T2), slots (T3-4), Action+processor (T5), port en engine (T6), executor+nodo (T7,T11), rutas+scoping (T8,T9), permisos+DTOs (T1), panel (T12-14), seed (T10), e2e (T15). Todo el spec tiene tarea.
- **Scoping** cubierto y testeado en T8 (citas) y T9 (disponibilidad self + materia-map admin).
- **Riesgo conocido:** la migración enum `status` (T2 step 3) necesita el `USING` a mano — está marcado explícito.
- **Convención de `weekday`:** luxon `weekday % 7` (1=Lun..7=Dom → 0=Dom..6=Sáb). Consistente entre slots.ts, seed y el panel (DOW). 
- **`durationMin` del slot:** fijo 30 en el executor (MVP); si se requiere el real, agregar al tipo `Slot`.
