# Motor de Flujos + Builder Visual (P1) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reemplazar la lógica conversacional hardcodeada (`stub-policy`/`ai-policy`) por un motor de flujos editable desde un builder visual en el panel, enchufado en el seam `Policy.decide()` sin tocar el processor ni la máquina de estados.

**Architecture:** Un `FlowEngine` con estado (recorre nodos/edges, mantiene `current_node_id`+context por conversación en una tabla `flow_executions`) envuelto por `FlowPolicy implements Policy`, que traduce el modelo con estado del engine al contrato sin estado del seam. Los executors emiten directamente `Action[]` (el mismo tipo que ya consume el processor), así el mapeo es trivial. Flag `FLOW_ENABLED` permite coexistir con stub/IA durante la migración. La IA de sub-proyecto 3 se reabsorbe como un nodo `ai-agent`.

**Tech Stack:** TypeScript ESM (imports con `.js`), Fastify, Drizzle ORM + Postgres, BullMQ/Redis, Vitest (TDD, `fileParallelism:false`, DB real vía Docker compose), React 19 + Vite + react-router-dom, `@xyflow/react` (ReactFlow v12) para el builder.

---

## Scope note (leer antes de empezar)

El spec lista nodos genéricos `message/question/condition/keyword/switch/timer/webhook/handover/AI-agent`. Este plan implementa los **síncronos** que dan paridad con `stub-policy` y un builder útil:
`start`, `message`, `question`, `condition`, `switch`, `keyword`, + nodos legales (`setMateria`/`setViabilidad`/`setFollowUp`/`setState`/`handoff`/`close`) + `ai-agent`.

**Diferidos a un follow-up P1.5** (requieren ejecución asíncrona/externa que no encaja en una llamada síncrona de `decide()`): `timer` (necesita job diferido en BullMQ con re-entrada), `webhook` (I/O externo dentro de la policy), `flowLink`, `textSplitter`. Quedan documentados como tarea futura; no bloquean el objetivo de P1 (reemplazar la stub + builder operativo).

## File Structure

**`@pys/shared`** (tipos compartidos backend↔panel):
- Create: `packages/shared/src/flow.ts` — `FlowDefinition`, `FlowNode`, `FlowEdge`, `NODE_TYPES`, tipos de `data` por nodo.
- Modify: `packages/shared/src/index.ts` — re-export de `flow.ts`.

**Backend — datos:**
- Modify: `packages/backend/src/db/schema.ts` — tablas `flows`, `flowExecutions`.
- Create: `packages/backend/drizzle/0004_*.sql` — generada por drizzle-kit.

**Backend — engine:**
- Create: `packages/backend/src/engine/flow/types.ts` — `ExecutorContext`, `ExecutorResult`, `NodeExecutor`, `ExecutionState`.
- Create: `packages/backend/src/engine/flow/registry.ts` — registro tipo→executor.
- Create: `packages/backend/src/engine/flow/engine.ts` — `advance()` (traversal).
- Create: `packages/backend/src/engine/flow/executors/generic.ts` — start/message/question/condition/switch/keyword.
- Create: `packages/backend/src/engine/flow/executors/legal.ts` — setMateria/setViabilidad/setFollowUp/setState/handoff/close.
- Create: `packages/backend/src/engine/flow/executors/ai-agent.ts` — envuelve `AiClient`.
- Create: `packages/backend/src/engine/flow/data-source.ts` — interfaz `FlowDataSource` + `InMemoryFlowDataSource`.
- Create: `packages/backend/src/engine/flow/drizzle-data-source.ts` — `DrizzleFlowDataSource`.
- Create: `packages/backend/src/engine/flow/flow-policy.ts` — `createFlowPolicy()`.
- Modify: `packages/backend/src/workers/runtime.ts` — `selectPolicy()` con rama `FLOW_ENABLED`.
- Modify: `packages/backend/src/core/config.ts` — `flowEnabled`.

**Backend — CRUD:**
- Create: `packages/backend/src/modules/flows/validate.ts` — validación de grafo.
- Create: `packages/backend/src/modules/flows/routes.ts` — REST.
- Modify: `packages/backend/src/app.ts` — registrar `flowsRoutes`.

**Backend — seed:**
- Create: `packages/backend/src/db/flows/default-flow.ts` — flujo default (paridad stub).
- Modify: `packages/backend/src/db/seed.ts` — sembrar el flujo default.

**Panel:**
- Modify: `packages/panel/package.json` — dep `@xyflow/react`.
- Create: `packages/panel/src/features/flows/flowsApi.ts` — cliente API.
- Create: `packages/panel/src/features/flows/nodeTypes.tsx` — componentes de nodo.
- Create: `packages/panel/src/features/flows/FlowBuilderPage.tsx` — página builder.
- Modify: `packages/panel/src/app/router.tsx` — ruta `/flujos`.
- Modify: `packages/panel/src/app/AppLayout.tsx` — item de nav (adminOnly).

**Tests:** un archivo por unidad bajo `packages/backend/test/` y `packages/panel/src/features/flows/`.

---

## Preflight

- [ ] **Infra arriba.** Docker Desktop con Postgres+Redis (compose) corriendo — los tests de integración/e2e usan DB real.

Run: `docker compose up -d`
Expected: contenedores `postgres` y `redis` en estado `running`.

- [ ] **Suite verde antes de empezar.**

Run: `pnpm --filter @pys/backend test`
Expected: PASS (baseline; si algo falla, es preexistente — anotarlo, no arreglarlo acá).

---

## Task 1: Tipos de grafo en `@pys/shared`

**Files:**
- Create: `packages/shared/src/flow.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/test/flow.test.ts` (crear si no existe carpeta `test`; si shared no tiene runner, ver Step 2)

- [ ] **Step 1: Escribir los tipos**

`packages/shared/src/flow.ts`:

```ts
import type { Channel, ConvState, Materia, Viabilidad, FollowUp } from './enums.js';

export const NODE_TYPES = [
  'start', 'message', 'question', 'condition', 'switch', 'keyword',
  'setMateria', 'setViabilidad', 'setFollowUp', 'setState', 'handoff', 'close',
  'aiAgent',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export interface FlowNode {
  id: string;
  type: NodeType;
  data: Record<string, unknown>;
  position: { x: number; y: number };
}
export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
}
export interface FlowTrigger {
  channel: Channel;
  type: 'channel' | 'keyword' | 'wildcard';
  keyword?: string;
}
export interface FlowDefinition {
  id: string;
  name: string;
  trigger: FlowTrigger;
  isActive: boolean;
  isDefault: boolean;
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport?: { x: number; y: number; zoom: number };
  version: number;
}

/** Tipos de `data` esperados por executor (referencia para builder + validación). */
export interface MessageData { text: string }
export interface QuestionData { text: string; varName: string }
export interface ConditionData { varName: string; op: 'equals' | 'not_equals' | 'contains'; value: string }
export interface SwitchData { varName: string; cases: { value: string; handle: string }[] }
export interface KeywordData { groups: { handle: string; patterns: string[] }[] }
export interface SetMateriaData { materia: Materia }
export interface SetViabilidadData { viabilidad: Viabilidad }
export interface SetFollowUpData { followUp: FollowUp }
export interface SetStateData { state: ConvState }
export interface HandoffData { reason: string }
```

- [ ] **Step 2: Re-export y compilar**

En `packages/shared/src/index.ts` añadir (junto a los otros re-exports):

```ts
export * from './flow.js';
```

Run: `pnpm --filter @pys/shared build`
Expected: PASS (compila sin errores de tipo). Shared no tiene tests propios; la verificación es el typecheck.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/flow.ts packages/shared/src/index.ts
git commit -m "feat(flows): tipos de grafo de flujo en @pys/shared"
```

---

## Task 2: Tablas `flows` y `flow_executions`

**Files:**
- Modify: `packages/backend/src/db/schema.ts`
- Create (generada): `packages/backend/drizzle/0004_*.sql`

- [ ] **Step 1: Añadir tablas al schema**

Al final de `packages/backend/src/db/schema.ts` (después de `legalsurfOrders`):

```ts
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
```

Asegurar que `integer` está en el import de `drizzle-orm/pg-core` (línea 2). Si no está, añadirlo.

- [ ] **Step 2: Generar la migración**

Run: `pnpm --filter @pys/backend db:generate`
Expected: crea `packages/backend/drizzle/0004_*.sql` con `CREATE TABLE flows` y `CREATE TABLE flow_executions`. Verificar el SQL generado a ojo.

- [ ] **Step 3: Aplicar la migración**

Run: `pnpm --filter @pys/backend db:migrate`
Expected: aplica sin error. (Repetir tras `resetDb` no hace falta: `TRUNCATE` no borra estas tablas todavía — ver Task 9 Step 0 para añadirlas al reset.)

- [ ] **Step 4: Commit**

```bash
git add packages/backend/src/db/schema.ts packages/backend/drizzle
git commit -m "feat(flows): tablas flows y flow_executions (migracion 0004)"
```

---

## Task 3: Tipos del engine + registro de executors

**Files:**
- Create: `packages/backend/src/engine/flow/types.ts`
- Create: `packages/backend/src/engine/flow/registry.ts`

- [ ] **Step 1: Escribir los tipos del engine**

`packages/backend/src/engine/flow/types.ts`:

```ts
import type { Conversation } from '@pys/shared';
import type { FlowNode } from '@pys/shared';
import type { Action } from '../policy.js';
import type { AiClient } from '../../ai/types.js';

/** Estado de ejecución mutado por el engine y persistido entre turnos. */
export interface ExecutionState {
  currentNodeId: string | null;
  awaitingInput: boolean;
  status: 'active' | 'completed' | 'error';
  context: Record<string, unknown>;
}

export interface ExecutorContext {
  context: Record<string, unknown>;   // variables acumuladas del flujo
  input: string;                       // texto inbound concatenado del turno
  conversation: Conversation;
  aiClient?: AiClient;
  resuming: boolean;                   // true si re-entramos a un nodo que esperaba input
}

export interface ExecutorResult {
  actions?: Action[];                  // efectos a emitir (reply/setState/...)
  context?: Record<string, unknown>;   // patch a fusionar en el context
  branch?: string;                     // sourceHandle a seguir (condition/switch/keyword)
  waitForInput?: boolean;              // detener y esperar el próximo inbound
  end?: boolean;                       // terminar el flujo (close)
}

export interface NodeExecutor {
  type: string;
  run(node: FlowNode, ctx: ExecutorContext): Promise<ExecutorResult> | ExecutorResult;
}
```

- [ ] **Step 2: Escribir el registro (vacío por ahora)**

`packages/backend/src/engine/flow/registry.ts`:

```ts
import type { NodeExecutor } from './types.js';

const registry = new Map<string, NodeExecutor>();

export function register(executor: NodeExecutor): void {
  registry.set(executor.type, executor);
}
export function getExecutor(type: string): NodeExecutor {
  const e = registry.get(type);
  if (!e) throw new Error(`Unknown node type: ${type}`);
  return e;
}
export function clearRegistry(): void { registry.clear(); }
```

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @pys/backend typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/backend/src/engine/flow/types.ts packages/backend/src/engine/flow/registry.ts
git commit -m "feat(flows): tipos del engine y registro de executors"
```

---

## Task 4: Traversal del engine (`advance`)

**Files:**
- Create: `packages/backend/src/engine/flow/engine.ts`
- Test: `packages/backend/test/flow-engine.test.ts`

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-engine.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import type { FlowDefinition } from '@pys/shared';
import { advance } from '../src/engine/flow/engine.js';
import { register, clearRegistry } from '../src/engine/flow/registry.js';
import type { ExecutionState } from '../src/engine/flow/types.js';
import type { Conversation } from '@pys/shared';

const conv = { id: 'c1', state: 'nuevo' } as unknown as Conversation;
function freshState(): ExecutionState {
  return { currentNodeId: null, awaitingInput: false, status: 'active', context: {} };
}

beforeEach(() => {
  clearRegistry();
  register({ type: 'start', run: () => ({}) });
  register({ type: 'message', run: (n) => ({ actions: [{ kind: 'reply', text: n.data.text as string }] }) });
});

const flow: FlowDefinition = {
  id: 'f1', name: 'f', trigger: { channel: 'whatsapp', type: 'channel' },
  isActive: true, isDefault: true, version: 1,
  nodes: [
    { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
    { id: 'n1', type: 'message', data: { text: 'hola' }, position: { x: 0, y: 0 } },
  ],
  edges: [{ id: 'e0', source: 'n0', target: 'n1' }],
};

describe('flow engine advance', () => {
  it('arranca en start, fluye al message y emite reply', async () => {
    const state = freshState();
    const res = await advance(flow, state, '', conv);
    expect(res.actions).toContainEqual({ kind: 'reply', text: 'hola' });
    expect(state.status).toBe('completed');
  });

  it('lanza si excede el limite de iteraciones (ciclo)', async () => {
    const loop: FlowDefinition = { ...flow,
      nodes: [{ id: 'a', type: 'start', data: {}, position: { x: 0, y: 0 } }],
      edges: [{ id: 'e', source: 'a', target: 'a' }] };
    await expect(advance(loop, freshState(), '', conv)).rejects.toThrow(/max iterations/i);
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-engine`
Expected: FAIL (`advance` no existe).

- [ ] **Step 3: Implementar el engine**

`packages/backend/src/engine/flow/engine.ts`:

```ts
import type { Conversation, FlowDefinition, FlowNode } from '@pys/shared';
import type { Action } from '../policy.js';
import type { AiClient } from '../../ai/types.js';
import type { ExecutionState } from './types.js';
import { getExecutor } from './registry.js';

const MAX_ITERATIONS = 50;

function nodeById(flow: FlowDefinition, id: string): FlowNode | undefined {
  return flow.nodes.find((n) => n.id === id);
}
function startNode(flow: FlowDefinition): FlowNode | undefined {
  return flow.nodes.find((n) => n.type === 'start') ?? flow.nodes[0];
}
function findNext(flow: FlowDefinition, nodeId: string, branch?: string): FlowNode | undefined {
  const edges = flow.edges.filter((e) => e.source === nodeId);
  const edge = branch != null
    ? edges.find((e) => e.sourceHandle === branch)
    : edges.find((e) => e.sourceHandle == null) ?? edges[0];
  return edge ? nodeById(flow, edge.target) : undefined;
}

/** Recorre el flujo desde el estado actual; muta `state`; devuelve las Actions del turno. */
export async function advance(
  flow: FlowDefinition,
  state: ExecutionState,
  input: string,
  conversation: Conversation,
  aiClient?: AiClient,
): Promise<{ actions: Action[]; status: ExecutionState['status'] }> {
  let node = state.currentNodeId ? nodeById(flow, state.currentNodeId) : startNode(flow);
  if (!node) throw new Error('flow has no start node');
  let resuming = state.awaitingInput;
  const actions: Action[] = [];
  let context = { ...state.context };

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const res = await getExecutor(node.type).run(node, { context, input, conversation, aiClient, resuming });
    if (res.actions) actions.push(...res.actions);
    if (res.context) context = { ...context, ...res.context };
    resuming = false;

    if (res.waitForInput) {
      state.currentNodeId = node.id;
      state.awaitingInput = true;
      state.context = context;
      return { actions, status: 'active' };
    }
    if (res.end) {
      state.currentNodeId = node.id;
      state.awaitingInput = false;
      state.context = context;
      state.status = 'completed';
      return { actions, status: 'completed' };
    }
    const next = findNext(flow, node.id, res.branch);
    if (!next) {
      state.currentNodeId = node.id;
      state.awaitingInput = false;
      state.context = context;
      state.status = 'completed';
      return { actions, status: 'completed' };
    }
    node = next;
  }
  throw new Error('flow exceeded max iterations');
}
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flow-engine`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/flow/engine.ts packages/backend/test/flow-engine.test.ts
git commit -m "feat(flows): traversal del engine con limite de iteraciones"
```

---

## Task 5: Executors genéricos

**Files:**
- Create: `packages/backend/src/engine/flow/executors/generic.ts`
- Test: `packages/backend/test/flow-generic.test.ts`

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-generic.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { startExec, messageExec, questionExec, conditionExec, switchExec, keywordExec } from '../src/engine/flow/executors/generic.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';

const conv = { id: 'c1', state: 'nuevo' } as unknown as Conversation;
function ctx(p: Partial<ExecutorContext>): ExecutorContext {
  return { context: {}, input: '', conversation: conv, resuming: false, ...p };
}
function node(type: string, data: Record<string, unknown>): FlowNode {
  return { id: 'n', type: type as FlowNode['type'], data, position: { x: 0, y: 0 } };
}

describe('executors genericos', () => {
  it('message emite reply interpolando {{var}}', async () => {
    const r = await messageExec.run(node('message', { text: 'hola {{nombre}}' }), ctx({ context: { nombre: 'Ana' } }));
    expect(r.actions).toEqual([{ kind: 'reply', text: 'hola Ana' }]);
  });
  it('question primera visita emite texto y espera input', async () => {
    const r = await questionExec.run(node('question', { text: '¿materia?', varName: 'q' }), ctx({ resuming: false }));
    expect(r.waitForInput).toBe(true);
    expect(r.actions).toEqual([{ kind: 'reply', text: '¿materia?' }]);
  });
  it('question al resumir guarda el input en la var y avanza', async () => {
    const r = await questionExec.run(node('question', { text: '¿materia?', varName: 'q' }), ctx({ resuming: true, input: 'jubilacion' }));
    expect(r.waitForInput).toBeFalsy();
    expect(r.context).toEqual({ q: 'jubilacion' });
  });
  it('condition contains ramifica true/false', async () => {
    const t = await conditionExec.run(node('condition', { varName: 'q', op: 'contains', value: 'jub' }), ctx({ context: { q: 'jubilacion' } }));
    expect(t.branch).toBe('true');
    const f = await conditionExec.run(node('condition', { varName: 'q', op: 'contains', value: 'xyz' }), ctx({ context: { q: 'jubilacion' } }));
    expect(f.branch).toBe('false');
  });
  it('switch ramifica por case y cae a default', async () => {
    const d = node('switch', { varName: 'm', cases: [{ value: 'art', handle: 'art' }] });
    expect((await switchExec.run(d, ctx({ context: { m: 'art' } }))).branch).toBe('art');
    expect((await switchExec.run(d, ctx({ context: { m: 'otro' } }))).branch).toBe('default');
  });
  it('keyword ramifica por grupo de patrones y cae a none', async () => {
    const d = node('keyword', { groups: [{ handle: 'rechazo', patterns: ['no gracias', '^no\\b'] }] });
    expect((await keywordExec.run(d, ctx({ input: 'no gracias' }))).branch).toBe('rechazo');
    expect((await keywordExec.run(d, ctx({ input: 'dale' }))).branch).toBe('none');
  });
  it('start no emite nada', async () => {
    expect(await startExec.run(node('start', {}), ctx({}))).toEqual({});
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-generic`
Expected: FAIL (módulo no existe).

- [ ] **Step 3: Implementar los executors genéricos**

`packages/backend/src/engine/flow/executors/generic.ts`:

```ts
import type { NodeExecutor } from '../types.js';

function interpolate(text: string, context: Record<string, unknown>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(context[k] ?? ''));
}

export const startExec: NodeExecutor = { type: 'start', run: () => ({}) };

export const messageExec: NodeExecutor = {
  type: 'message',
  run: (node, ctx) => ({ actions: [{ kind: 'reply', text: interpolate(String(node.data.text ?? ''), ctx.context) }] }),
};

export const questionExec: NodeExecutor = {
  type: 'question',
  run: (node, ctx) => {
    if (!ctx.resuming) {
      return { actions: [{ kind: 'reply', text: interpolate(String(node.data.text ?? ''), ctx.context) }], waitForInput: true };
    }
    const varName = String(node.data.varName ?? 'answer');
    return { context: { [varName]: ctx.input } };
  },
};

export const conditionExec: NodeExecutor = {
  type: 'condition',
  run: (node, ctx) => {
    const v = String(ctx.context[String(node.data.varName)] ?? '').toLowerCase();
    const val = String(node.data.value ?? '').toLowerCase();
    const op = String(node.data.op ?? 'equals');
    let ok = false;
    if (op === 'equals') ok = v === val;
    else if (op === 'not_equals') ok = v !== val;
    else if (op === 'contains') ok = v.includes(val);
    return { branch: ok ? 'true' : 'false' };
  },
};

export const switchExec: NodeExecutor = {
  type: 'switch',
  run: (node, ctx) => {
    const v = String(ctx.context[String(node.data.varName)] ?? '');
    const cases = (node.data.cases as { value: string; handle: string }[] | undefined) ?? [];
    const match = cases.find((c) => c.value === v);
    return { branch: match ? match.handle : 'default' };
  },
};

export const keywordExec: NodeExecutor = {
  type: 'keyword',
  run: (node, ctx) => {
    const groups = (node.data.groups as { handle: string; patterns: string[] }[] | undefined) ?? [];
    const input = ctx.input.toLowerCase();
    for (const g of groups) {
      if (g.patterns.some((p) => new RegExp(p, 'i').test(input))) return { branch: g.handle };
    }
    return { branch: 'none' };
  },
};
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flow-generic`
Expected: PASS (7 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/flow/executors/generic.ts packages/backend/test/flow-generic.test.ts
git commit -m "feat(flows): executors genericos (message/question/condition/switch/keyword)"
```

---

## Task 6: Executors legales

**Files:**
- Create: `packages/backend/src/engine/flow/executors/legal.ts`
- Test: `packages/backend/test/flow-legal.test.ts`

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-legal.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { setMateriaExec, setViabilidadExec, setFollowUpExec, setStateExec, handoffExec, closeExec } from '../src/engine/flow/executors/legal.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';

const conv = { id: 'c1', state: 'calificando' } as unknown as Conversation;
const ctx: ExecutorContext = { context: {}, input: '', conversation: conv, resuming: false };
function node(type: string, data: Record<string, unknown>): FlowNode {
  return { id: 'n', type: type as FlowNode['type'], data, position: { x: 0, y: 0 } };
}

describe('executors legales', () => {
  it('setMateria emite Action setMateria', async () => {
    expect((await setMateriaExec.run(node('setMateria', { materia: 'jubilaciones' }), ctx)).actions)
      .toEqual([{ kind: 'setMateria', materia: 'jubilaciones' }]);
  });
  it('setViabilidad emite Action setViabilidad', async () => {
    expect((await setViabilidadExec.run(node('setViabilidad', { viabilidad: 'media' }), ctx)).actions)
      .toEqual([{ kind: 'setViabilidad', viabilidad: 'media' }]);
  });
  it('setFollowUp emite Action setFollowUp', async () => {
    expect((await setFollowUpExec.run(node('setFollowUp', { followUp: 'interesado' }), ctx)).actions)
      .toEqual([{ kind: 'setFollowUp', followUp: 'interesado' }]);
  });
  it('setState emite Action setState', async () => {
    expect((await setStateExec.run(node('setState', { state: 'viable' }), ctx)).actions)
      .toEqual([{ kind: 'setState', state: 'viable' }]);
  });
  it('handoff emite Action handoff', async () => {
    expect((await handoffExec.run(node('handoff', { reason: 'listo' }), ctx)).actions)
      .toEqual([{ kind: 'handoff', reason: 'listo' }]);
  });
  it('close emite Action close y marca end', async () => {
    const r = await closeExec.run(node('close', {}), ctx);
    expect(r.actions).toEqual([{ kind: 'close' }]);
    expect(r.end).toBe(true);
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-legal`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`packages/backend/src/engine/flow/executors/legal.ts`:

```ts
import type { Materia, Viabilidad, FollowUp, ConvState } from '@pys/shared';
import type { NodeExecutor } from '../types.js';

export const setMateriaExec: NodeExecutor = {
  type: 'setMateria',
  run: (node) => ({ actions: [{ kind: 'setMateria', materia: node.data.materia as Materia }] }),
};
export const setViabilidadExec: NodeExecutor = {
  type: 'setViabilidad',
  run: (node) => ({ actions: [{ kind: 'setViabilidad', viabilidad: node.data.viabilidad as Viabilidad }] }),
};
export const setFollowUpExec: NodeExecutor = {
  type: 'setFollowUp',
  run: (node) => ({ actions: [{ kind: 'setFollowUp', followUp: node.data.followUp as FollowUp }] }),
};
export const setStateExec: NodeExecutor = {
  type: 'setState',
  run: (node) => ({ actions: [{ kind: 'setState', state: node.data.state as ConvState }] }),
};
export const handoffExec: NodeExecutor = {
  type: 'handoff',
  run: (node) => ({ actions: [{ kind: 'handoff', reason: String(node.data.reason ?? 'handoff') }] }),
};
export const closeExec: NodeExecutor = {
  type: 'close',
  run: () => ({ actions: [{ kind: 'close' }], end: true }),
};
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flow-legal`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/flow/executors/legal.ts packages/backend/test/flow-legal.test.ts
git commit -m "feat(flows): executors legales (mapean a Actions existentes)"
```

---

## Task 7: Executor `ai-agent`

**Files:**
- Create: `packages/backend/src/engine/flow/executors/ai-agent.ts`
- Test: `packages/backend/test/flow-ai-agent.test.ts`

El nodo llama `AiClient.classify` (reusa `enrich`/`buildSystemPrompt`/`ClassificationSchema` del módulo `ai/`) y escribe `materia`/`viabilidad`/`followUp`/`decision` al context para que nodos `switch`/`condition` downstream ramifiquen. Sin `aiClient` → emite handoff (degradación, igual patrón que `ai-policy`).

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-ai-agent.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { aiAgentExec } from '../src/engine/flow/executors/ai-agent.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';
import type { AiClient, Classification } from '../src/ai/types.js';

const conv = { id: 'c1', state: 'calificando' } as unknown as Conversation;
const fakeClassification: Classification = { materia: 'transito', viabilidad: 'media', followUp: 'interesado', decision: 'offer_meeting', clarifyText: null, reason: 'test' };
const fakeClient: AiClient = {
  classify: async () => fakeClassification,
  transcribe: async () => '', describeImage: async () => '',
};
function node(): FlowNode { return { id: 'n', type: 'aiAgent', data: {}, position: { x: 0, y: 0 } }; }

describe('aiAgent executor', () => {
  it('clasifica y escribe materia/viabilidad/decision al context', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'me chocaron', conversation: conv, resuming: false, aiClient: fakeClient };
    const r = await aiAgentExec.run(node(), ctx);
    expect(r.context).toMatchObject({ materia: 'transito', viabilidad: 'media', decision: 'offer_meeting' });
  });
  it('sin aiClient degrada a handoff', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false };
    const r = await aiAgentExec.run(node(), ctx);
    expect(r.actions?.some((a) => a.kind === 'handoff')).toBe(true);
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-ai-agent`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`packages/backend/src/engine/flow/executors/ai-agent.ts`:

```ts
import type { NodeExecutor } from '../types.js';
import { ClassificationSchema } from '../../../ai/types.js';
import { enrich } from '../../../ai/enrich.js';
import { buildSystemPrompt } from '../../../ai/prompts.js';
import { templates } from '../../../ai/templates.js';
import type { ChatTurn } from '../../../ai/types.js';

export const aiAgentExec: NodeExecutor = {
  type: 'aiAgent',
  async run(_node, ctx) {
    if (!ctx.aiClient) {
      return { actions: [{ kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason: 'ai_agent:no_client' }] };
    }
    try {
      const currentTurn = ctx.input;
      const history: ChatTurn[] = [];
      const systemPrompt = buildSystemPrompt(ctx.conversation);
      const raw = await ctx.aiClient.classify({ systemPrompt, history, currentTurn });
      const c = ClassificationSchema.parse(raw);
      return { context: { materia: c.materia, viabilidad: c.viabilidad, followUp: c.followUp, decision: c.decision, clarifyText: c.clarifyText ?? '' } };
    } catch (e) {
      const reason = `ai_agent_error:${e instanceof Error ? e.message : String(e)}`;
      return { actions: [{ kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason }] };
    }
  },
};
```

Nota: `enrich` se importa para uso futuro con multimedia; si el linter marca import sin uso, usar `enrich(ctx.aiClient, [])`-style o quitar el import — para P1 el `ai-agent` recibe texto ya enriquecido por el canal. Mantener el import solo si se usa; si no, eliminarlo de la lista.

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flow-ai-agent`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/flow/executors/ai-agent.ts packages/backend/test/flow-ai-agent.test.ts
git commit -m "feat(flows): executor ai-agent (envuelve la IA de sub-proyecto 3)"
```

---

## Task 8: `FlowDataSource` + impl en memoria + bootstrap del registro

**Files:**
- Create: `packages/backend/src/engine/flow/data-source.ts`
- Create: `packages/backend/src/engine/flow/bootstrap.ts`
- Test: `packages/backend/test/flow-data-source.test.ts`

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-data-source.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { FlowDefinition } from '@pys/shared';
import { InMemoryFlowDataSource } from '../src/engine/flow/data-source.js';

const flow: FlowDefinition = {
  id: 'f1', name: 'f', trigger: { channel: 'whatsapp', type: 'channel' },
  isActive: true, isDefault: true, version: 1, nodes: [], edges: [],
};

describe('InMemoryFlowDataSource', () => {
  it('encuentra el flujo activo por canal', async () => {
    const ds = new InMemoryFlowDataSource([flow]);
    expect((await ds.findActiveFlow('whatsapp'))?.id).toBe('f1');
    expect(await ds.findActiveFlow('instagram')).toBe(null);
  });
  it('crea y reusa la ejecucion por conversacion', async () => {
    const ds = new InMemoryFlowDataSource([flow]);
    const e1 = await ds.getOrCreateExecution('c1', 'f1');
    e1.currentNodeId = 'n5';
    await ds.saveExecution('c1', e1);
    const e2 = await ds.getOrCreateExecution('c1', 'f1');
    expect(e2.currentNodeId).toBe('n5');
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-data-source`
Expected: FAIL.

- [ ] **Step 3: Implementar interfaz + impl en memoria**

`packages/backend/src/engine/flow/data-source.ts`:

```ts
import type { Channel, FlowDefinition } from '@pys/shared';
import type { ExecutionState } from './types.js';

export interface FlowDataSource {
  findActiveFlow(channel: Channel): Promise<FlowDefinition | null>;
  getOrCreateExecution(conversationId: string, flowId: string): Promise<ExecutionState>;
  saveExecution(conversationId: string, state: ExecutionState): Promise<void>;
}

function emptyState(): ExecutionState {
  return { currentNodeId: null, awaitingInput: false, status: 'active', context: {} };
}

export class InMemoryFlowDataSource implements FlowDataSource {
  private execs = new Map<string, ExecutionState>();
  constructor(private flows: FlowDefinition[] = []) {}

  async findActiveFlow(channel: Channel): Promise<FlowDefinition | null> {
    const byChannel = this.flows.find((f) => f.isActive && f.trigger.channel === channel);
    if (byChannel) return byChannel;
    return this.flows.find((f) => f.isDefault) ?? null;
  }
  async getOrCreateExecution(conversationId: string, _flowId: string): Promise<ExecutionState> {
    let s = this.execs.get(conversationId);
    if (!s) { s = emptyState(); this.execs.set(conversationId, s); }
    return s;
  }
  async saveExecution(conversationId: string, state: ExecutionState): Promise<void> {
    this.execs.set(conversationId, state);
  }
}
```

- [ ] **Step 4: Bootstrap del registro (registra todos los executors una vez)**

`packages/backend/src/engine/flow/bootstrap.ts`:

```ts
import { register } from './registry.js';
import { startExec, messageExec, questionExec, conditionExec, switchExec, keywordExec } from './executors/generic.js';
import { setMateriaExec, setViabilidadExec, setFollowUpExec, setStateExec, handoffExec, closeExec } from './executors/legal.js';
import { aiAgentExec } from './executors/ai-agent.js';

let done = false;
export function registerExecutors(): void {
  if (done) return;
  [startExec, messageExec, questionExec, conditionExec, switchExec, keywordExec,
   setMateriaExec, setViabilidadExec, setFollowUpExec, setStateExec, handoffExec, closeExec,
   aiAgentExec].forEach(register);
  done = true;
}
```

- [ ] **Step 5: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flow-data-source`
Expected: PASS (2 tests).

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/engine/flow/data-source.ts packages/backend/src/engine/flow/bootstrap.ts packages/backend/test/flow-data-source.test.ts
git commit -m "feat(flows): FlowDataSource, impl en memoria y bootstrap del registro"
```

---

## Task 9: `DrizzleFlowDataSource`

**Files:**
- Create: `packages/backend/src/engine/flow/drizzle-data-source.ts`
- Modify: `packages/backend/test/helpers/db.ts` (añadir tablas al TRUNCATE)
- Test: `packages/backend/test/flow-drizzle-data-source.test.ts`

- [ ] **Step 0: Añadir las tablas nuevas al reset**

En `packages/backend/test/helpers/db.ts`, ampliar el `TRUNCATE`:

```ts
export async function resetDb(): Promise<void> {
  await sql`TRUNCATE TABLE
    flow_executions, flows,
    handoff_events, messages, intake_forms, appointments, legalsurf_orders,
    conversations, channel_identities, contacts, users, offices
    RESTART IDENTITY CASCADE`;
}
```

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-drizzle-data-source.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { db } from '../src/db/client.js';
import { flows, conversations, contacts, channelIdentities } from '../src/db/schema.js';
import { DrizzleFlowDataSource } from '../src/engine/flow/drizzle-data-source.js';
import { resetDb, closeDb } from './helpers/db.js';

async function seedConv(): Promise<string> {
  const [ct] = await db.insert(contacts).values({ displayName: 'Test' }).returning();
  const [ci] = await db.insert(channelIdentities).values({ contactId: ct!.id, channel: 'whatsapp', externalId: 'x1' }).returning();
  const [c] = await db.insert(conversations).values({ contactId: ct!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
  return c!.id;
}

beforeEach(async () => { await resetDb(); });
afterAll(async () => { await closeDb(); });

describe('DrizzleFlowDataSource', () => {
  it('findActiveFlow por canal y persiste/relee ejecucion', async () => {
    const [f] = await db.insert(flows).values({
      name: 'f', trigger: { channel: 'whatsapp', type: 'channel' }, isActive: true, isDefault: true,
      nodes: [], edges: [],
    }).returning();
    const ds = new DrizzleFlowDataSource();
    expect((await ds.findActiveFlow('whatsapp'))?.id).toBe(f!.id);

    const convId = await seedConv();
    const e1 = await ds.getOrCreateExecution(convId, f!.id);
    e1.currentNodeId = 'n9'; e1.context = { a: 1 };
    await ds.saveExecution(convId, e1);
    const e2 = await ds.getOrCreateExecution(convId, f!.id);
    expect(e2.currentNodeId).toBe('n9');
    expect(e2.context).toEqual({ a: 1 });
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-drizzle-data-source`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`packages/backend/src/engine/flow/drizzle-data-source.ts`:

```ts
import { and, eq } from 'drizzle-orm';
import type { Channel, FlowDefinition } from '@pys/shared';
import { db } from '../../db/client.js';
import { flows, flowExecutions } from '../../db/schema.js';
import type { FlowDataSource } from './data-source.js';
import type { ExecutionState } from './types.js';

function toFlowDef(row: typeof flows.$inferSelect): FlowDefinition {
  return {
    id: row.id, name: row.name, trigger: row.trigger as FlowDefinition['trigger'],
    isActive: row.isActive, isDefault: row.isDefault,
    nodes: row.nodes as FlowDefinition['nodes'], edges: row.edges as FlowDefinition['edges'],
    viewport: (row.viewport as FlowDefinition['viewport']) ?? undefined, version: row.version,
  };
}

export class DrizzleFlowDataSource implements FlowDataSource {
  async findActiveFlow(channel: Channel): Promise<FlowDefinition | null> {
    const active = await db.select().from(flows).where(eq(flows.isActive, true));
    const byChannel = active.find((f) => (f.trigger as FlowDefinition['trigger']).channel === channel);
    if (byChannel) return toFlowDef(byChannel);
    const [def] = await db.select().from(flows).where(eq(flows.isDefault, true));
    return def ? toFlowDef(def) : null;
  }

  async getOrCreateExecution(conversationId: string, flowId: string): Promise<ExecutionState> {
    const [row] = await db.select().from(flowExecutions)
      .where(and(eq(flowExecutions.conversationId, conversationId), eq(flowExecutions.status, 'active')));
    if (row) {
      return { currentNodeId: row.currentNodeId, awaitingInput: row.awaitingInput, status: row.status as ExecutionState['status'], context: row.context as Record<string, unknown> };
    }
    await db.insert(flowExecutions).values({ conversationId, flowId, context: {} });
    return { currentNodeId: null, awaitingInput: false, status: 'active', context: {} };
  }

  async saveExecution(conversationId: string, state: ExecutionState): Promise<void> {
    await db.update(flowExecutions)
      .set({ currentNodeId: state.currentNodeId, awaitingInput: state.awaitingInput, status: state.status, context: state.context, lastActivityAt: new Date() })
      .where(and(eq(flowExecutions.conversationId, conversationId), eq(flowExecutions.status, 'active')));
  }
}
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flow-drizzle-data-source`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/flow/drizzle-data-source.ts packages/backend/test/helpers/db.ts packages/backend/test/flow-drizzle-data-source.test.ts
git commit -m "feat(flows): DrizzleFlowDataSource y reset de tablas de flujo en tests"
```

---

## Task 10: `FlowPolicy` + wiring en `selectPolicy` + config/env

**Files:**
- Create: `packages/backend/src/engine/flow/flow-policy.ts`
- Modify: `packages/backend/src/core/config.ts`
- Modify: `packages/backend/src/workers/runtime.ts`
- Modify: `packages/backend/vitest.config.ts`
- Test: `packages/backend/test/flow-policy.test.ts`

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-policy.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import type { FlowDefinition, Conversation } from '@pys/shared';
import { createFlowPolicy } from '../src/engine/flow/flow-policy.js';
import { InMemoryFlowDataSource } from '../src/engine/flow/data-source.js';
import { registerExecutors } from '../src/engine/flow/bootstrap.js';

beforeEach(() => registerExecutors());

const conv = { id: 'c1', channel: 'whatsapp', state: 'nuevo' } as unknown as Conversation;
function msg(body: string) { return { id: 'm', conversationId: 'c1', direction: 'inbound', type: 'text', body, mediaUrl: null, externalId: null, status: 'received', senderAgentId: null, createdAt: '' } as never; }

const flow: FlowDefinition = {
  id: 'f1', name: 'saludo', trigger: { channel: 'whatsapp', type: 'channel' },
  isActive: true, isDefault: true, version: 1,
  nodes: [
    { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
    { id: 'n1', type: 'message', data: { text: 'Hola, contame tu caso' }, position: { x: 0, y: 0 } },
  ],
  edges: [{ id: 'e0', source: 'n0', target: 'n1' }],
};

describe('FlowPolicy', () => {
  it('ejecuta el flujo activo y devuelve las Actions', async () => {
    const policy = createFlowPolicy(new InMemoryFlowDataSource([flow]));
    const d = await policy.decide({ conversation: conv, newMessages: [msg('hola')] });
    expect(d.actions).toContainEqual({ kind: 'reply', text: 'Hola, contame tu caso' });
  });
  it('sin flujo activo no hace nada', async () => {
    const policy = createFlowPolicy(new InMemoryFlowDataSource([]));
    const d = await policy.decide({ conversation: conv, newMessages: [msg('hola')] });
    expect(d.actions).toEqual([]);
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flow-policy`
Expected: FAIL.

- [ ] **Step 3: Implementar `FlowPolicy`**

`packages/backend/src/engine/flow/flow-policy.ts`:

```ts
import type { Policy, PolicyContext, PolicyDecision } from '../policy.js';
import type { AiClient } from '../../ai/types.js';
import type { FlowDataSource } from './data-source.js';
import { advance } from './engine.js';
import { templates } from '../../ai/templates.js';

export function createFlowPolicy(dataSource: FlowDataSource, aiClient?: AiClient): Policy {
  return {
    async decide(ctx: PolicyContext): Promise<PolicyDecision> {
      const flow = await dataSource.findActiveFlow(ctx.conversation.channel);
      if (!flow) return { actions: [] };
      const state = await dataSource.getOrCreateExecution(ctx.conversation.id, flow.id);
      const input = ctx.newMessages.map((m) => m.body).join(' ');
      try {
        const { actions } = await advance(flow, state, input, ctx.conversation, aiClient);
        await dataSource.saveExecution(ctx.conversation.id, state);
        return { actions };
      } catch (e) {
        state.status = 'error';
        await dataSource.saveExecution(ctx.conversation.id, state);
        const reason = `flow_error:${e instanceof Error ? e.message : String(e)}`;
        return { actions: [{ kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason }] };
      }
    },
  };
}
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flow-policy`
Expected: PASS (2 tests).

- [ ] **Step 5: Config flag**

En `packages/backend/src/core/config.ts`, dentro del objeto `config`, añadir tras `aiEnabled`:

```ts
  // Motor de flujos (P1). Con FLOW_ENABLED=true, FlowPolicy reemplaza stub/IA.
  flowEnabled: process.env.FLOW_ENABLED === 'true',
```

- [ ] **Step 6: Wiring en `selectPolicy`**

En `packages/backend/src/workers/runtime.ts`, reemplazar `selectPolicy` y añadir imports:

```ts
import { createFlowPolicy } from '../engine/flow/flow-policy.js';
import { DrizzleFlowDataSource } from '../engine/flow/drizzle-data-source.js';
import { registerExecutors } from '../engine/flow/bootstrap.js';

/** FlowPolicy si FLOW_ENABLED; si no, aiPolicy con credenciales o el stub determinista. */
function selectPolicy(): Policy {
  if (config.flowEnabled) {
    registerExecutors();
    const aiClient = config.aiEnabled ? createOpenAiClient() : undefined;
    return createFlowPolicy(new DrizzleFlowDataSource(), aiClient);
  }
  return config.aiEnabled ? createAiPolicy(createOpenAiClient()) : stubPolicy;
}
```

- [ ] **Step 7: Env de tests**

En `packages/backend/vitest.config.ts`, dentro de `env`, añadir tras `AI_ENABLED: 'false',`:

```ts
      // FlowPolicy off por defecto en tests; los e2e de flujo lo activan por archivo.
      FLOW_ENABLED: 'false',
```

- [ ] **Step 8: Suite completa verde (nada roto)**

Run: `pnpm --filter @pys/backend test`
Expected: PASS (toda la suite; FlowPolicy off por defecto, comportamiento existente intacto).

- [ ] **Step 9: Commit**

```bash
git add packages/backend/src/engine/flow/flow-policy.ts packages/backend/src/core/config.ts packages/backend/src/workers/runtime.ts packages/backend/vitest.config.ts packages/backend/test/flow-policy.test.ts
git commit -m "feat(flows): FlowPolicy enchufada en selectPolicy tras flag FLOW_ENABLED"
```

---

## Task 11: CRUD de flujos (`modules/flows`)

**Files:**
- Create: `packages/backend/src/modules/flows/validate.ts`
- Create: `packages/backend/src/modules/flows/routes.ts`
- Modify: `packages/backend/src/app.ts`
- Test: `packages/backend/test/flows.routes.test.ts`

- [ ] **Step 1: Test de validación de grafo que falla**

`packages/backend/test/flows.routes.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { validateGraph } from '../src/modules/flows/validate.js';

const okNodes = [
  { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
  { id: 'n1', type: 'message', data: { text: 'hi' }, position: { x: 0, y: 0 } },
];
const okEdges = [{ id: 'e', source: 'n0', target: 'n1' }];

describe('validateGraph', () => {
  it('acepta un grafo con start y edges validos', () => {
    expect(validateGraph(okNodes as never, okEdges as never)).toEqual([]);
  });
  it('rechaza si no hay nodo start', () => {
    const errs = validateGraph([{ id: 'n1', type: 'message', data: {}, position: { x: 0, y: 0 } }] as never, []);
    expect(errs).toContain('falta nodo start');
  });
  it('rechaza edge que apunta a nodo inexistente', () => {
    const errs = validateGraph(okNodes as never, [{ id: 'e', source: 'n0', target: 'zzz' }] as never);
    expect(errs.some((e) => e.includes('zzz'))).toBe(true);
  });
  it('rechaza tipo de nodo desconocido', () => {
    const errs = validateGraph([{ id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } }, { id: 'n1', type: 'foo', data: {}, position: { x: 0, y: 0 } }] as never, []);
    expect(errs.some((e) => e.includes('foo'))).toBe(true);
  });
});
```

- [ ] **Step 2: Verificar que falla**

Run: `pnpm --filter @pys/backend test -- flows.routes`
Expected: FAIL.

- [ ] **Step 3: Implementar la validación**

`packages/backend/src/modules/flows/validate.ts`:

```ts
import { NODE_TYPES, type FlowNode, type FlowEdge } from '@pys/shared';

export function validateGraph(nodes: FlowNode[], edges: FlowEdge[]): string[] {
  const errors: string[] = [];
  if (!nodes.some((n) => n.type === 'start')) errors.push('falta nodo start');
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (!NODE_TYPES.includes(n.type)) errors.push(`tipo de nodo desconocido: ${n.type}`);
  }
  for (const e of edges) {
    if (!ids.has(e.source)) errors.push(`edge ${e.id}: source inexistente ${e.source}`);
    if (!ids.has(e.target)) errors.push(`edge ${e.id}: target inexistente ${e.target}`);
  }
  return errors;
}
```

- [ ] **Step 4: Verificar que pasa**

Run: `pnpm --filter @pys/backend test -- flows.routes`
Expected: PASS (4 tests).

- [ ] **Step 5: Implementar las rutas REST**

`packages/backend/src/modules/flows/routes.ts`:

```ts
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { desc, eq, and, ne } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { flows } from '../../db/schema.js';
import { requireCan } from '../../core/auth/middleware.js';
import { NotFound, BadRequest } from '../../core/errors.js';
import { validateGraph } from './validate.js';

const idParam = z.object({ id: z.string().uuid() });
const triggerSchema = z.object({
  channel: z.enum(['whatsapp', 'instagram', 'messenger', 'tiktok']),
  type: z.enum(['channel', 'keyword', 'wildcard']),
  keyword: z.string().optional(),
});
const nodeSchema = z.object({ id: z.string(), type: z.string(), data: z.record(z.unknown()), position: z.object({ x: z.number(), y: z.number() }) });
const edgeSchema = z.object({ id: z.string(), source: z.string(), target: z.string(), sourceHandle: z.string().nullable().optional() });
const upsertSchema = z.object({
  name: z.string().min(1),
  trigger: triggerSchema,
  nodes: z.array(nodeSchema),
  edges: z.array(edgeSchema),
  viewport: z.object({ x: z.number(), y: z.number(), zoom: z.number() }).optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

export async function flowsRoutes(app: FastifyInstance) {
  app.get('/flows', async (req) => {
    requireCan(req, 'config:global');
    return db.select().from(flows).orderBy(desc(flows.updatedAt));
  });

  app.get('/flows/:id', async (req) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const [f] = await db.select().from(flows).where(eq(flows.id, id));
    if (!f) throw NotFound();
    return f;
  });

  app.post('/flows', async (req) => {
    requireCan(req, 'config:global');
    const body = upsertSchema.parse(req.body);
    const errs = validateGraph(body.nodes as never, body.edges as never);
    if (errs.length) throw BadRequest(`Flujo inválido: ${errs.join('; ')}`);
    const [f] = await db.insert(flows).values({
      name: body.name, trigger: body.trigger, nodes: body.nodes, edges: body.edges,
      viewport: body.viewport, isActive: body.isActive ?? false, isDefault: body.isDefault ?? false,
    }).returning();
    return f;
  });

  app.put('/flows/:id', async (req) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const body = upsertSchema.parse(req.body);
    const errs = validateGraph(body.nodes as never, body.edges as never);
    if (errs.length) throw BadRequest(`Flujo inválido: ${errs.join('; ')}`);
    const [f] = await db.update(flows).set({
      name: body.name, trigger: body.trigger, nodes: body.nodes, edges: body.edges,
      viewport: body.viewport, updatedAt: new Date(),
    }).where(eq(flows.id, id)).returning();
    if (!f) throw NotFound();
    return f;
  });

  app.post('/flows/:id/activate', async (req) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const [target] = await db.select().from(flows).where(eq(flows.id, id));
    if (!target) throw NotFound();
    const ch = (target.trigger as { channel: string }).channel;
    // Desactiva otros flujos del mismo canal, activa este.
    const all = await db.select().from(flows).where(and(ne(flows.id, id), eq(flows.isActive, true)));
    for (const f of all) {
      if ((f.trigger as { channel: string }).channel === ch) {
        await db.update(flows).set({ isActive: false }).where(eq(flows.id, f.id));
      }
    }
    const [f] = await db.update(flows).set({ isActive: true }).where(eq(flows.id, id)).returning();
    return f;
  });
}
```

Nota: `BadRequest` ya existe en `core/errors.ts` (`HttpError` con `statusCode: 400`) — solo importarlo.

- [ ] **Step 6: Registrar en `app.ts`**

En `packages/backend/src/app.ts`: import `import { flowsRoutes } from './modules/flows/routes.js';` (junto a los otros) y `await app.register(flowsRoutes);` (tras `stubRoutes`).

- [ ] **Step 7: Verificar typecheck + suite**

Run: `pnpm --filter @pys/backend typecheck && pnpm --filter @pys/backend test -- flows.routes`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/backend/src/modules/flows packages/backend/src/app.ts packages/backend/test/flows.routes.test.ts packages/backend/src/core/errors.ts
git commit -m "feat(flows): CRUD de flujos con validacion de grafo (config:global)"
```

---

## Task 12: Flujo default (paridad stub) + e2e con `FLOW_ENABLED`

El flujo default reproduce `stub-policy` SIN IA (usa `keyword`/`condition` deterministas), para que los e2e de paridad pasen con `AI_ENABLED=false`. Lógica objetivo de la stub:
- `nuevo` → saluda, `setState calificando`.
- `calificando` + hostil → `setFollowUp hostil` + reply + `close`.
- `calificando` + rechazo → `setFollowUp rechazo` + reply + `close`.
- `calificando` + materia detectada → `setMateria` + `setViabilidad media` + `setFollowUp interesado` + `setState viable` + ofrece cita.
- `viable` + afirma → `setState agendando` + `handoff` + reply.

**Files:**
- Create: `packages/backend/src/db/flows/default-flow.ts`
- Modify: `packages/backend/src/db/seed.ts`
- Test: `packages/backend/test/flow-default.e2e.test.ts`

- [ ] **Step 1: Definir el flujo default**

`packages/backend/src/db/flows/default-flow.ts`. Construir el grafo con nodos del set P1. Como la stub ramifica por `conv.state`, el flujo arranca clasificando el input con `keyword` (materia/rechazo/hostil/afirma) y avanza. Diseño (un único flujo que, por turno, mira el input):

```ts
import type { FlowNode, FlowEdge, FlowTrigger } from '@pys/shared';

// Patrones tomados de stub-policy.ts (mantener en sync).
const MATERIA_PATTERNS = [
  { handle: 'jubilaciones', patterns: ['jubilaci', 'anses', 'moratoria'] },
  { handle: 'pension', patterns: ['pensi[oó]n'] },
  { handle: 'art', patterns: ['\\bart\\b', 'riesgo.*trabajo', 'accidente.*laboral'] },
  { handle: 'despidos', patterns: ['despid', 'indemniza', 'me echaron'] },
  { handle: 'transito', patterns: ['accidente', 'choque', 'tr[aá]nsito', 'me chocaron', 'siniestro'] },
  { handle: 'multas', patterns: ['multa'] },
  { handle: 'veraz', patterns: ['veraz', 'nosis', 'deuda', 'informe.*crediticio'] },
];

export const DEFAULT_FLOW_NODES: FlowNode[] = [
  { id: 'start', type: 'start', data: {}, position: { x: 0, y: 0 } },
  // Saludo inicial + pasa a calificando, luego espera el relato.
  { id: 'saludo', type: 'message', data: { text: 'Hola, soy el asistente de Prats & Simon Abogados. Contame brevemente tu consulta y te ayudo.' }, position: { x: 0, y: 80 } },
  { id: 'setCalificando', type: 'setState', data: { state: 'calificando' }, position: { x: 0, y: 160 } },
  { id: 'pregunta', type: 'question', data: { text: '', varName: 'relato' }, position: { x: 0, y: 240 } },
  // Clasifica el relato.
  { id: 'kwHostil', type: 'keyword', data: { groups: [{ handle: 'hostil', patterns: ['idiota', 'estafa', 'garca', 'forro', 'basura', 'chorr'] }] }, position: { x: 0, y: 320 } },
  { id: 'kwRechazo', type: 'keyword', data: { groups: [{ handle: 'rechazo', patterns: ['no me interesa', 'no gracias', '^no\\b', 'd[ée]jenme', 'ya lo resolv', 'ya resolv'] }] }, position: { x: 0, y: 400 } },
  { id: 'kwMateria', type: 'keyword', data: { groups: MATERIA_PATTERNS }, position: { x: 0, y: 480 } },
  // Ramas hostil / rechazo / viable / pedir más.
  { id: 'hostilFollow', type: 'setFollowUp', data: { followUp: 'hostil' }, position: { x: 200, y: 320 } },
  { id: 'hostilMsg', type: 'message', data: { text: 'Entiendo. Cerramos la conversación. Si necesitás ayuda, escribinos cuando quieras.' }, position: { x: 200, y: 360 } },
  { id: 'hostilClose', type: 'close', data: {}, position: { x: 200, y: 400 } },
  { id: 'rechazoFollow', type: 'setFollowUp', data: { followUp: 'rechazo' }, position: { x: 400, y: 400 } },
  { id: 'rechazoMsg', type: 'message', data: { text: 'Sin problema, gracias por escribirnos. Quedamos a disposición.' }, position: { x: 400, y: 440 } },
  { id: 'rechazoClose', type: 'close', data: {}, position: { x: 400, y: 480 } },
  { id: 'setMateriaNode', type: 'setMateria', data: { materia: '{{materia}}' }, position: { x: 600, y: 480 } }, // ver nota
  { id: 'setViab', type: 'setViabilidad', data: { viabilidad: 'media' }, position: { x: 600, y: 520 } },
  { id: 'interesado', type: 'setFollowUp', data: { followUp: 'interesado' }, position: { x: 600, y: 560 } },
  { id: 'setViable', type: 'setState', data: { state: 'viable' }, position: { x: 600, y: 600 } },
  { id: 'ofrece', type: 'message', data: { text: 'Tu caso parece viable. ¿Querés que coordinemos una cita con un asesor?' }, position: { x: 600, y: 640 } },
  // Espera la confirmación de cita.
  { id: 'preguntaCita', type: 'question', data: { text: '', varName: 'confirmacion' }, position: { x: 600, y: 700 } },
  { id: 'kwAfirma', type: 'keyword', data: { groups: [{ handle: 'afirma', patterns: ['\\bs[ií]\\b', 'dale', 'quiero', 'obvio', 'coordin', 'turno', 'cita', 'me interesa'] }] }, position: { x: 600, y: 760 } },
  { id: 'setAgendando', type: 'setState', data: { state: 'agendando' }, position: { x: 600, y: 820 } },
  { id: 'handoffCita', type: 'handoff', data: { reason: 'cliente listo para agendar' }, position: { x: 600, y: 860 } },
  { id: 'handoffMsg', type: 'message', data: { text: 'Perfecto, te paso con un asesor para coordinar el turno.' }, position: { x: 600, y: 900 } },
  { id: 'pedirMas', type: 'message', data: { text: '¿Podés contarme un poco más para entender tu caso?' }, position: { x: 800, y: 480 } },
];

export const DEFAULT_FLOW_EDGES: FlowEdge[] = [
  { id: 'e1', source: 'start', target: 'saludo' },
  { id: 'e2', source: 'saludo', target: 'setCalificando' },
  { id: 'e3', source: 'setCalificando', target: 'pregunta' },
  { id: 'e4', source: 'pregunta', target: 'kwHostil' },
  { id: 'e5', source: 'kwHostil', target: 'hostilFollow', sourceHandle: 'hostil' },
  { id: 'e6', source: 'kwHostil', target: 'kwRechazo', sourceHandle: 'none' },
  { id: 'e7', source: 'hostilFollow', target: 'hostilMsg' },
  { id: 'e8', source: 'hostilMsg', target: 'hostilClose' },
  { id: 'e9', source: 'kwRechazo', target: 'rechazoFollow', sourceHandle: 'rechazo' },
  { id: 'e10', source: 'kwRechazo', target: 'kwMateria', sourceHandle: 'none' },
  { id: 'e11', source: 'rechazoFollow', target: 'rechazoMsg' },
  { id: 'e12', source: 'rechazoMsg', target: 'rechazoClose' },
  // kwMateria: cualquier materia → rama viable; none → pedir más.
  ...MATERIA_PATTERNS.map((m, i) => ({ id: `em${i}`, source: 'kwMateria', target: 'setMateriaNode', sourceHandle: m.handle })),
  { id: 'emn', source: 'kwMateria', target: 'pedirMas', sourceHandle: 'none' },
  { id: 'e13', source: 'setMateriaNode', target: 'setViab' },
  { id: 'e14', source: 'setViab', target: 'interesado' },
  { id: 'e15', source: 'interesado', target: 'setViable' },
  { id: 'e16', source: 'setViable', target: 'ofrece' },
  { id: 'e17', source: 'ofrece', target: 'preguntaCita' },
  { id: 'e18', source: 'preguntaCita', target: 'kwAfirma' },
  { id: 'e19', source: 'kwAfirma', target: 'setAgendando', sourceHandle: 'afirma' },
  { id: 'e20', source: 'setAgendando', target: 'handoffCita' },
  { id: 'e21', source: 'handoffCita', target: 'handoffMsg' },
];

export const DEFAULT_FLOW_TRIGGER: FlowTrigger = { channel: 'whatsapp', type: 'channel' };
```

**Nota sobre `setMateria` dinámico:** el nodo `setMateria` con `data.materia` fijo no captura QUÉ materia detectó el `keyword`. Para paridad simple, en P1 el `setMateriaNode` setea `materia: 'general'` (el handoff y el flujo de cita no dependen de la materia exacta). Para capturar la materia exacta sería necesario un nodo que lea `branch`→context; queda como mejora menor. Ajustar `data.materia` a `'general'` y eliminar la interpolación `{{materia}}` (los executors legales no interpolan). **Decisión P1: `setMateriaNode.data = { materia: 'general' }`.**

- [ ] **Step 2: Sembrar el flujo default en `seed.ts`**

`seed.ts` es un script único `main()` que hace un `TRUNCATE` inicial (no incluye `flows`/`flow_executions`, así que el flujo default sobrevive entre seeds), inserta datos demo y termina con `console.log('seed OK'); await sql.end();`.

Ampliar el import de la línea 2 para incluir `flows`, añadir los imports del flujo default, e insertar el flujo default de forma idempotente **antes** de `console.log('seed OK')`:

```ts
// línea 2: ...intakeForms, offices, flows } from './schema.js';
import { DEFAULT_FLOW_NODES, DEFAULT_FLOW_EDGES, DEFAULT_FLOW_TRIGGER } from './flows/default-flow.js';
import { eq } from 'drizzle-orm';

// ...al final de main(), antes de console.log('seed OK'):
const [existingFlow] = await db.select().from(flows).where(eq(flows.isDefault, true));
if (!existingFlow) {
  await db.insert(flows).values({
    name: 'Flujo default (paridad stub)', trigger: DEFAULT_FLOW_TRIGGER,
    nodes: DEFAULT_FLOW_NODES, edges: DEFAULT_FLOW_EDGES, isActive: true, isDefault: true,
  });
}
```

- [ ] **Step 3: Test e2e de paridad que falla**

`packages/backend/test/flow-default.e2e.test.ts` (basado en `e2e.pipeline.test.ts`, pero con `FLOW_ENABLED` y FlowPolicy):

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { conversations, messages, flows } from '../src/db/schema.js';
import { resetDb } from './helpers/db.js';
import { redis } from '../src/core/redis.js';
import { closeQueues } from '../src/core/queue.js';
import { startWorkers, stopWorkers } from '../src/workers/runtime.js';
import { createFlowPolicy } from '../src/engine/flow/flow-policy.js';
import { DrizzleFlowDataSource } from '../src/engine/flow/drizzle-data-source.js';
import { registerExecutors } from '../src/engine/flow/bootstrap.js';
import { DEFAULT_FLOW_NODES, DEFAULT_FLOW_EDGES, DEFAULT_FLOW_TRIGGER } from '../src/db/flows/default-flow.js';

let app: FastifyInstance;
let workers: Awaited<ReturnType<typeof startWorkers>>;

async function clearDedup() { const k = await redis.keys('dedup:*'); if (k.length) await redis.del(...k); }
function wa(user: string, text: string) {
  const id = `wamid-${user}-${text.length}-${Date.now()}`;
  return { entry: [{ changes: [{ value: { contacts: [{ profile: { name: user }, wa_id: user }], messages: [{ from: user, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] } }] }] };
}
function waitFor(fn: () => Promise<boolean>, ms = 45000): Promise<void> {
  const start = Date.now();
  return new Promise((res, rej) => { const t = setInterval(async () => { if (await fn()) { clearInterval(t); res(); } else if (Date.now() - start > ms) { clearInterval(t); rej(new Error('timeout')); } }, 60); });
}
async function seedDefaultFlow() {
  await db.insert(flows).values({ name: 'default', trigger: DEFAULT_FLOW_TRIGGER, nodes: DEFAULT_FLOW_NODES, edges: DEFAULT_FLOW_EDGES, isActive: true, isDefault: true });
}

beforeAll(async () => {
  registerExecutors();
  app = await buildApp(); await app.ready();
  workers = startWorkers(createFlowPolicy(new DrizzleFlowDataSource()));
});
afterAll(async () => { await stopWorkers(workers); await app.close(); await redis.quit(); await closeQueues(); });
beforeEach(async () => { await resetDb(); await clearDedup(); await seedDefaultFlow(); });

describe('e2e flujo default (paridad stub)', () => {
  it('camino feliz: saluda, califica, ofrece cita y handoff', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli1', 'hola') });
    await waitFor(async () => (await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'))).length >= 1);
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli1', 'tuve un accidente de tránsito') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.state === 'viable'; });
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli1', 'sí, quiero una cita') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.status === 'abierta_humano'; });
    const [conv] = await db.select().from(conversations);
    expect(conv!.status).toBe('abierta_humano');
  });

  it('rechazo: termina cerrada', async () => {
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli2', 'hola') });
    await waitFor(async () => (await db.select().from(messages).where(eq(messages.direction, 'outbound_bot'))).length >= 1);
    await app.inject({ method: 'POST', url: '/webhooks/whatsapp', payload: wa('flowcli2', 'no gracias') });
    await waitFor(async () => { const [c] = await db.select().from(conversations); return c?.status === 'cerrada'; });
    const [conv] = await db.select().from(conversations);
    expect(conv!.followUp).toBe('rechazo');
  });
});
```

- [ ] **Step 4: Iterar hasta verde**

Run: `pnpm --filter @pys/backend test -- flow-default.e2e`
Expected: PASS. Si falla, depurar el grafo (orden de edges/handles, semántica resuming de `question`). Usar `superpowers:systematic-debugging`. Ajustar `default-flow.ts`, no los executors genéricos.

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/db/flows packages/backend/src/db/seed.ts packages/backend/test/flow-default.e2e.test.ts
git commit -m "feat(flows): flujo default con paridad stub y e2e con FlowPolicy"
```

---

## Task 13: Panel — dependencia + cliente API

**Files:**
- Modify: `packages/panel/package.json`
- Create: `packages/panel/src/features/flows/flowsApi.ts`

- [ ] **Step 1: Instalar `@xyflow/react`**

Run: `pnpm --filter @pys/panel add @xyflow/react`
Expected: añade la dep a `packages/panel/package.json` y actualiza el lockfile.

- [ ] **Step 2: Cliente API de flujos**

`packages/panel/src/features/flows/flowsApi.ts`:

```ts
import { api } from '../../lib/api.js';
import type { FlowDefinition } from '@pys/shared';

export type FlowRow = FlowDefinition & { createdAt: string; updatedAt: string };

export const flowsApi = {
  list: () => api.get<FlowRow[]>('/flows'),
  get: (id: string) => api.get<FlowRow>(`/flows/${id}`),
  create: (body: Partial<FlowDefinition>) => api.post<FlowRow>('/flows', body),
  update: (id: string, body: Partial<FlowDefinition>) => api.post<FlowRow>(`/flows/${id}`, body),
  activate: (id: string) => api.post<FlowRow>(`/flows/${id}/activate`),
};
```

Nota: el backend usa `PUT` para update; `api` no tiene `put`. Añadir `put` a `packages/panel/src/lib/api.ts`:

```ts
  put: <T>(p: string, b?: unknown) => req<T>('PUT', p, b),
```

Y en `flowsApi.update` usar `api.put`.

- [ ] **Step 3: Typecheck del panel**

Run: `pnpm --filter @pys/panel typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/panel/package.json packages/panel/src/features/flows/flowsApi.ts packages/panel/src/lib/api.ts pnpm-lock.yaml
git commit -m "feat(flows): dep @xyflow/react y cliente API de flujos en el panel"
```

---

## Task 14: Panel — página builder + nodos + ruta

UI sin TDD estricto (ReactFlow es interactivo); verificación manual. Mantener el componente acotado.

**Files:**
- Create: `packages/panel/src/features/flows/nodeTypes.tsx`
- Create: `packages/panel/src/features/flows/FlowBuilderPage.tsx`
- Modify: `packages/panel/src/app/router.tsx`
- Modify: `packages/panel/src/app/AppLayout.tsx`

- [ ] **Step 1: Componentes de nodo**

`packages/panel/src/features/flows/nodeTypes.tsx`: un componente genérico por tipo del set P1, mostrando `type` + un resumen de `data`. Ejemplo mínimo reutilizable:

```tsx
import { Handle, Position, type NodeProps } from '@xyflow/react';

function BaseNode({ data, label }: { data: Record<string, unknown>; label: string }) {
  return (
    <div style={{ background: '#fff', border: '1px solid var(--navy)', borderRadius: 8, padding: '8px 12px', fontSize: 12, minWidth: 140 }}>
      <Handle type="target" position={Position.Top} />
      <b style={{ color: 'var(--navy)' }}>{label}</b>
      <div style={{ color: '#555', marginTop: 4, whiteSpace: 'pre-wrap' }}>{JSON.stringify(data)}</div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

export const nodeTypes = {
  start: (p: NodeProps) => <BaseNode data={p.data} label="Inicio" />,
  message: (p: NodeProps) => <BaseNode data={p.data} label="Mensaje" />,
  question: (p: NodeProps) => <BaseNode data={p.data} label="Pregunta" />,
  condition: (p: NodeProps) => <BaseNode data={p.data} label="Condición" />,
  switch: (p: NodeProps) => <BaseNode data={p.data} label="Switch" />,
  keyword: (p: NodeProps) => <BaseNode data={p.data} label="Palabras clave" />,
  setMateria: (p: NodeProps) => <BaseNode data={p.data} label="Set Materia" />,
  setViabilidad: (p: NodeProps) => <BaseNode data={p.data} label="Set Viabilidad" />,
  setFollowUp: (p: NodeProps) => <BaseNode data={p.data} label="Set Seguimiento" />,
  setState: (p: NodeProps) => <BaseNode data={p.data} label="Set Estado" />,
  handoff: (p: NodeProps) => <BaseNode data={p.data} label="Derivar" />,
  close: (p: NodeProps) => <BaseNode data={p.data} label="Cerrar" />,
  aiAgent: (p: NodeProps) => <BaseNode data={p.data} label="Agente IA" />,
};
```

- [ ] **Step 2: Página builder**

`packages/panel/src/features/flows/FlowBuilderPage.tsx`: lista de flujos + canvas ReactFlow para el seleccionado, con botones Guardar/Activar. Estructura:

```tsx
import { useEffect, useState, useCallback } from 'react';
import { ReactFlow, Background, Controls, MiniMap, addEdge, useNodesState, useEdgesState, type Connection } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { flowsApi, type FlowRow } from './flowsApi.js';
import { nodeTypes } from './nodeTypes.jsx';
import { Button } from '../../ui/components.js';

export function FlowBuilderPage() {
  const [list, setList] = useState<FlowRow[]>([]);
  const [current, setCurrent] = useState<FlowRow | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  useEffect(() => { void flowsApi.list().then(setList); }, []);
  useEffect(() => {
    if (!current) return;
    setNodes(current.nodes.map((n) => ({ id: n.id, type: n.type, data: n.data, position: n.position })) as never);
    setEdges(current.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? undefined })) as never);
  }, [current, setNodes, setEdges]);

  const onConnect = useCallback((c: Connection) => setEdges((eds) => addEdge(c, eds)), [setEdges]);

  async function save() {
    if (!current) return;
    const body = {
      name: current.name, trigger: current.trigger,
      nodes: nodes.map((n) => ({ id: n.id, type: n.type, data: n.data, position: n.position })),
      edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null })),
    };
    const saved = await flowsApi.update(current.id, body as never);
    setCurrent(saved);
    setList(await flowsApi.list());
  }

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <div style={{ width: 220, borderRight: '1px solid #ddd', padding: 12, overflow: 'auto' }}>
        <h3 style={{ marginTop: 0 }}>Flujos</h3>
        {list.map((f) => (
          <div key={f.id} onClick={() => void flowsApi.get(f.id).then(setCurrent)}
            style={{ padding: 8, cursor: 'pointer', fontWeight: current?.id === f.id ? 700 : 400 }}>
            {f.name} {f.isActive ? '🟢' : ''}
          </div>
        ))}
      </div>
      <div style={{ flex: 1, position: 'relative' }}>
        {current && (
          <div style={{ position: 'absolute', top: 10, right: 10, zIndex: 5, display: 'flex', gap: 8 }}>
            <Button onClick={() => void save()}>Guardar</Button>
            <Button variant="ghost" onClick={() => void flowsApi.activate(current.id).then(() => flowsApi.list().then(setList))}>Activar</Button>
          </div>
        )}
        <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
          onConnect={onConnect} nodeTypes={nodeTypes} fitView>
          <Background /><Controls /><MiniMap />
        </ReactFlow>
      </div>
    </div>
  );
}
```

(Edición de `node.data` por panel lateral: mejora incremental; en P1 alcanza con crear/conectar nodos y editar el JSON del flujo vía API/seed. Documentar la limitación.)

- [ ] **Step 3: Ruta + nav**

En `packages/panel/src/app/router.tsx`: import `FlowBuilderPage` y añadir `{ path: 'flujos', element: <FlowBuilderPage /> }` a los children de `AppLayout`.

En `packages/panel/src/app/AppLayout.tsx`: importar un ícono (p. ej. `Workflow` de `lucide-react`) y añadir a `NAV` un item adminOnly:

```tsx
  { to: '/flujos', label: 'Flujos', icon: Workflow, adminOnly: true },
```

- [ ] **Step 4: Verificación manual**

Run: `pnpm --filter @pys/panel dev` (con backend arriba y `FLOW_ENABLED=true` en el worker)
Expected: como admin, `/flujos` lista el flujo default, lo abre en el canvas, permite Guardar/Activar sin error. (Login no-admin no ve el item de nav.)

- [ ] **Step 5: Commit**

```bash
git add packages/panel/src/features/flows packages/panel/src/app/router.tsx packages/panel/src/app/AppLayout.tsx
git commit -m "feat(flows): builder visual ReactFlow en el panel (ruta /flujos, admin)"
```

---

## Task 15: Cierre P1 — verificación integral

- [ ] **Step 1: Suite backend completa**

Run: `pnpm --filter @pys/backend test`
Expected: PASS (incluye los e2e legacy con stub Y el e2e de flujo default).

- [ ] **Step 2: Typecheck de todo el monorepo**

Run: `pnpm -r typecheck`
Expected: PASS.

- [ ] **Step 3: Verificación de criterios de aceptación del spec**

Revisar contra `docs/superpowers/specs/2026-06-09-motor-flujos-builder-design.md` §"Criterios de aceptación P1":
1. FlowPolicy en el seam + e2e de paridad verdes ✓ (Task 10, 12)
2. Engine sin Supabase + executors con tests ✓ (Task 4-9)
3. Tablas migradas + DrizzleFlowDataSource con integración ✓ (Task 2, 9)
4. CRUD bajo config:global con validación ✓ (Task 11)
5. Builder crea/edita/activa flujo ✓ (Task 14)
6. IA como nodo ai-agent ✓ (Task 7)
7. Nada previo roto ✓ (Task 15 Step 1)

- [ ] **Step 4: Commit de cierre (si quedaron ajustes)**

```bash
git commit -am "chore(flows): cierre P1 — suite verde, criterios de aceptación cubiertos"
```

---

## Tareas de limpieza (post-P1, no en este plan)

- Quitar `FLOW_ENABLED` y borrar `stub-policy.ts` + `ai-policy.ts` del runtime una vez validado en producción (la lógica de IA ya vive en `ai-agent` executor).
- Implementar nodos diferidos: `timer` (job BullMQ diferido + re-entrada), `webhook`, `flowLink`, `textSplitter`.
- Panel lateral de edición de `node.data` en el builder.
- Capturar la materia exacta en el flujo default (nodo que lea `branch`→context en vez de `materia:'general'`).
