# Spec — Módulo Agenda + nodo `agendarCita` (P3a con scoping por usuario)

**Fecha:** 2026-06-11
**Estado:** Aprobado (brainstorming)
**Branch:** `main` (post-merge de `motor-flujos-builder`)
**Supersede:** `2026-06-10-agendamiento-p3a-design.md` — este spec lo absorbe completo y le
suma el **scoping admin/agente** que P3a había diferido a P2.

## Contexto

El producto capta y califica leads (motor de flujos + IA), pero hoy solo **deriva a humano**;
no agenda. Este módulo es el núcleo de "cerrar la entrevista": un lead calificado, dentro de un
flujo, llega a un nodo `agendarCita` → el bot le ofrece **turnos reales libres** → el lead elige
uno → se crea la cita y la conversación pasa a `agendada`. Un panel `/agenda` muestra las citas.

**Cambio respecto a P3a:** se incluye el scoping por usuario desde el arranque. El admin ve y
gestiona **todas** las agendas; cada agente (abogado) ve **solo su propia** agenda y autogestiona
**su propia** disponibilidad. No se difiere a P2.

Sigue **fuera de alcance** (P3b / futuro): recordatorios escalonados, confirmación SÍ/NO/DUDA,
no-show, lista de espera, optimizador avanzado (balanceo/tope diario/franja preferida),
reprogramación por el lead, grilla semanal de calendario, multi-timezone, citas recurrentes,
constraint DB de unicidad de slot (se chequea en código).

## Decisiones cerradas (brainstorming)

- **Disponibilidad:** horario semanal recurrente **por abogado** + duración de slot. Slots libres
  calculados al vuelo (horario − citas tomadas).
- **Optimizador:** solo `materia → abogado`. Balanceo / tope / sede / franja diferidos.
- **UI:** vista agenda/**lista** de próximas citas (no grilla semanal).
- **Booking determinista:** el lead elige un número; el nodo parsea sin LLM.
- **Scoping (nuevo):** admin = todo; agente = su agenda (ver + cancelar/realizar las suyas) +
  **su propia** disponibilidad (editar su horario + duración de slot). Mapeo materia→abogado y
  edición de disponibilidad ajena = solo admin.

## Componentes

### 1. Datos (migración nueva)

**`appointments`** (adapta el scaffolding existente — hoy `status` text + `googleEventId`):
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
Cambios vs actual: `status` text→enum `appt_status`; `+durationMin`; `+canceledAt`; `−googleEventId`.

**`agent_availability`** (nueva) — horario semanal por abogado:
```ts
export const agentAvailability = pgTable('agent_availability', {
  id: uuid('id').defaultRandom().primaryKey(),
  agentId: uuid('agent_id').notNull().references(() => users.id),
  weekday: integer('weekday').notNull(),    // 0=Dom .. 6=Sáb
  startMin: integer('start_min').notNull(), // minutos desde medianoche (540 = 09:00)
  endMin: integer('end_min').notNull(),     // 1080 = 18:00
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

**Timezone:** Argentina, fija. `offices.timezone` (default `America/Argentina/Buenos_Aires`) para
construir los `scheduledAt`. Dep nueva: **`luxon`** (DST-safe).

### 2. Cálculo de slots — `scheduling/slots.ts`

```ts
export interface Slot { agentId: string; agentNombre: string; office: Office; scheduledAt: string /* ISO */ }
export interface FindSlotsInput { materia: Materia | null; daysAhead?: number; limit?: number }
export async function findSlots(input: FindSlotsInput, data: SchedulingData): Promise<Slot[]>;
```
Lógica (función pura sobre datos inyectados, testeable):
1. **Abogados elegibles** = `materia_abogado` para `input.materia`. Sin mapeo (o materia null) →
   todos los agentes activos (fallback, nunca dead-end).
2. Por abogado: en los próximos `daysAhead` (default 14) días, tomar su `agent_availability` del
   weekday, generar slots de `slotDurationMin` desde `startMin` a `endMin`, descartar los que se
   solapan con una `appointment` no cancelada y los que caen en el pasado.
3. Mezclar slots de todos los elegibles, ordenar por `scheduledAt`, devolver los primeros `limit`
   (default 5). Cada slot lleva `agentId` + `office` (la del abogado: `users.office`).

Usa luxon en la tz de la oficina.

### 3. Nodo `agendarCita` (executor) + Action `bookSlot`

**ExecutorContext gana un port de lectura** (`engine/flow/types.ts`):
```ts
export interface SchedulingPort { findSlots(input: FindSlotsInput): Promise<Slot[]> }
// en ExecutorContext: scheduling?: SchedulingPort;
```
`FlowPolicy` lo inyecta (impl Drizzle en prod; fake en tests), igual que `aiClientFactory`.

**Action nueva** (`engine/policy.ts`) — la ESCRITURA va por Action (el processor hace el DB write):
```ts
| { kind: 'bookSlot'; agentId: string | null; office: Office; scheduledAt: string; durationMin: number }
```

**Executor `agendarCitaExec`** (`engine/flow/executors/agendar-cita.ts`), modelo resuming:
- **1ª visita** (`!resuming`): `slots = await ctx.scheduling.findSlots({ materia: conversation.materia, daysAhead, limit: slotsToOffer })`.
  - Sin slots → `{ actions: [{reply: 'No tengo turnos disponibles ahora, te contacta un asesor.'}, {handoff}], end: true }`.
  - Con slots → reply numerado (1..N con fecha/hora/abogado/sede), `context: { offeredSlots: slots }`, `waitForInput: true`.
- **Resume**: parsea el número de `ctx.input` contra `ctx.context.offeredSlots`.
  - Válido → `{ actions: [ {bookSlot del slot elegido}, {reply confirmación} ] }` (sin waitForInput).
  - Inválido → reply "Respondé con el número del turno" + `waitForInput: true` (conserva offeredSlots).

**Processor** (`engine/processor.ts`): nueva rama en el switch de actions:
```ts
case 'bookSlot': {
  // anti doble-booking (MVP): re-chequear que el slot siga libre
  const taken = await db.select().from(appointments).where(/* agentId + scheduledAt, status != cancelada */);
  if (taken.length) { patch.replyExtra = 'Ese turno se ocupó recién, elegí otro.'; break; } // re-ofrece próximo turno
  await db.insert(appointments).values({
    conversationId: convId, contactId: conv.contactId, agentId: a.agentId,
    office: a.office, scheduledAt: new Date(a.scheduledAt), durationMin: a.durationMin, status: 'pendiente',
  });
  patch.status = 'agendada';
  patch.assignedAgentId = a.agentId ?? patch.assignedAgentId;
  break;
}
```

### 4. Backend — rutas

**`modules/appointments/routes.ts`:**
- `GET /appointments?agentId=&from=` → próximas citas (join contact + agente), orden por fecha.
  **Scoping:** admin → todas (respeta `?agentId` si viene); agente → **forzado** a
  `agentId == req.user.id` (ignora `?agentId` ajeno). Permiso `agenda:view`.
- `POST /appointments/:id/cancel` → status `cancelada` + `canceledAt`.
- `POST /appointments/:id/complete` → status `realizada`.
  **Scoping cancel/complete:** admin → cualquiera; agente → solo si `appointment.agentId == req.user.id`
  (si no, **403**). Permiso `agenda:manageOwn`.

**`modules/scheduling/routes.ts`:**
- `GET /scheduling/agents` → agentes con su `slotDurationMin`, availability y materias.
  **Scoping:** admin → todos; agente → **solo su propia** fila.
- `PUT /scheduling/agents/:agentId/availability` → reemplaza `agent_availability` del abogado
  (+ `slotDurationMin`). **Scoping:** admin → cualquier `:agentId`; agente → solo si
  `:agentId == req.user.id` (acepta literal `self`); si no, **403**. Permiso `agenda:manageOwn`.
- `PUT /scheduling/materia-map` → reemplaza el mapeo `materia_abogado` completo. **Solo admin**
  (`config:global`).

Registrar ambos módulos en `app.ts`.

### 5. Permisos — `shared/permissions.ts`

Agregar a `ACTIONS`: `'agenda:view'`, `'agenda:manageOwn'`. Ambas en `AGENT_ALLOWED` (el agente las
tiene; el filtrado por `self` lo hace la ruta con `req.user.id`+rol). `agenda:manageOwn` para
acciones sobre las **propias** citas y la **propia** disponibilidad. Editar disponibilidad ajena y
`materia-map` quedan detrás de `config:global` (admin). `can(admin, *)` = true ya cubre admin.

### 6. Panel

Ruta `/agenda` (reemplaza el stub `<StubPage title="Agenda / Citas" />`). La ve admin y agente.
Contenido por rol; dos tabs/secciones: **Citas** y **Disponibilidad**.

**`features/agenda/AgendaPage.tsx`** — tab Citas, lista de próximas citas (no grilla):
- Columnas: fecha/hora · lead · abogado · sede · estado (chip). Acciones por fila: **Cancelar**,
  **Marcar realizada** (deshabilitadas si no es propia y no es admin — aunque el backend ya scopea).
- **Admin:** todas + filtro por abogado (dropdown). **Agente:** solo las suyas (sin filtro).

**`features/agenda/SchedulingConfig.tsx`** — tab Disponibilidad:
- **Agente:** editor de **su** horario — checkboxes Lun-Dom + franja desde/hasta + duración de slot
  → `PUT /scheduling/agents/self/availability`. No ve a otros ni el materia-map.
- **Admin:** mismo editor con selector de abogado (cualquiera) + panel de mapeo **materia→abogado**
  (grilla materia × abogado, checkboxes) → `PUT /scheduling/materia-map`.

Clientes: `agendaApi.ts` (list/cancel/complete), `schedulingApi.ts` (getAgents/putAvailability/putMateriaMap).

**Seed** (`db/seed.ts`): para los agentes sembrados, `agent_availability` Lun-Vie 9-18
(weekday 1-5, 540-1080) + `slotDurationMin` 30 → hay slots desde el arranque. Mapeo
materia→abogado opcional (sin mapeo = todos elegibles).

### 7. Nodo en el builder

`agendarCita` al `nodeCatalog` (categoría **Legal**, `defaultData: { daysAhead: 14, slotsToOffer: 5 }`)
+ caso en `NodeConfigPanel` (inputs `daysAhead` / `slotsToOffer`). Executor registrado en
`bootstrap.ts`. La materia viene de `conversation.materia` (nodos previos), no se configura en el nodo.

## Flujo de datos

1. Lead en un flujo llega al nodo `agendarCita` (tras setMateria/aiAgent que fijó la materia).
2. Executor pide slots al `SchedulingPort` → ofrece N turnos numerados → espera.
3. Lead responde "2" → executor parsea → Action `bookSlot`.
4. Processor (re-chequea libre →) inserta `appointment` (pendiente) + `status='agendada'` + asigna abogado.
5. Reply de confirmación al lead. La cita aparece en `/agenda` (del abogado asignado y del admin).

## Manejo de errores

- Sin slots → mensaje + handoff (no dead-end).
- Elección inválida → re-pregunta, conserva la oferta.
- Solape/carrera: el processor re-chequea que el slot siga libre antes de insertar; si fue tomado,
  no inserta y re-ofrece en el próximo turno (MVP; constraint único parcial = futuro).
- `findSlots` sin elegibles ni fallback (no hay agentes activos) → sin slots → handoff.
- Agente intenta acción sobre cita/availability ajena → **403** (enforced en ruta).

## Testing

- **Unit — slots:** horario − citas; respeta `slotDurationMin`; elegibilidad por materia (mapeados;
  fallback todos); descarta pasado; ordena y limita.
- **Unit — `agendarCitaExec`:** oferta (reply numerado + context offeredSlots + wait); resume válido
  → Action bookSlot con el slot correcto; resume inválido → re-pregunta; sin slots → handoff.
- **Unit — processor bookSlot:** inserta + status agendada + asigna abogado; slot ya tomado → no duplica.
- **Scoping (nuevo):** GET /appointments como agente → solo `agentId==self`; agente cancela/realiza
  cita ajena → 403; agente edita availability ajena → 403; agente edita la propia → OK;
  `materia-map` no-admin → 403; admin ve/edita todo.
- **Integración — rutas:** GET lista; cancel/complete cambian status; config PUT availability/
  materia-map persisten.
- **E2e:** flujo con `agendarCita` (seed availability) → webhook elige número → cita creada y
  `conversations.status='agendada'`. SIM de canales.
- Suite completa verde; nada previo roto.

## Criterios de aceptación

1. Un flujo con nodo `agendarCita` ofrece turnos reales (disponibilidad del/los abogado/s de la
   materia), el lead elige uno, se crea la cita y la conversación pasa a `agendada`.
2. `/agenda` lista próximas citas y permite cancelar / marcar realizada.
3. **Admin** ve **todas** las agendas (filtro por abogado); **agente** ve **solo la suya**.
4. **Agente** edita **su propia** disponibilidad (horario + duración); no puede tocar la de otros
   ni el mapeo materia→abogado (403).
5. Admin edita disponibilidad de cualquier abogado y el mapeo materia→abogado; los slots ofrecidos
   reflejan esa config.
6. Sin turnos → el bot deriva a humano (no se cuelga).
7. El nodo `agendarCita` está en la paleta del builder y es configurable (días / turnos a ofrecer).
8. Suite backend verde; nada previo roto.

## Fuera de alcance

- **P3b:** recordatorios escalonados, confirmación SÍ/NO/DUDA, no-show, lista de espera.
- Optimizador avanzado (balanceo, tope diario, sede, franja preferida).
- Grilla semanal de calendario (acá vista lista).
- Reprogramación por el lead, multi-timezone, citas recurrentes.
- Constraint DB de unicidad de slot (chequeo en código por ahora).
- Privacidad total de workspaces (P2): este spec cubre el scoping de **agenda**; el scoping global
  del resto del panel (inbox, intake) sigue siendo P2.
