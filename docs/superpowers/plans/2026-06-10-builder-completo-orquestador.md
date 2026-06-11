# Builder completo + nodo orquestador IA (P1.5) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Llevar el builder de `/flujos` a paridad de autoría (crear/borrar/renombrar flujos, configurar trigger+canal, paleta de nodos, panel lateral de config por nodo, handles de branching) y agregar el nodo `aiOrchestrator` (router de intenciones con API key OpenAI por nodo).

**Architecture:** Backend: nuevo executor `aiOrchestratorExec` que construye un cliente OpenAI con la key del nodo (factory inyectada en `ExecutorContext` por `FlowPolicy`); endpoint `DELETE /flows/:id`; validación de grafo extendida. Panel: `FlowBuilderPage` se refactoriza en sidebar (lista+paleta) + canvas (nodos con handles dinámicos) + `NodeConfigPanel` (form por tipo) + `FlowToolbar` (nombre/trigger/canal/activo/nuevo/borrar/guardar), con un `nodeCatalog` declarativo como fuente única de tipos.

**Tech Stack:** TypeScript ESM (imports `.js`), Fastify + Drizzle + Postgres, Vitest (TDD, `fileParallelism:false`, Docker PG/Redis), React 19 + Vite + `@xyflow/react` v12, `openai` SDK.

---

## Scope note

Este plan cubre SOLO el sub-proyecto A (builder + orquestador). Las conexiones reales a
plataformas (credenciales WhatsApp/Meta/TikTok) son el sub-proyecto B, fuera de este plan.

El nodo `aiAgent` existente (classify fijo materia/viabilidad) **no se toca** — `aiOrchestrator`
es un nodo nuevo y distinto.

## File Structure

**`@pys/shared`:**
- Modify: `packages/shared/src/flow.ts` — agregar `'aiOrchestrator'` a `NODE_TYPES` + `OrchestratorData`/`OrchestratorIntent`.

**Backend:**
- Modify: `packages/backend/src/engine/flow/types.ts` — `ExecutorContext.aiClientFactory`.
- Modify: `packages/backend/src/ai/openai-client.ts` — `createOpenAiClientWith({apiKey, model})`.
- Create: `packages/backend/src/engine/flow/executors/ai-orchestrator.ts` — `aiOrchestratorExec`.
- Modify: `packages/backend/src/engine/flow/bootstrap.ts` — registrar el orquestador.
- Modify: `packages/backend/src/engine/flow/flow-policy.ts` — aceptar e inyectar `aiClientFactory`.
- Modify: `packages/backend/src/workers/runtime.ts` — pasar la factory a `createFlowPolicy`.
- Modify: `packages/backend/src/modules/flows/validate.ts` — validar orquestador + handles únicos.
- Modify: `packages/backend/src/modules/flows/routes.ts` — `DELETE /flows/:id`.

**Panel:**
- Create: `packages/panel/src/features/flows/nodeCatalog.ts` — metadata declarativa de los 14 tipos.
- Modify: `packages/panel/src/features/flows/nodeTypes.tsx` — handles dinámicos por rama.
- Create: `packages/panel/src/features/flows/NodeConfigPanel.tsx` — form por tipo.
- Create: `packages/panel/src/features/flows/FlowToolbar.tsx` — nombre/trigger/canal/activo/nuevo/borrar/guardar.
- Create: `packages/panel/src/features/flows/edgeCleanup.ts` — helper puro: quita edges con handle inexistente.
- Modify: `packages/panel/src/features/flows/flowsApi.ts` — `remove(id)`.
- Modify: `packages/panel/src/features/flows/FlowBuilderPage.tsx` — integrar todo.

---

## Preflight

- [ ] **Infra + baseline.**

Run: `docker compose ps` (db+redis Up) y `pnpm --filter @pys/backend exec vitest run flow-` → flow-* verdes.
Expected: contenedores corriendo, suite de flujos verde (baseline P1).

---

## Task 1: Tipo `aiOrchestrator` en `@pys/shared`

**Files:**
- Modify: `packages/shared/src/flow.ts`

- [ ] **Step 1: Agregar el tipo a NODE_TYPES y los data types**

En `packages/shared/src/flow.ts`, en la const `NODE_TYPES` agregar `'aiOrchestrator'` al final del array (después de `'aiAgent'`):

```ts
export const NODE_TYPES = [
  'start', 'message', 'question', 'condition', 'switch', 'keyword',
  'setMateria', 'setViabilidad', 'setFollowUp', 'setState', 'handoff', 'close',
  'aiAgent', 'aiOrchestrator',
] as const;
```

Y al final del archivo, junto a los otros `*Data`:

```ts
export interface OrchestratorIntent { handle: string; description: string }
export interface OrchestratorData {
  apiKey: string;
  model?: string;
  systemPrompt: string;
  intents: OrchestratorIntent[];
  outputVar?: string;
  temperature?: number;
}
```

- [ ] **Step 2: Build**

Run: `pnpm --filter @pys/shared build`
Expected: PASS (sin errores de tipo).

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/flow.ts
git commit -m "feat(flows): tipo aiOrchestrator en @pys/shared"
```

---

## Task 2: Factory de cliente OpenAI por API key

**Files:**
- Modify: `packages/backend/src/ai/openai-client.ts`
- Test: `packages/backend/test/openai-client-factory.test.ts`

El cliente actual `createOpenAiClient()` toma la key de `config`. Agregamos
`createOpenAiClientWith({apiKey, model})` que usa la key provista. Refactor DRY: extraer la
construcción a una función interna que ambos usan.

- [ ] **Step 1: Test que falla**

`packages/backend/test/openai-client-factory.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { createOpenAiClientWith } from '../src/ai/openai-client.js';

describe('createOpenAiClientWith', () => {
  it('devuelve un AiClient con los metodos del contrato', () => {
    const client = createOpenAiClientWith({ apiKey: 'sk-test', model: 'gpt-4o' });
    expect(typeof client.classify).toBe('function');
    expect(typeof client.transcribe).toBe('function');
    expect(typeof client.describeImage).toBe('function');
  });
});
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run openai-client-factory`
Expected: FAIL (`createOpenAiClientWith` no existe).

- [ ] **Step 3: Refactor + nueva factory**

En `packages/backend/src/ai/openai-client.ts`, reemplazar la firma de `createOpenAiClient` por
una función interna parametrizable y dos exports. Reemplazar TODO el cuerpo de
`export function createOpenAiClient()` (líneas 22-66) por:

```ts
/** Construye un AiClient sobre OpenAI con credenciales/modelo explícitos. */
function buildClient(apiKey: string, model: string): AiClient {
  const client = new OpenAI({ apiKey, timeout: config.aiTimeoutMs });

  return {
    async classify(input: ClassifyInput): Promise<Classification> {
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: input.systemPrompt },
          ...input.history.map((t) => ({ role: t.role === 'user' ? ('user' as const) : ('assistant' as const), content: t.text })),
          { role: 'user', content: input.currentTurn },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'classification', strict: true, schema: CLASSIFICATION_SCHEMA },
        },
      });
      const content = res.choices[0]?.message.content ?? '';
      return ClassificationSchema.parse(JSON.parse(content));
    },

    async transcribe(audioUrl: string): Promise<string> {
      const resp = await fetch(audioUrl);
      if (!resp.ok) throw new Error(`fetch audio ${resp.status}`);
      const buf = Buffer.from(await resp.arrayBuffer());
      const file = await toFile(buf, 'audio.ogg');
      const res = await client.audio.transcriptions.create({ model: config.aiTranscribeModel, file });
      return res.text;
    },

    async describeImage(imageUrl: string): Promise<string> {
      const res = await client.chat.completions.create({
        model,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: 'Describí brevemente, en español, qué se ve en esta imagen para una consulta legal (documento, accidente, lesión, etc.).' },
            { type: 'image_url', image_url: { url: imageUrl } },
          ],
        }],
      });
      return res.choices[0]?.message.content ?? '';
    },
  };
}

/** Cliente OpenAI con credenciales del entorno (sub-proyecto 3). */
export function createOpenAiClient(): AiClient {
  return buildClient(config.openaiApiKey, config.aiModel);
}

/** Cliente OpenAI con credenciales explícitas (nodo aiOrchestrator: key por nodo). */
export function createOpenAiClientWith(opts: { apiKey: string; model?: string }): AiClient {
  return buildClient(opts.apiKey, opts.model ?? config.aiModel);
}
```

(Los imports y `CLASSIFICATION_SCHEMA` en la cabecera del archivo quedan igual.)

- [ ] **Step 4: Verificar PASS**

Run: `pnpm --filter @pys/backend exec vitest run openai-client-factory`
Expected: PASS.

- [ ] **Step 5: Typecheck (no rompió a quien usa createOpenAiClient)**

Run: `pnpm --filter @pys/backend typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/ai/openai-client.ts packages/backend/test/openai-client-factory.test.ts
git commit -m "feat(ai): factory createOpenAiClientWith para key por nodo"
```

---

## Task 3: `ExecutorContext.aiClientFactory`

**Files:**
- Modify: `packages/backend/src/engine/flow/types.ts`

- [ ] **Step 1: Agregar la factory opcional al contexto**

En `packages/backend/src/engine/flow/types.ts`, dentro de `ExecutorContext`, agregar tras `aiClient?`:

```ts
export interface ExecutorContext {
  context: Record<string, unknown>;
  input: string;
  conversation: Conversation;
  aiClient?: AiClient;
  /** Construye un AiClient con credenciales explícitas (nodo aiOrchestrator). */
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient;
  resuming: boolean;
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @pys/backend typecheck`
Expected: PASS (campo opcional; no rompe nada).

- [ ] **Step 3: Commit**

```bash
git add packages/backend/src/engine/flow/types.ts
git commit -m "feat(flows): ExecutorContext.aiClientFactory para clientes por nodo"
```

---

## Task 4: Executor `aiOrchestrator`

**Files:**
- Create: `packages/backend/src/engine/flow/executors/ai-orchestrator.ts`
- Test: `packages/backend/test/flow-ai-orchestrator.test.ts`

El executor pide al LLM que elija UNA intención de las configuradas y ramifica por su handle.
Reusa `AiClient.classify`: arma un `systemPrompt` que instruye a devolver, en el campo
`decision` del `Classification`, el handle elegido. PERO `classify` está atado al
`CLASSIFICATION_SCHEMA` legal (enum fijo de `decision`), así que NO sirve para handles
arbitrarios. **Decisión:** el orquestador NO usa `classify`; usa una llamada propia. Para
mantener el executor testeable sin acoplarlo al SDK, el cliente que construye la factory expone
`classify`, pero el orquestador necesita elegir entre handles dinámicos. Resolución simple y
testeable: el `AiClient` ya tiene `classify`, pero su schema es fijo. Entonces el orquestador
define su contrato mínimo propio sobre el cliente OpenAI directo NO — eso lo volvería no
testeable.

**Resolución definitiva (testeable):** ampliar `AiClient` con un método genérico
`chooseOne(input: { systemPrompt: string; userText: string; options: string[] }): Promise<string>`
que devuelve uno de `options`. Lo implementan ambas factories (OpenAI structured-output con enum
= options + 'fallback'); el fake de test lo implementa trivial. El orquestador llama
`chooseOne`. Esto mantiene el executor desacoplado del SDK y testeable.

### Task 4a: agregar `chooseOne` al contrato `AiClient`

**Files:**
- Modify: `packages/backend/src/ai/types.ts`
- Modify: `packages/backend/src/ai/openai-client.ts`

- [ ] **Step 1: Ampliar la interfaz `AiClient`**

En `packages/backend/src/ai/types.ts`, agregar a la interfaz `AiClient` (tras `describeImage`):

```ts
export interface ChooseOneInput { systemPrompt: string; userText: string; options: string[] }
```

y dentro de `interface AiClient { ... }`:

```ts
  /** Elige exactamente una de `options` (o 'fallback' si ninguna aplica). */
  chooseOne(input: ChooseOneInput): Promise<string>;
```

- [ ] **Step 2: Implementar `chooseOne` en `buildClient`**

En `packages/backend/src/ai/openai-client.ts`, dentro del objeto que devuelve `buildClient`,
agregar (tras `describeImage`):

```ts
    async chooseOne(input): Promise<string> {
      const options = [...input.options, 'fallback'];
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: input.systemPrompt },
          { role: 'user', content: input.userText },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'choice', strict: true,
            schema: {
              type: 'object', additionalProperties: false, required: ['choice'],
              properties: { choice: { type: 'string', enum: options } },
            },
          },
        },
      });
      const content = res.choices[0]?.message.content ?? '{}';
      const parsed = JSON.parse(content) as { choice?: string };
      return options.includes(parsed.choice ?? '') ? parsed.choice! : 'fallback';
    },
```

Importar el tipo si hace falta: la firma usa inferencia desde la interfaz, no requiere import
extra. Verificar que el objeto retornado sigue cumpliendo `AiClient` (typecheck lo valida).

- [ ] **Step 3: Typecheck**

Run: `pnpm --filter @pys/backend typecheck`
Expected: FAIL inicial si algún fake de `AiClient` en tests no implementa `chooseOne`. Buscar
fakes: `packages/backend/test/flow-ai-agent.test.ts` define `fakeClient`/`failing` — agregarles
`chooseOne: async () => 'fallback'`. Re-typecheck → PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/backend/src/ai/types.ts packages/backend/src/ai/openai-client.ts packages/backend/test/flow-ai-agent.test.ts
git commit -m "feat(ai): metodo chooseOne en AiClient (eleccion restringida por enum)"
```

### Task 4b: el executor

- [ ] **Step 1: Test que falla**

`packages/backend/test/flow-ai-orchestrator.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import type { FlowNode, Conversation } from '@pys/shared';
import { aiOrchestratorExec } from '../src/engine/flow/executors/ai-orchestrator.js';
import type { ExecutorContext } from '../src/engine/flow/types.js';
import type { AiClient } from '../src/ai/types.js';

const conv = { id: 'c1', state: 'calificando' } as unknown as Conversation;
function node(data: Record<string, unknown>): FlowNode {
  return { id: 'n', type: 'aiOrchestrator', data, position: { x: 0, y: 0 } };
}
const baseData = {
  apiKey: 'sk-x', model: 'gpt-4o', systemPrompt: 'Clasificá',
  intents: [{ handle: 'agendar', description: 'quiere turno' }, { handle: 'consulta', description: 'pregunta' }],
  outputVar: 'intent',
};
function fakeFactory(choice: string) {
  const client: AiClient = {
    classify: async () => { throw new Error('no usar'); },
    transcribe: async () => '', describeImage: async () => '',
    chooseOne: async () => choice,
  };
  return () => client;
}

describe('aiOrchestrator executor', () => {
  it('ramifica por la intencion elegida y escribe outputVar', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'quiero un turno', conversation: conv, resuming: false, aiClientFactory: fakeFactory('agendar') };
    const r = await aiOrchestratorExec.run(node(baseData), ctx);
    expect(r.branch).toBe('agendar');
    expect(r.context).toEqual({ intent: 'agendar' });
  });
  it('sin apiKey ramifica a fallback', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false, aiClientFactory: fakeFactory('agendar') };
    const r = await aiOrchestratorExec.run(node({ ...baseData, apiKey: '' }), ctx);
    expect(r.branch).toBe('fallback');
  });
  it('sin factory ramifica a fallback', async () => {
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false };
    const r = await aiOrchestratorExec.run(node(baseData), ctx);
    expect(r.branch).toBe('fallback');
  });
  it('si el cliente lanza, ramifica a fallback (sin filtrar la key)', async () => {
    const throwing: AiClient = { classify: async () => { throw new Error('x'); }, transcribe: async () => '', describeImage: async () => '', chooseOne: async () => { throw new Error('boom sk-secret'); } };
    const ctx: ExecutorContext = { context: {}, input: 'hola', conversation: conv, resuming: false, aiClientFactory: () => throwing };
    const r = await aiOrchestratorExec.run(node(baseData), ctx);
    expect(r.branch).toBe('fallback');
  });
});
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run flow-ai-orchestrator`
Expected: FAIL (módulo no existe).

- [ ] **Step 3: Implementar**

`packages/backend/src/engine/flow/executors/ai-orchestrator.ts`:

```ts
import type { OrchestratorIntent } from '@pys/shared';
import type { NodeExecutor } from '../types.js';

export const aiOrchestratorExec: NodeExecutor = {
  type: 'aiOrchestrator',
  async run(node, ctx) {
    const apiKey = String(node.data.apiKey ?? '');
    const intents = (node.data.intents as OrchestratorIntent[] | undefined) ?? [];
    if (!apiKey || !ctx.aiClientFactory || intents.length === 0) {
      return { branch: 'fallback' };
    }
    try {
      const client = ctx.aiClientFactory({ apiKey, model: node.data.model ? String(node.data.model) : undefined });
      const systemPrompt = [
        String(node.data.systemPrompt ?? ''),
        'Elegí exactamente una de estas intenciones según el mensaje del usuario:',
        ...intents.map((i) => `- ${i.handle}: ${i.description}`),
        'Si ninguna aplica, elegí "fallback".',
      ].join('\n');
      const choice = await client.chooseOne({ systemPrompt, userText: ctx.input, options: intents.map((i) => i.handle) });
      const outputVar = node.data.outputVar ? String(node.data.outputVar) : undefined;
      return { branch: choice, context: outputVar ? { [outputVar]: choice } : undefined };
    } catch {
      // No incluir node.data en el error: la apiKey no debe filtrarse a logs.
      return { branch: 'fallback' };
    }
  },
};
```

- [ ] **Step 4: Verificar PASS**

Run: `pnpm --filter @pys/backend exec vitest run flow-ai-orchestrator`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/engine/flow/executors/ai-orchestrator.ts packages/backend/test/flow-ai-orchestrator.test.ts
git commit -m "feat(flows): executor aiOrchestrator (router de intenciones, fallback seguro)"
```

---

## Task 5: Registrar el orquestador + inyectar la factory

**Files:**
- Modify: `packages/backend/src/engine/flow/bootstrap.ts`
- Modify: `packages/backend/src/engine/flow/flow-policy.ts`
- Modify: `packages/backend/src/workers/runtime.ts`
- Test: `packages/backend/test/flow-policy.test.ts` (extender)

- [ ] **Step 1: Registrar en bootstrap**

En `packages/backend/src/engine/flow/bootstrap.ts`: importar y registrar `aiOrchestratorExec`.

```ts
import { aiAgentExec } from './executors/ai-agent.js';
import { aiOrchestratorExec } from './executors/ai-orchestrator.js';
```

y en el array de `registerExecutors`, agregar `aiOrchestratorExec` junto a `aiAgentExec`:

```ts
   aiAgentExec, aiOrchestratorExec].forEach(register);
```

- [ ] **Step 2: FlowPolicy acepta e inyecta la factory**

En `packages/backend/src/engine/flow/flow-policy.ts`:
- Agregar import: `import type { ExecutorContext } from './types.js';` NO hace falta. En su lugar
  importar el tipo de la factory inline. Cambiar la firma:

```ts
export function createFlowPolicy(
  dataSource: FlowDataSource,
  aiClient?: AiClient,
  aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient,
): Policy {
```

- `advance` recibe `(flow, state, input, conversation, aiClient)` hoy. Hay que pasar también la
  factory. **Verificar la firma de `advance`** en `packages/backend/src/engine/flow/engine.ts`:
  hoy es `advance(flow, state, input, conversation, aiClient?)` y construye el `ExecutorContext`
  con `{ context, input, conversation, aiClient, resuming }`. Agregar el parámetro y el campo:

  En `engine.ts`, cambiar la firma de `advance` a:
  ```ts
  export async function advance(
    flow: FlowDefinition,
    state: ExecutionState,
    input: string,
    conversation: Conversation,
    aiClient?: AiClient,
    aiClientFactory?: (opts: { apiKey: string; model?: string }) => AiClient,
  ): Promise<{ actions: Action[]; status: ExecutionState['status'] }> {
  ```
  y en la construcción del contexto del executor, agregar `aiClientFactory`:
  ```ts
  const res = await getExecutor(node.type).run(node, { context, input, conversation, aiClient, aiClientFactory, resuming });
  ```

- En `flow-policy.ts`, pasar la factory al `advance`:
  ```ts
  const { actions } = await advance(flow, state, input, ctx.conversation, aiClient, aiClientFactory);
  ```

- [ ] **Step 3: runtime pasa la factory**

En `packages/backend/src/workers/runtime.ts`, en el branch `config.flowEnabled` de
`selectPolicy`, importar `createOpenAiClientWith` y pasarla:

```ts
import { createOpenAiClient, createOpenAiClientWith } from '../ai/openai-client.js';
```
(ajustar el import existente de `createOpenAiClient` para incluir `createOpenAiClientWith`.)

```ts
  if (config.flowEnabled) {
    registerExecutors();
    const aiClient = config.aiEnabled ? createOpenAiClient() : undefined;
    return createFlowPolicy(new DrizzleFlowDataSource(), aiClient, createOpenAiClientWith);
  }
```

- [ ] **Step 4: Test del puente con orquestador**

En `packages/backend/test/flow-policy.test.ts`, agregar un test que verifique que la factory
llega al executor y ramifica. Agregar al describe existente:

```ts
  it('inyecta aiClientFactory y el orquestador rutea', async () => {
    const orchFlow = {
      id: 'f2', name: 'orq', trigger: { channel: 'whatsapp', type: 'channel' as const },
      isActive: true, isDefault: true, version: 1,
      nodes: [
        { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
        { id: 'orq', type: 'aiOrchestrator', data: { apiKey: 'sk', systemPrompt: 's', intents: [{ handle: 'a', description: 'x' }, { handle: 'b', description: 'y' }] }, position: { x: 0, y: 0 } },
        { id: 'ma', type: 'message', data: { text: 'rama A' }, position: { x: 0, y: 0 } },
        { id: 'mb', type: 'message', data: { text: 'rama B' }, position: { x: 0, y: 0 } },
      ],
      edges: [
        { id: 'e0', source: 'n0', target: 'orq' },
        { id: 'e1', source: 'orq', target: 'ma', sourceHandle: 'a' },
        { id: 'e2', source: 'orq', target: 'mb', sourceHandle: 'b' },
      ],
    };
    const fakeClient = { classify: async () => { throw new Error(); }, transcribe: async () => '', describeImage: async () => '', chooseOne: async () => 'b' };
    const policy = createFlowPolicy(new InMemoryFlowDataSource([orchFlow]), undefined, () => fakeClient);
    const d = await policy.decide({ conversation: { id: 'c9', channel: 'whatsapp', state: 'nuevo' } as never, newMessages: [msg('hola')] });
    expect(d.actions).toContainEqual({ kind: 'reply', text: 'rama B' });
  });
```

(usa el helper `msg` y `registerExecutors()` del `beforeEach` ya presentes en el archivo.)

- [ ] **Step 5: Verificar + suite de flujos**

Run: `pnpm --filter @pys/backend exec vitest run flow-policy flow-ai-orchestrator` → PASS.
Run: `pnpm --filter @pys/backend exec vitest run flow-` → todos los flow-* PASS.
Run: `pnpm --filter @pys/backend typecheck` → PASS.

- [ ] **Step 6: Commit**

```bash
git add packages/backend/src/engine/flow/bootstrap.ts packages/backend/src/engine/flow/flow-policy.ts packages/backend/src/engine/flow/engine.ts packages/backend/src/workers/runtime.ts packages/backend/test/flow-policy.test.ts
git commit -m "feat(flows): registrar orquestador e inyectar aiClientFactory en FlowPolicy"
```

---

## Task 6: Validación de grafo extendida

**Files:**
- Modify: `packages/backend/src/modules/flows/validate.ts`
- Test: `packages/backend/test/flows.routes.test.ts` (extender el describe de validateGraph)

- [ ] **Step 1: Tests que fallan**

En `packages/backend/test/flows.routes.test.ts`, dentro del `describe('validateGraph')`, agregar:

```ts
  it('rechaza aiOrchestrator sin intents', () => {
    const errs = validateGraph([
      { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
      { id: 'o', type: 'aiOrchestrator', data: { intents: [] }, position: { x: 0, y: 0 } },
    ] as never, []);
    expect(errs.some((e) => e.includes('intent'))).toBe(true);
  });
  it('rechaza handles duplicados en switch', () => {
    const errs = validateGraph([
      { id: 'n0', type: 'start', data: {}, position: { x: 0, y: 0 } },
      { id: 's', type: 'switch', data: { varName: 'x', cases: [{ value: 'a', handle: 'h' }, { value: 'b', handle: 'h' }] }, position: { x: 0, y: 0 } },
    ] as never, []);
    expect(errs.some((e) => e.includes('duplicad'))).toBe(true);
  });
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run flows.routes`
Expected: FAIL (los 2 nuevos).

- [ ] **Step 3: Extender `validateGraph`**

En `packages/backend/src/modules/flows/validate.ts`, dentro del `for (const n of nodes)` (o tras
él), agregar la lógica de ramas. Reemplazar el cuerpo de la función por:

```ts
import { NODE_TYPES, type FlowNode, type FlowEdge } from '@pys/shared';

function handlesOf(node: FlowNode): string[] {
  if (node.type === 'switch') return ((node.data.cases as { handle: string }[] | undefined) ?? []).map((c) => c.handle);
  if (node.type === 'keyword') return ((node.data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle);
  if (node.type === 'aiOrchestrator') return ((node.data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle);
  return [];
}

export function validateGraph(nodes: FlowNode[], edges: FlowEdge[]): string[] {
  const errors: string[] = [];
  if (!nodes.some((n) => n.type === 'start')) errors.push('falta nodo start');
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (!(NODE_TYPES as readonly string[]).includes(n.type)) errors.push(`tipo de nodo desconocido: ${n.type}`);
    if (n.type === 'aiOrchestrator' && handlesOf(n).length === 0) errors.push(`nodo ${n.id}: aiOrchestrator sin intents`);
    const hs = handlesOf(n);
    if (new Set(hs).size !== hs.length) errors.push(`nodo ${n.id}: handles de rama duplicados`);
  }
  for (const e of edges) {
    if (!ids.has(e.source)) errors.push(`edge ${e.id}: source inexistente ${e.source}`);
    if (!ids.has(e.target)) errors.push(`edge ${e.id}: target inexistente ${e.target}`);
  }
  return errors;
}
```

- [ ] **Step 4: Verificar PASS**

Run: `pnpm --filter @pys/backend exec vitest run flows.routes`
Expected: PASS (los previos + 2 nuevos).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/modules/flows/validate.ts packages/backend/test/flows.routes.test.ts
git commit -m "feat(flows): validar orquestador con intents y handles de rama unicos"
```

---

## Task 7: `DELETE /flows/:id`

**Files:**
- Modify: `packages/backend/src/modules/flows/routes.ts`
- Test: `packages/backend/test/flows.routes.test.ts` (integración)

- [ ] **Step 1: Test de integración que falla**

En `packages/backend/test/flows.routes.test.ts`, en el describe de integración (el que hace
login admin/agente), agregar. Reusar los helpers de auth ya presentes en el archivo (mismo
patrón de los tests existentes). Sembrar un flujo y una ejecución vía `db.insert` directo:

```ts
  it('DELETE /flows/:id borra el flujo y sus ejecuciones (admin)', async () => {
    const [f] = await db.insert(flows).values({ name: 'x', trigger: { channel: 'whatsapp', type: 'channel' }, nodes: [{ id: 's', type: 'start', data: {}, position: { x: 0, y: 0 } }], edges: [] }).returning();
    // sembrar una conversacion + ejecucion para probar el cascade
    const [ct] = await db.insert(contacts).values({ displayName: 'T' }).returning();
    const [ci] = await db.insert(channelIdentities).values({ contactId: ct!.id, channel: 'whatsapp', externalId: 'z1' }).returning();
    const [c] = await db.insert(conversations).values({ contactId: ct!.id, channelIdentityId: ci!.id, channel: 'whatsapp' }).returning();
    await db.insert(flowExecutions).values({ conversationId: c!.id, flowId: f!.id, context: {} });

    const res = await admin.inject({ method: 'DELETE', url: `/flows/${f!.id}` });
    expect(res.statusCode).toBe(204);
    const rows = await db.select().from(flows).where(eq(flows.id, f!.id));
    expect(rows.length).toBe(0);
  });
  it('DELETE /flows/:id 404 si no existe (admin)', async () => {
    const res = await admin.inject({ method: 'DELETE', url: '/flows/00000000-0000-0000-0000-000000000000' });
    expect(res.statusCode).toBe(404);
  });
  it('DELETE /flows/:id 403 para agente', async () => {
    const [f] = await db.insert(flows).values({ name: 'x', trigger: { channel: 'whatsapp', type: 'channel' }, nodes: [], edges: [] }).returning();
    const res = await agente.inject({ method: 'DELETE', url: `/flows/${f!.id}` });
    expect(res.statusCode).toBe(403);
  });
```

(Ajustar los nombres `admin`/`agente` y los imports — `flows`, `flowExecutions`, `contacts`,
`channelIdentities`, `conversations`, `eq` — a como ya están en el archivo. Si el archivo no
importa `flowExecutions`, agregarlo al import de `../src/db/schema.js`.)

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/backend exec vitest run flows.routes`
Expected: FAIL (no hay ruta DELETE → 404 en el de borrado válido, o 405).

- [ ] **Step 3: Implementar la ruta**

En `packages/backend/src/modules/flows/routes.ts`, agregar el import de `flowExecutions` al
import de schema (`import { flows, flowExecutions } from '../../db/schema.js';`) y agregar el
endpoint dentro de `flowsRoutes`:

```ts
  app.delete('/flows/:id', async (req, reply) => {
    requireCan(req, 'config:global');
    const { id } = idParam.parse(req.params);
    const [f] = await db.select().from(flows).where(eq(flows.id, id));
    if (!f) throw NotFound();
    await db.delete(flowExecutions).where(eq(flowExecutions.flowId, id));
    await db.delete(flows).where(eq(flows.id, id));
    return reply.code(204).send();
  });
```

- [ ] **Step 4: Verificar PASS + suite de rutas**

Run: `pnpm --filter @pys/backend exec vitest run flows.routes`
Expected: PASS (todos).

- [ ] **Step 5: Commit**

```bash
git add packages/backend/src/modules/flows/routes.ts packages/backend/test/flows.routes.test.ts
git commit -m "feat(flows): DELETE /flows/:id (borra flujo + ejecuciones, config:global)"
```

---

## Task 8: `flowsApi.remove` (panel)

**Files:**
- Modify: `packages/panel/src/features/flows/flowsApi.ts`

- [ ] **Step 1: Agregar `remove`**

En `packages/panel/src/features/flows/flowsApi.ts`, agregar al objeto `flowsApi`:

```ts
  remove: (id: string) => api.delete<void>(`/flows/${id}`),
```

Si `api` no tiene `delete`, agregarlo en `packages/panel/src/lib/api.ts` junto a los otros:

```ts
  delete: <T>(p: string) => req<T>('DELETE', p),
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @pys/panel typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/panel/src/features/flows/flowsApi.ts packages/panel/src/lib/api.ts
git commit -m "feat(flows): flowsApi.remove + api.delete en el panel"
```

---

## Task 9: `nodeCatalog.ts` (fuente única de tipos)

**Files:**
- Create: `packages/panel/src/features/flows/nodeCatalog.ts`

Metadata declarativa de los 14 tipos: usada por paleta, creación de nodo (defaultData) y panel.

- [ ] **Step 1: Escribir el catálogo**

`packages/panel/src/features/flows/nodeCatalog.ts`:

```ts
import type { NodeType } from '@pys/shared';

export interface NodeMeta {
  type: NodeType;
  label: string;
  category: 'Inicio' | 'Mensajes' | 'Lógica' | 'Legal' | 'IA' | 'Cierre';
  defaultData: Record<string, unknown>;
}

export const NODE_CATALOG: NodeMeta[] = [
  { type: 'start', label: 'Inicio', category: 'Inicio', defaultData: {} },
  { type: 'message', label: 'Mensaje', category: 'Mensajes', defaultData: { text: '' } },
  { type: 'question', label: 'Pregunta', category: 'Mensajes', defaultData: { text: '', varName: 'respuesta' } },
  { type: 'condition', label: 'Condición', category: 'Lógica', defaultData: { varName: '', op: 'equals', value: '' } },
  { type: 'switch', label: 'Switch', category: 'Lógica', defaultData: { varName: '', cases: [] } },
  { type: 'keyword', label: 'Palabras clave', category: 'Lógica', defaultData: { groups: [] } },
  { type: 'setMateria', label: 'Set Materia', category: 'Legal', defaultData: { materia: 'general' } },
  { type: 'setViabilidad', label: 'Set Viabilidad', category: 'Legal', defaultData: { viabilidad: 'media' } },
  { type: 'setFollowUp', label: 'Set Seguimiento', category: 'Legal', defaultData: { followUp: 'interesado' } },
  { type: 'setState', label: 'Set Estado', category: 'Legal', defaultData: { state: 'calificando' } },
  { type: 'handoff', label: 'Derivar a humano', category: 'Legal', defaultData: { reason: '' } },
  { type: 'close', label: 'Cerrar', category: 'Cierre', defaultData: {} },
  { type: 'aiAgent', label: 'Agente IA (clasificador)', category: 'IA', defaultData: {} },
  { type: 'aiOrchestrator', label: 'Agente orquestador', category: 'IA', defaultData: { apiKey: '', model: 'gpt-4o', systemPrompt: '', intents: [], outputVar: 'intent', temperature: 0 } },
];

export const CATEGORIES = ['Inicio', 'Mensajes', 'Lógica', 'Legal', 'IA', 'Cierre'] as const;
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @pys/panel typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/panel/src/features/flows/nodeCatalog.ts
git commit -m "feat(flows): nodeCatalog declarativo (fuente unica de tipos de nodo)"
```

---

## Task 10: `nodeTypes.tsx` con handles dinámicos

**Files:**
- Modify: `packages/panel/src/features/flows/nodeTypes.tsx`

Cada nodo renderiza un source-handle por rama. Condition: `true`/`false`. switch/keyword/
aiOrchestrator: uno por handle configurado + `default`/`none`/`fallback`. Resto: un source
default. `close` sin source; `start` sin target.

- [ ] **Step 1: Reescribir el archivo**

`packages/panel/src/features/flows/nodeTypes.tsx`:

```tsx
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { NODE_CATALOG } from './nodeCatalog.js';

const LABELS: Record<string, string> = Object.fromEntries(NODE_CATALOG.map((n) => [n.type, n.label]));

function summary(type: string, data: Record<string, unknown>): string {
  if (type === 'message' || type === 'question') return String(data.text ?? '');
  if (type === 'condition') return `${data.varName ?? ''} ${data.op ?? ''} ${data.value ?? ''}`;
  if (type === 'switch') return `según ${data.varName ?? ''}`;
  if (type === 'keyword') return ((data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle).join(' | ');
  if (type === 'aiOrchestrator') return ((data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle).join(' | ');
  if (type === 'setMateria') return String(data.materia ?? '');
  if (type === 'setViabilidad') return String(data.viabilidad ?? '');
  if (type === 'setFollowUp') return String(data.followUp ?? '');
  if (type === 'setState') return String(data.state ?? '');
  if (type === 'handoff') return String(data.reason ?? '');
  return '';
}

/** Handles de salida (sourceHandle) que muestra cada tipo. [] = un source default sin id. */
function branchHandles(type: string, data: Record<string, unknown>): string[] {
  if (type === 'condition') return ['true', 'false'];
  if (type === 'switch') return [...((data.cases as { handle: string }[] | undefined) ?? []).map((c) => c.handle), 'default'];
  if (type === 'keyword') return [...((data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle), 'none'];
  if (type === 'aiOrchestrator') return [...((data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle), 'fallback'];
  return [];
}

function FlowNodeBox({ type, data }: { type: string; data: Record<string, unknown> }) {
  const s = summary(type, data);
  const branches = branchHandles(type, data);
  return (
    <div style={{ background: '#fff', border: '1px solid var(--navy)', borderRadius: 8, padding: '8px 12px', fontSize: 12, minWidth: 150, maxWidth: 240, position: 'relative' }}>
      {type !== 'start' && <Handle type="target" position={Position.Top} />}
      <b style={{ color: 'var(--navy)' }}>{LABELS[type] ?? type}</b>
      {s && <div style={{ color: '#555', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s}</div>}
      {branches.length === 0
        ? (type !== 'close' && <Handle type="source" position={Position.Bottom} />)
        : (
          <div style={{ marginTop: 6 }}>
            {branches.map((h, i) => (
              <div key={h} style={{ position: 'relative', fontSize: 10, color: '#777', textAlign: 'right', paddingRight: 10 }}>
                {h}
                <Handle type="source" id={h} position={Position.Right} style={{ top: 'auto', transform: 'none', position: 'relative', display: 'inline-block', marginLeft: 4 }} />
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const nodeTypes: Record<string, (props: NodeProps<any>) => JSX.Element> = Object.fromEntries(
  NODE_CATALOG.map((n) => [
    n.type,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (p: NodeProps<any>) => <FlowNodeBox type={n.type} data={(p.data as Record<string, unknown>) ?? {}} />,
  ]),
);
```

- [ ] **Step 2: Typecheck + build**

Run: `pnpm --filter @pys/panel typecheck && pnpm --filter @pys/panel build`
Expected: PASS (el `build` cataría problemas de import de `@xyflow/react`).

- [ ] **Step 3: Commit**

```bash
git add packages/panel/src/features/flows/nodeTypes.tsx
git commit -m "feat(flows): nodos del builder con handles dinamicos por rama"
```

---

## Task 11: `edgeCleanup.ts` (helper puro)

**Files:**
- Create: `packages/panel/src/features/flows/edgeCleanup.ts`
- Test: `packages/panel/src/features/flows/edgeCleanup.test.ts`

Al quitar una rama de un nodo, hay que borrar los edges que salían de ese handle. Helper puro,
testeable.

- [ ] **Step 1: Test que falla**

`packages/panel/src/features/flows/edgeCleanup.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { cleanupEdges } from './edgeCleanup.js';

describe('cleanupEdges', () => {
  it('quita edges cuyo (source, sourceHandle) ya no existe entre los handles validos', () => {
    const edges = [
      { id: 'e1', source: 'n1', target: 'n2', sourceHandle: 'a' },
      { id: 'e2', source: 'n1', target: 'n3', sourceHandle: 'b' },
      { id: 'e3', source: 'n9', target: 'n2', sourceHandle: 'x' },
    ];
    // n1 ahora solo tiene el handle 'a'; el resto de nodos no se tocan
    const out = cleanupEdges(edges as never, 'n1', ['a']);
    expect(out.map((e) => e.id)).toEqual(['e1', 'e3']);
  });
  it('no toca edges del nodo sin sourceHandle', () => {
    const edges = [{ id: 'e1', source: 'n1', target: 'n2', sourceHandle: null }];
    const out = cleanupEdges(edges as never, 'n1', []);
    expect(out.map((e) => e.id)).toEqual(['e1']);
  });
});
```

- [ ] **Step 2: Verificar FAIL**

Run: `pnpm --filter @pys/panel exec vitest run edgeCleanup`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`packages/panel/src/features/flows/edgeCleanup.ts`:

```ts
import type { Edge } from '@xyflow/react';

/** Quita edges que salen de `nodeId` por un sourceHandle que ya no está en validHandles. */
export function cleanupEdges(edges: Edge[], nodeId: string, validHandles: string[]): Edge[] {
  return edges.filter((e) => {
    if (e.source !== nodeId) return true;
    if (e.sourceHandle == null) return true;
    return validHandles.includes(e.sourceHandle);
  });
}
```

- [ ] **Step 4: Verificar PASS**

Run: `pnpm --filter @pys/panel exec vitest run edgeCleanup`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/panel/src/features/flows/edgeCleanup.ts packages/panel/src/features/flows/edgeCleanup.test.ts
git commit -m "feat(flows): helper cleanupEdges (quita edges de ramas eliminadas)"
```

---

## Task 12: `NodeConfigPanel.tsx`

**Files:**
- Create: `packages/panel/src/features/flows/NodeConfigPanel.tsx`

Panel derecho: form del nodo seleccionado, switch por tipo. Recibe el nodo y un `onChange(data)`.

- [ ] **Step 1: Escribir el componente**

`packages/panel/src/features/flows/NodeConfigPanel.tsx`:

```tsx
import type { Node } from '@xyflow/react';
import { MATERIAS, VIABILIDAD, FOLLOW_UP, CONV_STATE } from '@pys/shared';

type Data = Record<string, unknown>;
interface Props { node: Node | null; onChange: (data: Data) => void }

const inputStyle: React.CSSProperties = { width: '100%', padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13, marginTop: 2 };
const label: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: 'var(--navy)', marginTop: 10, display: 'block' };

export function NodeConfigPanel({ node, onChange }: Props) {
  if (!node) return <div style={{ padding: 14, color: '#888', fontSize: 13 }}>Seleccioná un nodo para editar.</div>;
  const type = node.type as string;
  const d = (node.data as Data) ?? {};
  const set = (patch: Data) => onChange({ ...d, ...patch });

  return (
    <div style={{ padding: 14, overflow: 'auto', fontSize: 13 }}>
      <b style={{ color: 'var(--navy)' }}>{type}</b>

      {(type === 'message' || type === 'question') && (
        <>
          <label style={label}>Texto {type === 'question' && '(vacío = solo espera)'}</label>
          <textarea style={inputStyle} rows={3} value={String(d.text ?? '')} onChange={(e) => set({ text: e.target.value })} />
        </>
      )}
      {type === 'question' && (
        <>
          <label style={label}>Variable</label>
          <input style={inputStyle} value={String(d.varName ?? '')} onChange={(e) => set({ varName: e.target.value })} />
        </>
      )}

      {type === 'condition' && (
        <>
          <label style={label}>Variable</label>
          <input style={inputStyle} value={String(d.varName ?? '')} onChange={(e) => set({ varName: e.target.value })} />
          <label style={label}>Operador</label>
          <select style={inputStyle} value={String(d.op ?? 'equals')} onChange={(e) => set({ op: e.target.value })}>
            <option value="equals">equals</option><option value="not_equals">not_equals</option><option value="contains">contains</option>
          </select>
          <label style={label}>Valor</label>
          <input style={inputStyle} value={String(d.value ?? '')} onChange={(e) => set({ value: e.target.value })} />
        </>
      )}

      {type === 'switch' && (
        <ListEditor title="Casos" items={(d.cases as { value: string; handle: string }[]) ?? []}
          fields={['value', 'handle']} onChange={(cases) => set({ cases })} />
      )}
      {type === 'keyword' && (
        <KeywordEditor groups={(d.groups as { handle: string; patterns: string[] }[]) ?? []} onChange={(groups) => set({ groups })} />
      )}

      {type === 'setMateria' && <Enum label="Materia" value={String(d.materia ?? '')} options={MATERIAS} onChange={(v) => set({ materia: v })} />}
      {type === 'setViabilidad' && <Enum label="Viabilidad" value={String(d.viabilidad ?? '')} options={VIABILIDAD} onChange={(v) => set({ viabilidad: v })} />}
      {type === 'setFollowUp' && <Enum label="Seguimiento" value={String(d.followUp ?? '')} options={FOLLOW_UP} onChange={(v) => set({ followUp: v })} />}
      {type === 'setState' && <Enum label="Estado" value={String(d.state ?? '')} options={CONV_STATE} onChange={(v) => set({ state: v })} />}
      {type === 'handoff' && (<><label style={label}>Motivo</label><input style={inputStyle} value={String(d.reason ?? '')} onChange={(e) => set({ reason: e.target.value })} /></>)}

      {type === 'aiOrchestrator' && (
        <>
          <label style={label}>API key (OpenAI)</label>
          <input style={inputStyle} type="password" value={String(d.apiKey ?? '')} onChange={(e) => set({ apiKey: e.target.value })} />
          <label style={label}>Modelo</label>
          <input style={inputStyle} value={String(d.model ?? 'gpt-4o')} onChange={(e) => set({ model: e.target.value })} />
          <label style={label}>System prompt</label>
          <textarea style={inputStyle} rows={3} value={String(d.systemPrompt ?? '')} onChange={(e) => set({ systemPrompt: e.target.value })} />
          <label style={label}>Variable de salida (opcional)</label>
          <input style={inputStyle} value={String(d.outputVar ?? '')} onChange={(e) => set({ outputVar: e.target.value })} />
          <ListEditor title="Intenciones" items={(d.intents as { handle: string; description: string }[]) ?? []}
            fields={['handle', 'description']} onChange={(intents) => set({ intents })} />
        </>
      )}

      {(type === 'close' || type === 'start' || type === 'aiAgent') && (
        <div style={{ color: '#888', marginTop: 10 }}>Sin configuración.</div>
      )}
    </div>
  );
}

function Enum({ label: l, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void }) {
  return (<><label style={label as never}>{l}</label>
    <select style={inputStyle} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select></>);
}

function ListEditor({ title, items, fields, onChange }: { title: string; items: Record<string, string>[]; fields: string[]; onChange: (items: Record<string, string>[]) => void }) {
  const update = (i: number, f: string, v: string) => onChange(items.map((it, j) => (j === i ? { ...it, [f]: v } : it)));
  return (
    <div style={{ marginTop: 10 }}>
      <label style={label}>{title}</label>
      {items.map((it, i) => (
        <div key={i} style={{ display: 'flex', gap: 4, marginTop: 4 }}>
          {fields.map((f) => <input key={f} style={{ ...inputStyle, marginTop: 0 }} placeholder={f} value={it[f] ?? ''} onChange={(e) => update(i, f, e.target.value)} />)}
          <button onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <button style={{ marginTop: 6 }} onClick={() => onChange([...items, Object.fromEntries(fields.map((f) => [f, '']))])}>+ Agregar</button>
    </div>
  );
}

function KeywordEditor({ groups, onChange }: { groups: { handle: string; patterns: string[] }[]; onChange: (g: { handle: string; patterns: string[] }[]) => void }) {
  const setGroup = (i: number, patch: Partial<{ handle: string; patterns: string[] }>) => onChange(groups.map((g, j) => (j === i ? { ...g, ...patch } : g)));
  return (
    <div style={{ marginTop: 10 }}>
      <label style={label}>Grupos de palabras</label>
      {groups.map((g, i) => (
        <div key={i} style={{ border: '1px solid #eee', borderRadius: 6, padding: 6, marginTop: 6 }}>
          <div style={{ display: 'flex', gap: 4 }}>
            <input style={{ ...inputStyle, marginTop: 0 }} placeholder="handle" value={g.handle} onChange={(e) => setGroup(i, { handle: e.target.value })} />
            <button onClick={() => onChange(groups.filter((_, j) => j !== i))}>✕</button>
          </div>
          <input style={inputStyle} placeholder="patrones (coma)" value={g.patterns.join(',')} onChange={(e) => setGroup(i, { patterns: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} />
        </div>
      ))}
      <button style={{ marginTop: 6 }} onClick={() => onChange([...groups, { handle: '', patterns: [] }])}>+ Grupo</button>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck + build**

Run: `pnpm --filter @pys/panel typecheck && pnpm --filter @pys/panel build`
Expected: PASS. (Si TS se queja del `label as never` en `Enum`, renombrar el prop a `l` y usar la
const `label` de estilo directamente — ajuste menor.)

- [ ] **Step 3: Commit**

```bash
git add packages/panel/src/features/flows/NodeConfigPanel.tsx
git commit -m "feat(flows): NodeConfigPanel (form de config por tipo de nodo)"
```

---

## Task 13: `FlowToolbar.tsx`

**Files:**
- Create: `packages/panel/src/features/flows/FlowToolbar.tsx`

Barra: nombre, canal, tipo de trigger, keyword, activo, Nuevo, Borrar, Guardar.

- [ ] **Step 1: Escribir el componente**

`packages/panel/src/features/flows/FlowToolbar.tsx`:

```tsx
import { CHANNELS, type Channel } from '@pys/shared';
import type { FlowTrigger } from '@pys/shared';
import { Button } from '../../ui/components.js';

interface Props {
  name: string;
  trigger: FlowTrigger;
  isActive: boolean;
  saving: boolean;
  onName: (v: string) => void;
  onTrigger: (t: FlowTrigger) => void;
  onSave: () => void;
  onActivate: () => void;
  onDelete: () => void;
}

const box: React.CSSProperties = { padding: '6px 8px', borderRadius: 6, border: '1px solid #ccc', fontSize: 13 };

export function FlowToolbar({ name, trigger, isActive, saving, onName, onTrigger, onSave, onActivate, onDelete }: Props) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 8, borderBottom: '1px solid #ddd', background: '#fff', flexWrap: 'wrap' }}>
      <input style={{ ...box, fontWeight: 700, minWidth: 160 }} value={name} onChange={(e) => onName(e.target.value)} placeholder="Nombre del flujo" />
      <select style={box} value={trigger.channel} onChange={(e) => onTrigger({ ...trigger, channel: e.target.value as Channel })}>
        {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
      <select style={box} value={trigger.type} onChange={(e) => onTrigger({ ...trigger, type: e.target.value as FlowTrigger['type'] })}>
        <option value="channel">canal</option><option value="keyword">keyword</option><option value="wildcard">wildcard</option>
      </select>
      {trigger.type === 'keyword' && (
        <input style={box} value={trigger.keyword ?? ''} onChange={(e) => onTrigger({ ...trigger, keyword: e.target.value })} placeholder="keyword" />
      )}
      <span style={{ fontSize: 12, color: isActive ? 'green' : '#888' }}>{isActive ? '🟢 activo' : 'inactivo'}</span>
      <div style={{ flex: 1 }} />
      <Button variant="ghost" onClick={onActivate}>Activar</Button>
      <Button variant="ghost" onClick={onDelete}>Borrar</Button>
      <Button onClick={onSave} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck**

Run: `pnpm --filter @pys/panel typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add packages/panel/src/features/flows/FlowToolbar.tsx
git commit -m "feat(flows): FlowToolbar (nombre, trigger+canal, activo, nuevo/borrar/guardar)"
```

---

## Task 14: Integrar todo en `FlowBuilderPage`

**Files:**
- Modify: `packages/panel/src/features/flows/FlowBuilderPage.tsx`

Reescribir la página para: sidebar (lista + botón Nuevo + paleta), toolbar arriba del canvas,
selección de nodo → `NodeConfigPanel` a la derecha, agregar nodos desde la paleta, limpiar edges
al cambiar ramas. Crear/borrar flujos.

- [ ] **Step 1: Reescribir el archivo**

`packages/panel/src/features/flows/FlowBuilderPage.tsx`:

```tsx
import { useEffect, useState, useCallback } from 'react';
import { ReactFlow, Background, Controls, MiniMap, addEdge, useNodesState, useEdgesState, type Connection, type Node, type Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { FlowNode, FlowEdge, FlowTrigger } from '@pys/shared';
import { flowsApi, type FlowRow } from './flowsApi.js';
import { nodeTypes } from './nodeTypes.js';
import { NODE_CATALOG, CATEGORIES } from './nodeCatalog.js';
import { NodeConfigPanel } from './NodeConfigPanel.js';
import { FlowToolbar } from './FlowToolbar.js';
import { cleanupEdges } from './edgeCleanup.js';
import { Button } from '../../ui/components.js';

function branchHandlesFor(type: string, data: Record<string, unknown>): string[] {
  if (type === 'condition') return ['true', 'false'];
  if (type === 'switch') return [...((data.cases as { handle: string }[] | undefined) ?? []).map((c) => c.handle), 'default'];
  if (type === 'keyword') return [...((data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle), 'none'];
  if (type === 'aiOrchestrator') return [...((data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle), 'fallback'];
  return [];
}

export function FlowBuilderPage() {
  const [list, setList] = useState<FlowRow[]>([]);
  const [current, setCurrent] = useState<FlowRow | null>(null);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<FlowTrigger>({ channel: 'whatsapp', type: 'channel' });
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshList = useCallback(() => flowsApi.list().then(setList).catch((e) => setError(e instanceof Error ? e.message : String(e))), []);
  useEffect(() => { void refreshList(); }, [refreshList]);

  useEffect(() => {
    if (!current) return;
    setName(current.name);
    setTrigger(current.trigger);
    setNodes(current.nodes.map((n: FlowNode) => ({ id: n.id, type: n.type, data: n.data, position: n.position })));
    setEdges(current.edges.map((e: FlowEdge) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? undefined })));
    setSelected(null);
  }, [current, setNodes, setEdges]);

  const onConnect = useCallback((c: Connection) => setEdges((eds) => addEdge(c, eds)), [setEdges]);

  function addNode(type: string) {
    const meta = NODE_CATALOG.find((m) => m.type === type)!;
    const id = `${type}-${nodes.length + 1}-${Math.floor(Math.random() * 1e6)}`;
    setNodes((ns) => [...ns, { id, type, data: { ...meta.defaultData }, position: { x: 200, y: 80 + ns.length * 70 } }]);
  }

  function updateNodeData(data: Record<string, unknown>) {
    if (!selected) return;
    const node = nodes.find((n) => n.id === selected);
    if (!node) return;
    const validBranches = branchHandlesFor(node.type as string, data);
    setNodes((ns) => ns.map((n) => (n.id === selected ? { ...n, data } : n)));
    setEdges((eds) => cleanupEdges(eds, selected, validBranches.length ? validBranches : eds.filter((e) => e.source === selected).map((e) => e.sourceHandle ?? '').filter(Boolean)));
  }

  async function newFlow() {
    setError(null);
    try {
      const created = await flowsApi.create({ name: 'Nuevo flujo', trigger: { channel: 'whatsapp', type: 'channel' }, nodes: [{ id: 'start', type: 'start', data: {}, position: { x: 100, y: 100 } }], edges: [] });
      await refreshList();
      setCurrent(created);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function save() {
    if (!current) return;
    setSaving(true); setError(null);
    try {
      const body = {
        name, trigger,
        nodes: nodes.map((n) => ({ id: n.id, type: n.type, data: n.data, position: n.position })) as FlowNode[],
        edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null })) as FlowEdge[],
      };
      const saved = await flowsApi.update(current.id, body);
      setCurrent(saved); await refreshList();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  }

  async function activate() {
    if (!current) return;
    setError(null);
    try { await flowsApi.activate(current.id); await refreshList(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function remove() {
    if (!current || !confirm(`¿Borrar el flujo "${current.name}"?`)) return;
    setError(null);
    try { await flowsApi.remove(current.id); setCurrent(null); await refreshList(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  const selectedNode = nodes.find((n) => n.id === selected) ?? null;

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      {/* Sidebar: flujos + paleta */}
      <div style={{ width: 210, borderRight: '1px solid #ddd', padding: 12, overflow: 'auto', background: '#fff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, color: 'var(--navy)' }}>Flujos</h3>
          <Button onClick={() => void newFlow()}>+ Nuevo</Button>
        </div>
        {list.map((f) => (
          <div key={f.id} onClick={() => void flowsApi.get(f.id).then(setCurrent)} style={{ padding: '6px 8px', borderRadius: 6, cursor: 'pointer', fontWeight: current?.id === f.id ? 700 : 400, background: current?.id === f.id ? 'var(--cream)' : 'transparent' }}>
            {f.name}{f.isActive ? ' 🟢' : ''}
          </div>
        ))}
        <h4 style={{ color: 'var(--navy)', marginBottom: 4 }}>Agregar nodo</h4>
        {CATEGORIES.map((cat) => (
          <div key={cat} style={{ marginBottom: 6 }}>
            <div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>{cat}</div>
            {NODE_CATALOG.filter((m) => m.category === cat).map((m) => (
              <div key={m.type} onClick={() => current && addNode(m.type)} style={{ padding: '4px 8px', fontSize: 12, cursor: current ? 'pointer' : 'not-allowed', color: current ? 'var(--navy)' : '#bbb', borderRadius: 4 }}>
                + {m.label}
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Centro: toolbar + canvas */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {current && (
          <FlowToolbar name={name} trigger={trigger} isActive={current.isActive} saving={saving}
            onName={setName} onTrigger={setTrigger} onSave={() => void save()} onActivate={() => void activate()} onDelete={() => void remove()} />
        )}
        <div style={{ flex: 1, position: 'relative' }}>
          {error && <div style={{ position: 'absolute', top: 10, left: 10, zIndex: 5, background: '#fee', color: '#900', padding: '6px 12px', borderRadius: 6, fontSize: 13 }}>{error}</div>}
          <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
            onNodeClick={(_e, n) => setSelected(n.id)} onPaneClick={() => setSelected(null)}
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            nodeTypes={nodeTypes as any} deleteKeyCode={['Backspace', 'Delete']} fitView>
            <Background /><Controls /><MiniMap />
          </ReactFlow>
        </div>
      </div>

      {/* Derecha: config del nodo */}
      <div style={{ width: 280, borderLeft: '1px solid #ddd', background: '#fff', overflow: 'auto' }}>
        <NodeConfigPanel node={selectedNode} onChange={updateNodeData} />
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Typecheck + build**

Run: `pnpm --filter @pys/panel typecheck && pnpm --filter @pys/panel build`
Expected: PASS.

- [ ] **Step 3: Tests del panel siguen verdes**

Run: `pnpm --filter @pys/panel test`
Expected: PASS salvo los flakes preexistentes de `InboxPage > window.matchMedia` (documentados en P1; confirmar que no haya regresiones nuevas).

- [ ] **Step 4: Commit**

```bash
git add packages/panel/src/features/flows/FlowBuilderPage.tsx
git commit -m "feat(flows): builder completo (paleta, toolbar, config lateral, crear/borrar)"
```

---

## Task 15: Cierre P1.5 — verificación integral

- [ ] **Step 1: Suite backend completa**

Run: `pnpm --filter @pys/backend test`
Expected: PASS (nada de P1 roto; nuevos tests del orquestador, validación y DELETE verdes).

- [ ] **Step 2: Typecheck + build de todo**

Run: `pnpm -r typecheck && pnpm --filter @pys/panel build`
Expected: PASS.

- [ ] **Step 3: Verificación manual del builder**

Con backend `dev` + worker (`FLOW_ENABLED=true`) + panel `dev`, login admin → `/flujos`:
1. **+ Nuevo** → aparece flujo "Nuevo flujo" con nodo start; se selecciona.
2. Agregar nodos desde la paleta (probar message, question, keyword, switch, aiOrchestrator); aparecen en el canvas.
3. Click en un nodo → el panel derecho muestra su form; editar campos → el resumen del nodo se actualiza.
4. En un keyword/switch/aiOrchestrator, agregar ramas → aparecen handles a la derecha; conectar edges a las ramas.
5. Quitar una rama → el edge que salía de ella desaparece.
6. Configurar nombre + canal + trigger en la toolbar; **Guardar** → sin error.
7. **Activar** → 🟢 en la lista.
8. **Borrar** → confirma y desaparece de la lista.
9. Crear un flujo con un `aiOrchestrator` (con una apiKey OpenAI real + 2 intents con edges) → mandar un webhook simulado y verificar en logs/DB que rutea por una rama (o validar con el test del executor si no hay key a mano).

- [ ] **Step 4: Verificar criterios de aceptación del spec**

Contra `docs/superpowers/specs/2026-06-10-builder-completo-orquestador-design.md` §"Criterios de aceptación": 1-6.

- [ ] **Step 5: Commit de cierre (si hubo ajustes)**

```bash
git commit -am "chore(flows): cierre P1.5 — builder completo + orquestador verificado"
```

---

## Tareas futuras (no en este plan)

- Sub-proyecto B: conexiones reales a plataformas (credenciales cifradas, adapters reales).
- Duplicar flujo, export/import JSON.
- Nodos a medida nuevos (sumar entrada en `nodeCatalog` + caso en `NodeConfigPanel` + executor).
- Endurecer la apiKey del orquestador (tabla de credenciales cifradas).
- Quitar el flag `FLOW_ENABLED` y borrar stub/ai-policy al cerrar la migración.
