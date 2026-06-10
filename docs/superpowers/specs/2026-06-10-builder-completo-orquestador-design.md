# Spec — P1.5: Builder completo + nodo orquestador IA

**Fecha:** 2026-06-10
**Estado:** Aprobado (brainstorming)
**Branch:** `motor-flujos-builder` (continúa sobre P1, aún sin mergear)
**Depende de:** P1 (motor de flujos + builder mínimo) — ver `2026-06-09-motor-flujos-builder-design.md`

## Contexto

P1 dejó un builder mínimo en `/flujos` (admin): lista flujos, mueve nodos, conecta edges,
Guardar/Activar. NO permite crear flujos, editar la config de los nodos, agregar nodos, ni
configurar el trigger/canal. Este sub-proyecto lo lleva a **paridad funcional de autoría**
con el bot-builder de Stocksystem, y suma el nodo que el cliente pidió como pieza central: un
**agente orquestador** (router de intenciones con su propia API key).

Las **conexiones reales a las plataformas** (credenciales WhatsApp/Meta/TikTok, adapters
reales) son un sub-proyecto SEPARADO (B), fuera de este spec.

## Decisiones cerradas (brainstorming)

- **Edición de nodos: panel lateral.** Click en un nodo → panel derecho con el form de ese
  tipo. El canvas muestra nodos como resumen. Un `NodeConfigPanel` con switch por tipo
  (menos código, extensible, estilo n8n/Make).
- **Agregar nodos: click en paleta → inserta al centro** del viewport (simple, mobile-ok).
- **Set de nodos: los 13 ejecutables de P1 + `aiOrchestrator` (nuevo).** Arquitectura
  extensible para sumar nodos a medida después.
- **Gestión de flujos: crear / borrar / renombrar + configurar trigger y canal.** Duplicar y
  export/import quedan FUERA (se suman fácil luego).
- **Orquestador = router de intenciones.** Config por nodo: `apiKey` (OpenAI) + `model` +
  `systemPrompt` + lista de `intents` + `outputVar?` + `temperature?`. Clasifica el mensaje
  del turno en UNA intención → el flujo ramifica por el handle de esa intención (+ `fallback`).
- **API key por nodo (campo password), proveedor OpenAI**, reusando el cliente del proyecto
  pero construido con la key del nodo.

## Arquitectura

```
Panel /flujos (admin)
  FlowBuilderPage  ── 3 paneles ──┐
    ├─ FlowSidebar     (lista flujos + paleta de nodos)
    ├─ ReactFlow canvas (nodos custom con handles dinámicos)
    └─ NodeConfigPanel  (form del nodo seleccionado, switch por tipo)
  FlowToolbar (nombre, trigger+canal, activo, Nuevo, Borrar, Guardar)
        │ flowsApi (REST)
        ▼
Backend modules/flows  (GET/POST/PUT/activate ya existen + DELETE nuevo)
Backend engine/flow/executors/ai-orchestrator.ts  (nuevo executor)
Backend ai/openai-client.ts  (factory por API key)
```

## Componentes — Backend

### 1. `DELETE /flows/:id` (modules/flows/routes.ts)

Endpoint nuevo, permiso `config:global`. Borra el flujo. Consideración: si tiene
`flow_executions` activas (FK), borrarlas en cascada o rechazar. **Decisión:** borrar primero
las `flow_executions` del flujo (las conversaciones en curso pierden su ejecución; al próximo
inbound `getOrCreateExecution` crea una nueva contra el flujo activo del canal). No se borra un
flujo `isActive` sin confirmación del front (el back permite borrar cualquiera; el front pide
confirmación). 404 si no existe.

### 2. Factory de cliente OpenAI por key (ai/openai-client.ts)

Hoy `createOpenAiClient()` construye el cliente desde `config` (env key + model). Agregar:

```ts
export function createOpenAiClientWith(opts: { apiKey: string; model?: string }): AiClient;
```

Mismo `AiClient` (classify/transcribe/describeImage) pero con la key/model provistos. No
loguear la key. Reusa la implementación interna; solo cambia el origen de credenciales.

### 3. `ExecutorContext` gana una factory (engine/flow/types.ts)

```ts
export interface ExecutorContext {
  // ...campos existentes (context, input, conversation, aiClient?, resuming)
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient;
}
```

`FlowPolicy` la inyecta (en prod = `createOpenAiClientWith`; en tests = fake). Permite que el
orquestador construya su cliente con la key del nodo, sin acoplar el executor al SDK.

### 4. `aiOrchestratorExec` (engine/flow/executors/ai-orchestrator.ts)

`node.data`: `{ apiKey: string, model?: string, systemPrompt: string,
intents: { handle: string; description: string }[], outputVar?: string, temperature?: number }`.

Comportamiento de `run`:
1. Si no hay `apiKey` o no hay `aiClientFactory` → `{ branch: 'fallback' }` (sin reventar).
2. Construir cliente: `ctx.aiClientFactory({ apiKey, model })`.
3. Pedir clasificación restringida: el LLM elige **exactamente uno** de los `intents[].handle`
   (structured output / enum de handles + `'fallback'`). El `systemPrompt` define el criterio;
   las `intents[].description` guían cada opción. Input = `ctx.input`.
4. `{ branch: chosenHandle, context: outputVar ? { [outputVar]: chosenHandle } : undefined }`.
5. Cualquier error (red, parse, key inválida) → `{ branch: 'fallback' }` (degradación silenciosa;
   el flujo decide qué hacer en `fallback` — típicamente un handoff).

El executor NO usa el `ClassificationSchema` legal de `aiAgent`; define su propio schema
dinámico (enum de los handles configurados). Registrarlo en `bootstrap.ts`.

El `aiAgent` actual (classify fijo a materia/viabilidad) **se mantiene sin cambios** — son dos
nodos distintos y claros.

### 5. Validación de grafo (modules/flows/validate.ts)

Extender `validateGraph`: `aiOrchestrator` debe tener `intents` no vacío y `handle`s únicos;
`switch`/`keyword` cases/groups con `handle`s únicos. (Errores agregados al array existente.)

## Componentes — Panel

`FlowBuilderPage` se refactoriza de un archivo a varios bajo `features/flows/`:

### `nodeCatalog.ts`
Metadatos declarativos de los 14 tipos (los 13 + aiOrchestrator): `{ type, label, category,
defaultData }`. Fuente única para paleta, config panel y creación de nodos. **Acá se suman
nodos a medida en el futuro** (una entrada + un caso en el config panel + el executor backend).

### `FlowSidebar.tsx`
Lista de flujos (seleccionar, indicador 🟢 activo, botón **Nuevo**) + **paleta** agrupada por
categoría; click en un tipo → callback `onAddNode(type)`.

### `nodeTypes.tsx` (upgrade del de P1)
Componentes de nodo que renderizan **handles dinámicos**:
- `condition`: 2 source handles fijos `true` / `false`.
- `switch`: un source handle por `data.cases[].handle` + `default`.
- `keyword`: un source handle por `data.groups[].handle` + `none`.
- `aiOrchestrator`: un source handle por `data.intents[].handle` + `fallback`.
- resto: un source handle default (los legales/message/question/aiAgent) — `close` sin source;
  `start` sin target.
Cada handle con label visible. El nodo muestra resumen de su `data`.

### `NodeConfigPanel.tsx`
Form del nodo seleccionado, switch por `type`. Campos:

| Tipo | Campos del form |
|---|---|
| message | `text` (textarea, soporta `{{var}}`) |
| question | `text` (textarea, vacío = solo espera), `varName` |
| condition | `varName`, `op` (select equals/not_equals/contains), `value` |
| switch | `varName` + lista editable de `cases {value, handle}` (add/remove) |
| keyword | lista editable de `groups {handle, patterns[]}` (add/remove grupo y patrón) |
| setMateria | `materia` (select del enum MATERIAS) |
| setViabilidad | `viabilidad` (select VIABILIDAD) |
| setFollowUp | `followUp` (select FOLLOW_UP) |
| setState | `state` (select CONV_STATE) |
| handoff | `reason` (input) |
| close / start | sin campos |
| aiAgent | sin campos (usa key de env, classify fijo) |
| aiOrchestrator | `apiKey` (password), `model` (input, default gpt-4o), `systemPrompt` (textarea), lista editable de `intents {handle, description}` (add/remove), `outputVar` (opcional), `temperature` (number opcional) |

Al editar un campo → actualiza `node.data` en el estado local (mutación inmutable de nodes).
Al **agregar/quitar una rama** (case/group/intent) → además limpia los edges cuyo `sourceHandle`
ya no existe (evita edges colgados; el engine los trataría como fin de flujo).

### `FlowToolbar.tsx`
Nombre (editable), **trigger+canal**: selector de canal (whatsapp/instagram/messenger/tiktok),
tipo (channel/keyword/wildcard), keyword (si aplica); toggle/btn **Activo** (→ `/activate`).
Botones **Nuevo** (crea flujo vacío con un nodo `start`, vía POST), **Borrar** (confirmación →
DELETE), **Guardar** (PUT). Muestra errores de validación del backend (400) inline.

### `flowsApi.ts` (extender)
Agregar `remove(id) → DELETE /flows/:id`. `create` ya existe (POST). El `FlowUpsert` ya omite
isActive/isDefault.

## Flujo de datos

- **Crear:** Nuevo → POST `/flows` con `{ name, trigger, nodes:[start], edges:[] }` → recarga
  lista, selecciona el nuevo.
- **Editar:** seleccionar flujo → GET `/flows/:id` → carga nodes/edges al canvas. Editar en
  canvas/panel muta estado local. Guardar → PUT.
- **Activar:** botón → POST `/flows/:id/activate` (desactiva otros del mismo canal).
- **Borrar:** confirmación → DELETE → recarga lista.
- **Ejecución (runtime):** sin cambios respecto a P1, salvo que `FlowPolicy` ahora inyecta
  `aiClientFactory` en el `ExecutorContext`, habilitando `aiOrchestrator`.

## Manejo de errores

- Validación de grafo en POST/PUT → 400 con mensaje; el toolbar lo muestra.
- Orquestador con key inválida / error de red → branch `fallback` (no rompe el turno).
- DELETE de flujo con ejecuciones activas → se borran las ejecuciones primero (cascada manual).
- El panel captura errores de API y los muestra; no rompe el canvas.

## Seguridad

⚠️ La `apiKey` del `aiOrchestrator` se guarda en `flows.nodes` (jsonb) en la DB en **texto
plano** y viaja al panel en GET `/flows/:id` (solo admin, `config:global`). Aceptable para
herramienta interna admin-only y es lo pedido. Mitigaciones en este alcance: **nunca** loguear
la key (ni en errores del executor — el `reason`/log no incluye `node.data`), campo password en
UI. Endurecimiento futuro (sub-proyecto B o después): mover keys a una tabla de credenciales
cifradas (AES-GCM) y referenciarlas por id desde el nodo.

## Testing

- **Unit — `aiOrchestratorExec`:** fake `aiClientFactory` → (a) clasifica en un intent → branch
  correcto + outputVar en context; (b) sin apiKey → branch `fallback`; (c) factory/cliente lanza
  → branch `fallback`; (d) la key NO aparece en ningún log/throw.
- **Unit — `validateGraph`:** orchestrator sin intents → error; handles duplicados → error.
- **Integración — `DELETE /flows/:id`:** borra flujo + sus ejecuciones; 404 si no existe; admin-only (403 agente).
- **Backend full suite verde** (nada de P1 roto).
- **Panel:** builder es UI interactiva → verificación manual (crear/editar/configurar nodo/
  agregar rama/conectar/guardar/activar/borrar). Tests unitarios de helpers puros si los hay
  (p.ej. limpieza de edges al quitar una rama).

## Criterios de aceptación

1. Desde el panel: crear un flujo nuevo, renombrarlo, configurar canal+trigger, activarlo, borrarlo.
2. Agregar nodos desde la paleta (los 14 tipos), conectarlos, y editar la config de cada uno en el panel lateral.
3. Nodos con ramas (condition/switch/keyword/aiOrchestrator) muestran un handle por rama; los edges se conectan a la rama correcta; quitar una rama limpia sus edges.
4. Crear un flujo con un `aiOrchestrator` (con apiKey + intents) que, en runtime (SIM de canales, OpenAI real), rutea el mensaje por la intención correcta. Verificable con un test del executor (cliente fake) + prueba manual.
5. `DELETE /flows/:id` operativo bajo `config:global`.
6. Suite backend verde; nada de P1 roto; la apiKey nunca se loguea.

## Fuera de alcance

- **Conexiones reales a plataformas** (credenciales WhatsApp/Meta/TikTok, adapters reales) → sub-proyecto B.
- Duplicar flujo, export/import JSON.
- Agente con tools multi-paso (solo router de intenciones).
- Nodos diferidos `timer`/`webhook`/`flowLink`/`textSplitter`.
- OAuth / Embedded Signup (sub-proyecto B, y aun ahí: manual primero).
