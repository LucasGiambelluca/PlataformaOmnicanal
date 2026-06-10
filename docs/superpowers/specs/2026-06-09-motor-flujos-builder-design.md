# Spec — P1: Motor de flujos + builder visual

**Fecha:** 2026-06-09
**Estado:** Aprobado (brainstorming)
**Fase:** P1 de 4 (ver decomposición del pivote 2026-06-09)
**Branch sugerido:** `motor-flujos-builder` (sale de `main`; el branch `sub-proyecto-4-agendamiento` queda obsoleto por el pivote)

## Contexto y motivación

El proyecto es un CRM legal omnicanal que ingesta leads calificados, agenda citas entre
abogados, manda recordatorios y auto-crea expedientes. Hoy la lógica conversacional vive
**en código** (`engine/stub-policy.ts` y `engine/ai-policy.ts`), no editable por el cliente.

El pivote (2026-06-09) decide reemplazar esa lógica hardcodeada por un **builder visual de
flujos en el panel**: el estudio arma y edita sus flujos de atención sin tocar código. El
motor de referencia es el proyecto `Sotcksystem` (ReactFlow + `FlowEngine` TS + executors
pluggables + flujos como JSONB).

P1 es el núcleo del pivote: portar el motor, exponer el builder, y reemplazar la stub-policy
sin tirar nada de lo ya construido. Fases siguientes (fuera de este spec):
- **P2** — Roles Admin+Abogado + workspaces (scoping `abogado_id`), nodo `assignAbogado`.
- **P3** — Calendar nativo + optimizador + recordatorios, nodo `agendarCita`.
- **P4** — Expediente auto jubilaciones, nodo `crearExpediente`.

### Lo que NO se cambia

- Stack: Fastify + Drizzle + Postgres + Redis + BullMQ (backend), React19+Vite (panel).
- El processor `engine/processor.ts` (`step()`) y la máquina de estados `engine/machine.ts`.
- El contrato `Policy` / `PolicyDecision` / `Action` (`engine/policy.ts`).
- Los canales, webhooks, workers, y la IA de sub-proyecto 3 (se reabsorbe como nodo).

## El choque de modelos (la bisagra de P1)

| | `Policy.decide(ctx)` actual | `FlowEngine` de referencia |
|---|---|---|
| Modelo | **Sin estado** por llamada | **Con estado** por conversación |
| Entrada | `PolicyContext` (conversation, newMessages, history) | mensaje + sesión persistida |
| Salida | `Action[]` (el processor las ejecuta) | mensajes salientes + avance de nodo |
| Estado | Ninguno propio (lee `conversations`) | `current_node_id` + `context` por conversación |

`decide()` se llama una vez por lote de mensajes inbound (worker `ingest` → `step()`). El
`FlowEngine` mantiene "dónde estoy en el flujo". **`FlowPolicy` es el puente**: traduce el
modelo con estado del engine al contrato sin estado del seam, persistiendo el estado de
ejecución entre llamadas en una tabla nueva.

## Arquitectura

```
ingest worker (BullMQ)
   └─ step(convId, policy)            [engine/processor.ts — SIN CAMBIOS]
        └─ policy.decide(ctx)
             FlowPolicy.decide(ctx):   [NUEVO — engine/flow/flow-policy.ts]
               1. flow = dataSource.findActiveFlow(conversation.channel)
               2. exec = dataSource.getOrCreateExecution(conversation.id, flow.id)
               3. engine.advance(flow, exec, ctx.newMessages)   [FlowEngine portado]
                    → recorre nodos hasta wait_for_input / fin
                    → executors emiten outbound messages + node effects
               4. mapResult(engineResult) → Action[]
               5. dataSource.saveExecution(exec)   [persiste currentNodeId + context]
               6. return { actions }
        └─ ejecuta cada Action          [processor — SIN CAMBIOS]
```

### Selección de policy

`workers/runtime.ts` `selectPolicy()` gana una rama:

```
FLOW_ENABLED === 'true'  → FlowPolicy(drizzleDataSource, aiClient?)
else                     → config.aiEnabled ? createAiPolicy(...) : stubPolicy
```

`FLOW_ENABLED` es transitorio: red de seguridad durante la migración. Se quita al cerrar P1
cuando `FlowPolicy` sea la única policy.

## Componentes

### 1. Motor portado — `engine/flow/`

`FlowEngine` de Sotcksystem (`whatsapp-server/src/core/engine/flow.engine.ts`),
desacoplado de Supabase. Toda persistencia detrás de una interfaz:

```ts
// engine/flow/data-source.ts
export interface FlowDataSource {
  findActiveFlow(channel: Channel): Promise<FlowDefinition | null>;
  getOrCreateExecution(convId: string, flowId: string): Promise<FlowExecutionRow>;
  saveExecution(exec: FlowExecutionRow): Promise<void>;
}
```

- Implementación de producción: `DrizzleFlowDataSource` (queries a `flows` / `flow_executions`).
- Para tests: `InMemoryFlowDataSource`.
- El engine pierde su `import { supabase }`, su acceso a `products`, `draft_orders`, y su
  logging directo a `flow_logs` (el logging se reemplaza por el logger existente del proyecto).
- Límite anti-bucle del engine (`MAX_ITERATIONS=50`) se conserva.

**Executors portados (genéricos):** `message`, `question`, `condition`, `switch`,
`keyword`, `start`. (`timer`, `webhook`, `flowLink`, `textSplitter` quedaron **diferidos
a P1.5** — requieren ejecución asíncrona/job diferido que no encaja en un `decide()`
síncrono; ver plan. `handover` se cubre con el nodo legal `handoff`.)

**Executors descartados (e-commerce):** todos los de order/cart/stock/catalog/location/slot/
businessHours/report y servicios acoplados (`ProductService`, `LocationService`, etc.).

**Contrato de executor** (igual al de referencia, reusado tal cual):

```ts
export interface NodeExecutor {
  execute(data: any, context: ExecutionContext, engine: FlowEngine): Promise<NodeExecutionResult>;
  handleInput?(input: string, data: any, context: ExecutionContext): Promise<{
    updatedContext?: Partial<ExecutionContext>; messages?: string[]; isValidInput?: boolean;
  }>;
}
export interface NodeExecutionResult {
  messages: OutboundMessage[];
  nextNodeId?: string | null;
  wait_for_input: boolean;
  updatedContext?: Partial<ExecutionContext>;
  conditionResult?: boolean | string;
}
```

### 2. Nodos legales — `engine/flow/executors/legal/`

Nuevos executors que emiten efectos mapeables a `Action` ya existentes. NO requieren infra
nueva. Cada uno setea un "node effect" que `FlowPolicy.mapResult` convierte a Action:

| Nodo | Efecto → Action |
|---|---|
| `setMateriaNode` | `{ kind: 'setMateria', materia }` |
| `setViabilidadNode` | `{ kind: 'setViabilidad', viabilidad }` |
| `setFollowUpNode` | `{ kind: 'setFollowUp', followUp }` |
| `setStateNode` | `{ kind: 'setState', state }` (validado por `machine.ts`) |
| `handoffNode` | `{ kind: 'handoff', reason }` |
| `closeNode` | `{ kind: 'close' }` |

Diferidos a fases futuras (no en P1): `assignAbogado` (P2), `agendarCita` (P3),
`crearExpediente` (P4).

### 3. Nodo AI-agent — `engine/flow/executors/ai-agent-node.ts`

Reabsorbe la IA de sub-proyecto 3. El executor llama `AiClient.classify({ systemPrompt,
history, currentTurn })` (interfaz existente en `ai/types.ts`) y escribe el resultado
(materia / viabilidad / followUp / decision) a `context.variables`. Nodos `condition`/`switch`
downstream ramifican según esas variables.

- `AiClient` se inyecta a `FlowPolicy` (igual que `createAiPolicy` recibe el client hoy).
- **P1: `history` va vacío** (el nodo clasifica solo el turno actual); alimentar historial
  de conversación al classify queda para P2.
- Sin `OPENAI_API_KEY` / `AI_ENABLED=false`: el nodo degrada como hace `ai-policy` hoy
  (handoff con mensaje de derivación) o el flujo simplemente no usa el nodo.
- Reusa `enrich()`, `buildSystemPrompt()`, `ClassificationSchema` del módulo `ai/`.

### 4. Puente — `engine/flow/flow-policy.ts`

`createFlowPolicy(dataSource: FlowDataSource, aiClient?: AiClient): Policy`.

`mapResult(engineResult, conversation)` traduce:
- cada `OutboundMessage` → `{ kind: 'reply', text }`
- cada node effect legal → su Action correspondiente (tabla arriba)
- preserva el orden en que el engine los emitió

Degradación: si el engine tira (flujo corrupto, nodo desconocido), `FlowPolicy` captura y
devuelve handoff con mensaje de derivación — mismo patrón defensivo que `ai-policy`.

### 5. CRUD de flujos — `modules/flows/`

REST registrado en `app.ts` (patrón `xxxRoutes(app)` existente). Permiso `config:global`
(ya existe, admin):
- `GET /flows` — lista
- `GET /flows/:id` — detalle
- `POST /flows` — crear
- `PUT /flows/:id` — actualizar (nodes/edges/viewport/trigger)
- `POST /flows/:id/activate` — marcar activo para su canal (desactiva otros del mismo canal)

Validación del grafo al guardar: existe nodo `start`, edges referencian nodos válidos,
tipos de nodo conocidos. Flujo inválido se rechaza con 422.

### 6. Builder en el panel

- Lib: `@xyflow/react` (ReactFlow v12 — soporta React 19; la referencia usa v11 con la
  API previa `reactflow`, se adapta a v12).
- Ruta nueva en el panel (admin), detrás del permiso `config:global`.
- Un componente custom por tipo de nodo del set P1 (genéricos + legales + ai-agent).
- Panel lateral de configuración por nodo (edita `node.data`).
- Serializa `{ nodes, edges }` y persiste vía el CRUD (viewport: pendiente, `fitView` compensa).
- Activación vía botón "Activar" (el canal viene del `trigger` del flujo). Selector de canal
  en UI y botón "crear flujo" desde el panel: mejora incremental post-P1 (la API ya lo soporta).

## Modelo de datos (Drizzle — migración nueva)

```ts
// flows
{
  id: uuid pk,
  name: text not null,
  trigger: jsonb not null,         // { channel: Channel, keyword?: string, type: 'channel'|'keyword'|'wildcard' }
  isActive: boolean default false,
  isDefault: boolean default false,
  nodes: jsonb not null,           // FlowNode[]
  edges: jsonb not null,           // FlowEdge[]
  viewport: jsonb,                 // { x, y, zoom }
  version: integer default 1,
  createdAt, updatedAt
}

// flow_executions
{
  id: uuid pk,
  conversationId: uuid -> conversations.id,
  flowId: uuid -> flows.id,
  currentNodeId: text not null,
  status: text default 'active',   // 'active' | 'completed' | 'error'
  context: jsonb not null default '{}',
  startedAt, lastActivityAt
}
```

Índices: `flows(isActive)` parcial, `flow_executions(conversationId)` para lookup por
conversación. Migración vía drizzle-kit en `packages/backend/drizzle/`.

### Selección de flujo activo

`findActiveFlow(channel)`: flujo `isActive` cuyo `trigger.channel` coincide; si no hay,
fallback al `isDefault`. Una conversación queda atada a un flujo vía su `flow_execution`
mientras esté `active` (no se re-evalúa el trigger en cada mensaje).

## Flujo de datos (mensaje inbound → respuesta)

1. Inbound llega por canal → se inserta en `messages`, encola `ingest`.
2. Worker `ingest` → `step(convId, FlowPolicy)`.
3. `step()` arma `PolicyContext` (conversation, newMessages, history) — sin cambios.
4. `FlowPolicy.decide`: carga flujo activo + ejecución, avanza el engine con los newMessages.
5. Engine recorre nodos desde `currentNodeId` hasta `wait_for_input` o fin; executors
   acumulan mensajes salientes y node effects; el engine actualiza `currentNodeId`+`context`.
6. `mapResult` → `Action[]`; `saveExecution` persiste el nuevo estado.
7. `step()` ejecuta las Actions: `reply` (inserta msg + encola outbound), `setMateria`/etc.
   (update conversations), `setState` (valida con `machine.ts`), `handoff`/`close`.

## Manejo de errores

- Flujo corrupto / nodo desconocido / engine throw → `FlowPolicy` captura → handoff +
  mensaje de derivación. La conversación pasa a humano, no se pierde.
- `flow_execution` en `status='error'` se marca para inspección; no bloquea nuevos inbounds
  (se puede reiniciar la ejecución).
- Validación de grafo en el CRUD evita guardar flujos rotos (422).
- Transición de estado inválida (`setState`) la rechaza `machine.ts` como hoy.

## Estrategia de testing

- **Unit — engine:** traversal (edges, branching STRICT, sinónimos booleanos), límite de
  iteraciones, wait_for_input.
- **Unit — executors:** cada executor portado (genéricos) + cada nodo legal (efecto correcto)
  + ai-agent (con `AiClient` stub).
- **Unit — puente:** `mapResult` (outbound→reply, efectos→Actions, orden), degradación a
  handoff.
- **Integración:** `DrizzleFlowDataSource` contra Postgres (compose).
- **E2e:** reusa el harness existente. **Flujo default seed** que reproduce el comportamiento
  de `stub-policy` (nuevo→calificando→viable/no_viable→agendando); los e2e de paridad pasan
  con `FLOW_ENABLED=true` igual que con la stub. `FLOW_ENABLED` se agrega al env de
  `vitest.config` (como `AI_ENABLED=false`).
- **Infra:** Docker Desktop (Postgres/Redis vía compose) arriba para integración/e2e.

## Flujo default (seed)

JSONB que reproduce `stub-policy.ts`:
`start → question(saludo) → ai-agent(clasifica materia/viabilidad)
→ switch(viabilidad) → [viable: setViabilidad+setState(viable)+message(ofrece cita)+setState(agendando)]
[no_viable: setViabilidad+setState(no_viable)+message+close] [hostil: handoff]`.

Sin `AI_ENABLED`, la variante de test usa nodos `keyword`/`condition` deterministas en lugar
del `ai-agent` (paridad con la lógica regex de la stub). Se siembra como `isDefault=true` vía
script de seed/migración.

## Criterios de aceptación P1

1. `FlowPolicy` enchufada en el seam; con `FLOW_ENABLED=true` y el flujo default, los e2e de
   paridad con `stub-policy` pasan.
2. Engine portado sin dependencias de Supabase; executors genéricos + legales + ai-agent
   con tests unitarios verdes.
3. Tablas `flows` / `flow_executions` migradas; `DrizzleFlowDataSource` con test de integración.
4. CRUD `modules/flows/` operativo bajo `config:global`, con validación de grafo.
5. Builder en el panel: crear/editar/activar un flujo, configurar nodos, persistir y que la
   conversación lo ejecute.
6. La IA de sub-proyecto 3 corre como nodo `ai-agent` dentro de un flujo.
7. Nada de lo previo (canales, processor, machine, IA) roto: suite completa verde.

## Fuera de alcance (P1)

- Nodos `assignAbogado`, `agendarCita`, `crearExpediente` (P2/P3/P4).
- Roles Admin+Abogado y scoping por `abogado_id` (P2).
- Calendar nativo, optimizador, recordatorios (P3).
- Expediente auto (P4).
- Versionado/historial de flujos, test-runner de flujos en el panel, plantillas de flujo.
- Quitar el flag `FLOW_ENABLED` y el código de stub/ai-policy (al cerrar P1, tarea de limpieza).
