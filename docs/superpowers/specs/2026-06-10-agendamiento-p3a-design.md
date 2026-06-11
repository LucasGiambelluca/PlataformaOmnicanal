# Spec — P3a: Agendamiento nativo (cerrar la cita)

**Fecha:** 2026-06-10
**Estado:** Aprobado (brainstorming)
**Branch:** `motor-flujos-builder` (continúa; aún sin mergear)
**Reemplaza:** el viejo sub-proyecto 4 (Google Calendar, OBSOLETO). Calendar **propio**, nada de Google.

## Contexto

El producto capta y califica leads (motor de flujos + IA), pero hoy solo **deriva a humano**;
no agenda. P3a es el núcleo de "cerrar la entrevista": un lead calificado, dentro de un flujo,
llega a un nodo `agendarCita` → el bot le ofrece **turnos reales libres** → el lead elige uno →
se crea la cita y la conversación pasa a `agendada`. Un panel de agenda muestra las citas.

P3 se partió: **P3a = agendar** (este spec). **P3b** (después) = recordatorios escalonados,
confirmación SÍ/NO/DUDA, no-show, lista de espera.

**Dependencia con P2:** P3a usa los `users` con rol `agente` como "abogados". El scoping de
workspaces (cada abogado ve solo lo suyo) es **P2**; en P3a la agenda la ve el admin (o se filtra
por abogado a mano). No se bloquea por P2.

## Decisiones cerradas (brainstorming)

- **Disponibilidad:** horario semanal recurrente **por abogado** + duración de slot. Slots
  libres calculados al vuelo (horario − citas tomadas).
- **Optimizador P3a: solo materia→abogado.** Balanceo / tope diario / sede / franja se difieren.
- **UI: vista agenda/lista** de próximas citas (no grilla semanal).
- **Booking determinista:** el lead elige un número; el nodo parsea sin LLM.

## Componentes

### 1. Datos (migración nueva)

**`appointments`** (adapta el scaffolding existente):
```ts
export const apptStatusEnum = pgEnum('appt_status', ['pendiente', 'confirmada', 'cancelada', 'realizada', 'no_show']);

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
(La columna `status` pasa de `text` a enum `appt_status`; `googleEventId` se elimina — nativo.)

**`agent_availability`** (nueva) — horario semanal por abogado:
```ts
export const agentAvailability = pgTable('agent_availability', {
  id: uuid('id').defaultRandom().primaryKey(),
  agentId: uuid('agent_id').notNull().references(() => users.id),
  weekday: integer('weekday').notNull(),   // 0=Dom .. 6=Sáb (luxon weekday % 7)
  startMin: integer('start_min').notNull(), // minutos desde medianoche (ej 540 = 09:00)
  endMin: integer('end_min').notNull(),     // ej 1080 = 18:00
}, (t) => ({ agentIdx: index('avail_agent_idx').on(t.agentId) }));
```

**`materia_abogado`** (nueva) — qué abogado atiende qué materia:
```ts
export const materiaAbogado = pgTable('materia_abogado', {
  id: uuid('id').defaultRandom().primaryKey(),
  materia: materiaEnum('materia').notNull(),
  agentId: uuid('agent_id').notNull().references(() => users.id),
}, (t) => ({ uniq: uniqueIndex('materia_abogado_idx').on(t.materia, t.agentId) }));
```

**`users.slotDurationMin`** (columna nueva): `integer('slot_duration_min').notNull().default(30)`.

**Timezone:** Argentina, fija. Se usa `offices.timezone` (default `America/Argentina/Buenos_Aires`)
para construir los `scheduledAt`. Dep nueva: **`luxon`** (cálculo de fechas/horarios DST-safe).

### 2. Cálculo de slots — `scheduling/slots.ts`

```ts
export interface Slot { agentId: string; agentNombre: string; office: Office; scheduledAt: string /* ISO */ }
export interface FindSlotsInput { materia: Materia | null; daysAhead?: number; limit?: number }
export async function findSlots(input: FindSlotsInput): Promise<Slot[]>;
```

Lógica:
1. **Abogados elegibles** = `materia_abogado` para `input.materia`. Si no hay mapeo (o materia null)
   → todos los agentes activos (fallback, nunca dead-end).
2. Para cada abogado: por los próximos `daysAhead` (default 14) días, tomar su `agent_availability`
   del weekday, generar slots de `slotDurationMin` desde `startMin` hasta `endMin`, descartar los
   que ya tienen una `appointment` (status no cancelada) que se solapa, y los que caen en el pasado.
3. Mezclar los slots de todos los elegibles, ordenar por `scheduledAt`, devolver los primeros
   `limit` (default 5). Cada slot lleva su `agentId` + `office` (la del abogado: `users.office`).

Usa luxon en la tz de la oficina. Función pura sobre datos leídos por la capa de datos (testeable
con datos inyectados — ver SchedulingPort).

### 3. Nodo `agendarCita` (executor) + Action `bookSlot`

**ExecutorContext gana un port de lectura** (`engine/flow/types.ts`):
```ts
export interface SchedulingPort { findSlots(input: FindSlotsInput): Promise<Slot[]> }
// en ExecutorContext:
scheduling?: SchedulingPort;
```
`FlowPolicy` lo inyecta (impl Drizzle en prod; fake en tests), igual que `aiClientFactory`.

**Action nueva** (`engine/policy.ts`): la ESCRITURA va por Action (el processor hace el DB write):
```ts
| { kind: 'bookSlot'; agentId: string | null; office: Office; scheduledAt: string; durationMin: number }
```

**Executor `agendarCitaExec`** (`engine/flow/executors/agendar-cita.ts`), modelo resuming:
- **1ª visita** (`!resuming`): `slots = await ctx.scheduling.findSlots({ materia: conversation.materia })`.
  - Sin slots → `{ actions: [{reply: 'No tengo turnos disponibles ahora, te contacta un asesor.'}, {handoff}], end: true }`.
  - Con slots → reply numerado (1..N con fecha/hora/abogado/sede), `context: { offeredSlots: slots }`, `waitForInput: true`.
- **Resume**: parsea el número de `ctx.input` contra `ctx.context.offeredSlots`.
  - Válido → `{ actions: [ {bookSlot con el slot elegido}, {reply confirmación} ] }` (sin waitForInput → el flujo sigue/termina).
  - Inválido → reply "Respondé con el número del turno" + `waitForInput: true` (re-pregunta, mantiene offeredSlots).

**Processor** (`engine/processor.ts`): nueva rama en el switch de actions:
```ts
case 'bookSlot': {
  await db.insert(appointments).values({
    conversationId: convId, contactId: conv.contactId, agentId: a.agentId,
    office: a.office, scheduledAt: new Date(a.scheduledAt), durationMin: a.durationMin, status: 'pendiente',
  });
  patch.status = 'agendada';   // CONV_STATUS ya tiene 'agendada'
  patch.assignedAgentId = a.agentId ?? patch.assignedAgentId;
  break;
}
```
(El `conv.contactId` ya lo tiene el processor; usa el slot elegido.)

### 4. Backend — `modules/appointments/routes.ts`

- `GET /appointments?agentId=&from=` → próximas citas (join contact + agente), orden por fecha. Permiso `inbox:view` (agente/admin).
- `POST /appointments/:id/cancel` → status `cancelada` + `canceledAt`. `POST /appointments/:id/complete` → `realizada`. Permiso `conversation:respond` (o `inbox:view`); admin siempre.

**Config de agendamiento** — `modules/scheduling/routes.ts` (admin `config:global`):
- `GET /scheduling/agents` → lista de agentes con su `slotDurationMin`, availability y materias asignadas (para poblar el editor).
- `PUT /scheduling/agents/:agentId/availability` → reemplaza las filas de `agent_availability` del abogado (+ `slotDurationMin`).
- `PUT /scheduling/materia-map` → reemplaza el mapeo `materia_abogado` completo.

Registrar ambos módulos en `app.ts`.

### 5. Panel

**Agenda** (`features/agenda/AgendaPage.tsx`) — reemplaza el stub de la ruta `/agenda` (hoy
`<StubPage title="Agenda / Citas" />`):
- Lista de próximas citas: fecha/hora, lead, abogado, sede, estado (chip). Filtro por abogado.
- Acciones por fila: **Cancelar**, **Marcar realizada**.
- Cliente `agendaApi.ts` (list/cancel/complete).

**Config de agendamiento** (`features/agenda/SchedulingConfig.tsx`, admin) — accesible desde la
agenda o una sub-ruta:
- Por abogado: días (checkboxes Lun-Dom) + franja (desde/hasta) + duración de slot → PUT availability.
- Mapeo materia→abogado: grilla materia × abogado (checkboxes) → PUT materia-map.
- Cliente `schedulingApi.ts`.

**Seed por defecto** (`db/seed.ts`): para los agentes sembrados, `agent_availability` Lun-Vie
9-18 (weekday 1-5, 540-1080) + `slotDurationMin` 30, así hay slots desde el arranque. Mapeo
materia→abogado opcional (sin mapeo = todos elegibles).

### 6. Nodo en el builder

`agendarCita` se agrega al `nodeCatalog` (categoría Legal, defaultData `{ daysAhead: 14, slotsToOffer: 5 }`)
+ un caso en `NodeConfigPanel` (inputs daysAhead/slotsToOffer). Se registra el executor en `bootstrap.ts`.
La materia viene de `conversation.materia` (seteada por nodos previos), no se configura en el nodo.

## Flujo de datos

1. Lead en un flujo llega al nodo `agendarCita` (tras setMateria/aiAgent que fijó la materia).
2. Executor pide slots al `SchedulingPort` → ofrece N turnos numerados → espera.
3. Lead responde "2" → executor parsea → Action `bookSlot`.
4. Processor inserta `appointment` (pendiente) + `conversations.status='agendada'` + asigna abogado.
5. Reply de confirmación al lead. La cita aparece en `/agenda`.

## Manejo de errores

- Sin slots → mensaje + handoff (no dead-end).
- Elección inválida (número fuera de rango / texto) → re-pregunta, conserva la oferta.
- Solape/carrera (dos leads eligen el mismo slot casi a la vez): al insertar se re-chequea que el
  slot siga libre; si no, el executor re-ofrece. (MVP: chequeo en el insert del processor; si el
  slot fue tomado, el processor emite un reply de "ese turno se ocupó, elegí otro" — ver nota.)
- `findSlots` sin abogados elegibles ni fallback (no hay agentes activos) → sin slots → handoff.

**Nota de concurrencia (MVP):** el riesgo de doble-booking es bajo (volumen del estudio, worker
ingest concurrency 1 por conversación). El processor, antes de insertar, verifica que no exista
otra `appointment` no cancelada para ese `agentId`+`scheduledAt`; si existe, no inserta y deja la
conversación para re-ofrecer en el próximo turno. Endurecimiento (constraint único parcial) = futuro.

## Testing

- **Unit — slots:** horario − citas tomadas; respeta `slotDurationMin`; elegibilidad por materia
  (mapeados; fallback todos); descarta pasado; ordena y limita.
- **Unit — `agendarCitaExec`:** oferta (slots → reply numerado + context offeredSlots + wait);
  resume válido → Action bookSlot con el slot correcto; resume inválido → re-pregunta; sin slots → handoff.
- **Unit — processor bookSlot:** inserta appointment + status agendada + asigna abogado; slot ya
  tomado → no duplica.
- **Integración — rutas:** GET /appointments lista; cancel/complete cambian status; config PUT
  availability/materia-map persisten; permisos (config:global admin).
- **E2e:** flujo con `agendarCita` (seed availability) → webhook elige un número → se crea la cita
  y `conversations.status='agendada'`. SIM de canales.
- Suite completa verde; nada previo roto.

## Criterios de aceptación

1. Un flujo con nodo `agendarCita` ofrece turnos reales (de la disponibilidad del/los abogado/s de la materia), el lead elige uno y se crea la cita; la conversación pasa a `agendada`.
2. `/agenda` lista las próximas citas y permite cancelar / marcar realizada.
3. Config admin: editar horario por abogado (días/franja/duración) y mapeo materia→abogado; los slots ofrecidos reflejan esa config.
4. Sin turnos → el bot deriva a humano (no se cuelga).
5. El nodo `agendarCita` está en la paleta del builder y es configurable.
6. Suite backend verde; nada previo roto.

## Fuera de alcance

- **P3b**: recordatorios escalonados, confirmación SÍ/NO/DUDA, no-show, lista de espera.
- Optimizador avanzado: balanceo de carga, tope diario, sede, franja preferida.
- Privacidad de workspaces por abogado (P2).
- Grilla semanal de calendario (vista agenda/lista en P3a).
- Reprogramación por el lead, multi-timezone, citas recurrentes.
- Constraint DB de unicidad de slot (chequeo en código por ahora).
