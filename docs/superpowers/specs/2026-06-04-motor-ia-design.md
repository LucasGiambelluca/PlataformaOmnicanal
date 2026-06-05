# Spec — Motor de Inteligencia Artificial (Sub-proyecto 3)

**Estudio Prats & Simon Abogados · Plataforma de Automatización Omnicanal Legal**
Fecha: 2026-06-04 · Cubre: **Fase 2** del presupuesto v2 (Motor de IA)

---

## 1. Objetivo

Reemplazar la política conversacional determinista provisoria (`stub-policy`, basada en palabras clave) por un **motor de IA real** que, sobre cada turno entrante:

1. Detecta **materia** legal (8 ramas) e **intención de seguimiento**.
2. Evalúa **viabilidad** del caso siguiendo reglas por materia (fuente: diagrama de flujo).
3. **Transcribe audios** (Whisper) e **interpreta imágenes** (visión) antes de clasificar.
4. Decide la siguiente acción (repreguntar / ofrecer cita / derivar / cerrar) y redacta la respuesta.

El motor se enchufa en el **seam `Policy` ya existente** sin tocar la máquina de estados, el processor ni el modelo de datos. `stub-policy` permanece como fallback determinista para CI y modo simulado.

### No-objetivos (YAGNI)
- No se construye agente con loop de herramientas (descartado en brainstorming, Enfoque C).
- No se agregan tests que peguen a la API real al CI (decisión del cliente).
- No se implementa agendamiento real (Google Calendar) — es la Fase 4.
- No se cambia la capa de canales ni el transporte (siguen en modo simulado hasta credenciales del cliente).

---

## 2. Decisiones tomadas (brainstorming 2026-06-04)

| Decisión | Elección | Razón |
|---|---|---|
| Proveedor de IA | **OpenAI (GPT-4o)** | Español + visión + transcripción (Whisper) en un solo proveedor |
| Alcance | **Texto + audio + imágenes** | Cierra la Fase 2 entera |
| Reglas de viabilidad | **Del diagrama de flujo `.pen`** | Fuente de verdad = lógica n8n actual |
| Testing | **Solo cableado; calidad por prueba manual** | CI gratis/rápido/determinista |
| Si la IA falla | **Deriva a humano (handoff), sin reintentos** | Cero leads perdidos en un estudio jurídico |
| Estilo de respuesta | **Híbrido**: templates en momentos sensibles + texto libre con barreras para repreguntar | Control legal + naturalidad |
| Arquitectura | **Enfoque A — una llamada estructurada (JSON Schema) por turno** | Más barato/rápido; el esquema JSON es la barrera por construcción |

---

## 3. Arquitectura

### 3.1 Seam existente (no cambia su contrato salvo un agregado)

`engine/policy.ts` define hoy:
- `PolicyContext { conversation, newMessages }`
- `Action` (union: `reply | setState | setMateria | setViabilidad | setFollowUp | handoff | close`)
- `Policy { decide(ctx): Promise<PolicyDecision> }`

`processor.step(convId, policy = stubPolicy)` arma el contexto, llama `policy.decide()` y aplica las acciones (inserta reply, encola outbound, valida transiciones con `machine.canTransition`, publica al WS). **Todo esto se reutiliza tal cual.**

**Único cambio al seam:** extender `PolicyContext` con `history: Message[]` (hilo reciente), porque la IA necesita ver la conversación completa, no solo los mensajes nuevos. `processor.step()` lo llena (lee los últimos N mensajes de la conversación).

### 3.2 Componentes nuevos (`packages/backend/src/`)

| Archivo | Responsabilidad | Depende de |
|---|---|---|
| `ai/types.ts` | Interfaz `AiClient` (inyectable) + tipo/zod-schema `Classification` | `@pys/shared` |
| `ai/openai-client.ts` | Implementación real de `AiClient`: `classify()`, `transcribe()`, `describeImage()` | SDK `openai`, `config` |
| `ai/rules.ts` | Criterios de calificación/viabilidad **por materia** (dato estructurado) | `@pys/shared` |
| `ai/prompts.ts` | Construye el system prompt (tono + guardrails + reglas + estado + esquema) | `ai/rules.ts`, `ai/templates.ts` |
| `ai/templates.ts` | Mensajes aprobados para momentos sensibles | — |
| `ai/enrich.ts` | Multimedia → texto: audio (transcribe), imagen (describe) | `AiClient` |
| `engine/ai-policy.ts` | Implementa `Policy`: enrich → prompt → classify → valida → mapea a `Action[]`; error → handoff | todos los `ai/*`, `machine` |
| `scripts/ai-smoke.ts` | Prueba manual contra API real (`pnpm ai:smoke`) | `ai/openai-client.ts` |

### 3.3 Cableado

- `workers/runtime.ts` — `step(convId, config.aiEnabled ? aiPolicy : stubPolicy)`.
- `aiPolicy` se construye con el `AiClient` real (OpenAI). En tests se inyecta un `AiClient` fake.
- `core/config.ts` + `.env.example` — nuevas env (ver §7).
- `packages/backend/package.json` — dep `openai`, script `ai:smoke`.

### 3.4 Diagrama de componentes

```
webhook → ingest queue → processor.step(convId, aiPolicy)
                                          │
                                          ├─ ctx = { conversation, newMessages, history }
                                          ▼
                                    ai-policy.decide(ctx)
                                          │
              ┌───────────────┬───────────┴─────────────┐
              ▼               ▼                          ▼
        enrich(media)   prompts.build()            openai.classify()
        (transcribe/    (tono+guardrails+           (JSON Schema)
         describe)       reglas+history)                 │
              └───────────────┴──────────► Classification (zod-validada)
                                                         │
                                              map → Action[]  (templates / clarifyText)
                                                         │
                                          (throw en cualquier paso → [reply(template), handoff])
                                                         ▼
                              processor aplica Action[] (igual que hoy)
```

---

## 4. Contrato de IA

### 4.1 `AiClient` (interfaz inyectable)

```ts
interface AiClient {
  classify(input: ClassifyInput): Promise<Classification>;   // JSON estructurado
  transcribe(audioUrl: string): Promise<string>;             // Whisper
  describeImage(imageUrl: string): Promise<string>;          // visión GPT-4o
}
```

`ClassifyInput` = `{ systemPrompt: string; history: ChatTurn[]; currentTurn: string }`.

### 4.2 `Classification` (salida cerrada — único output de la IA)

```ts
{
  materia: Materia | 'desconocida',
  viabilidad: 'alta' | 'media' | 'baja' | 'indeterminada',
  followUp: 'interesado' | 'rechazo' | 'postergar' | 'resuelto' | 'hostil' | 'ambiguo',
  decision: 'greet' | 'ask_more' | 'offer_meeting' | 'reject' | 'handoff' | 'hostile_close',
  clarifyText: string | null,           // SOLO usado si decision === 'ask_more'
  reason: string                        // interno: log + motivo de handoff
}
```

Se valida con **zod** tras la llamada. Si la validación falla → tratar como error → handoff.
La llamada usa **Structured Outputs de OpenAI** (`response_format` con JSON Schema) para forzar la forma.

**El estado conversacional NO lo decide la IA**: se deriva determinísticamente de `decision` (ver §4.3) y el processor lo valida con `machine.canTransition`. Así hay una sola fuente de verdad para el estado y una superficie menos de alucinación.

### 4.3 Mapeo `decision` → `Action[]`

| decision | texto de `reply` | acciones adicionales |
|---|---|---|
| `greet` | `templates.saludo` | `setState('calificando')` |
| `ask_more` | **`clarifyText`** (libre, guardrailed) | `setMateria`/`setViabilidad` si hay señal |
| `offer_meeting` | `templates.viable` | `setMateria`, `setViabilidad`, `setFollowUp('interesado')`, `setState('viable')` |
| `reject` | `templates.cierreAmable` | `setFollowUp('rechazo')`, `close` |
| `hostile_close` | `templates.hostil` | `setFollowUp('hostil')`, `close` |
| `handoff` | `templates.derivacion` | `setState('agendando')` si aplica, `handoff(reason)` |

Reglas de mapeo:
- El `setState` de cada fila es **fijo por `decision`** (no viene de la IA); el processor lo descarta si `!canTransition` (sin romper).
- `setMateria` solo se emite si `materia !== 'desconocida'`.
- `setViabilidad` solo si `viabilidad !== 'indeterminada'`.
- **Solo `ask_more` deja a la IA redactar libre.** El resto son textos aprobados (los momentos sensibles —decir "es viable", cerrar, derivar— nunca los improvisa la IA).

### 4.4 Reglas por materia (`ai/rules.ts`)

Estructura por cada una de las 8 materias (`jubilaciones, pension, art, despidos, transito, multas, veraz, general`):

```ts
{
  materia: Materia,
  preguntasClave: string[],     // qué debe averiguar la IA para calificar
  criteriosViable: string[],    // qué hace al caso viable
  criteriosNoViable: string[],  // qué lo descarta
}
```

`prompts.ts` inyecta estas reglas en el system prompt como guía estricta: la IA no asigna viabilidad fuera de estos criterios.

> **Dependencia dura:** el contenido de `rules.ts` se extrae del archivo `diagra de flujo.pen` (lógica conversacional de n8n actual), que requiere la app **Pencil** abierta para leerse vía MCP. **Estado al escribir este spec: Pencil no conectada.**
>
> **Plan de contingencia:** si al momento de implementar `rules.ts` el `.pen` sigue inaccesible, se redactan criterios **BORRADOR** por materia (marcados explícitamente `// BORRADOR — requiere revisión de abogado`) y se reemplazan apenas se pueda leer el diagrama. Esto degrada (criterios provisorios) pero **no bloquea** el resto del sub-proyecto.

---

## 5. Guardrails (reglas duras en el system prompt)

- **NUNCA** garantiza resultados, montos de indemnización ni plazos de un juicio.
- **NUNCA** cotiza honorarios → si preguntan, deriva a "lo ve el asesor en la cita" (template).
- **NUNCA** da asesoría legal definitiva — orienta y deriva.
- **No inventa** datos, fechas ni normas; si falta información, repregunta (`ask_more`).
- Consulta **fuera de las 8 materias** → `decision: 'handoff'`.
- Mensaje **hostil** → `decision: 'hostile_close'`.
- Idioma: **español rioplatense**, tono Prats & Simon (cordial, profesional, claro).

El esquema JSON cerrado (§4.2) refuerza estos límites por construcción: la IA no puede emitir texto libre salvo en `clarifyText`, y ese campo también está sujeto a los guardrails.

---

## 6. Manejo de errores

| Falla | Comportamiento |
|---|---|
| `classify()` lanza / timeout (`AI_TIMEOUT_MS`, default 20s) | `Action[] = [reply(templates.derivacion), handoff(reason: 'ai_error:<msg>')]`. Se loguea el error. **Sin reintentos** (decisión del cliente). |
| Validación zod del `Classification` falla | Igual que arriba (se trata como error → handoff). |
| `transcribe()` falla en **un** mensaje de audio | Ese mensaje entra como `"[audio no transcrito]"`; el turno continúa. |
| `describeImage()` falla en **una** imagen | Ese mensaje entra como `"[imagen no procesada]"`; el turno continúa. |

Principio: un fallo de **multimedia** degrada ese mensaje pero no tira el turno; un fallo de la **clasificación** deriva a humano.

---

## 7. Configuración (env)

| Variable | Default | Notas |
|---|---|---|
| `OPENAI_API_KEY` | — | Requerida si `AI_ENABLED`. Sin ella → arranca con `stubPolicy`. |
| `AI_ENABLED` | `true` si hay key, si no `false` | Elige `aiPolicy` vs `stubPolicy` en runtime. |
| `AI_MODEL` | `gpt-4o` | Modelo de clasificación/visión. |
| `AI_TRANSCRIBE_MODEL` | `whisper-1` | Transcripción de audio. |
| `AI_TIMEOUT_MS` | `20000` | Timeout por llamada. |

Sin key configurada el sistema funciona idéntico a hoy (`stubPolicy`) — CI, tests y demos `sim:inbound` quedan intactos.

---

## 8. Multimedia

- `enrich.ts` recorre `newMessages`: si `type === 'audio'` y hay `mediaUrl` → `transcribe()`; si `type === 'image'` y hay `mediaUrl` → `describeImage()`. El resultado se concatena al texto del turno que ve la IA.
- En **modo simulado** no existen URLs reales de media → los tests usan `AiClient` fake; `ai:smoke` usa un archivo fixture local.
- (Opcional, fuera de alcance salvo pedido: script `sim:inbound --script audio-transito` con fixture de audio.)

---

## 9. Testing (solo cableado)

Decisión del cliente: **sin tests de calidad de IA**; se testea el cableado con un `AiClient` **fake** (respuestas `Classification` predefinidas). Cero llamadas a API real en CI.

**Cobertura:**
- `ai-policy` (unit, fake client):
  - mapeo `decision` → `Action[]` correcto para las 6 decisiones.
  - momentos sensibles usan **template**; `ask_more` usa **`clarifyText`**.
  - `materia: 'desconocida'` no emite `setMateria`; `viabilidad: 'indeterminada'` no emite `setViabilidad`.
  - error del client / zod inválido → `[reply(derivacion), handoff]`.
  - audio → llama `transcribe()`; imagen → llama `describeImage()`; fallo de media degrada sin tirar el turno.
- `processor` (integración, fake client): `step()` end-to-end actualiza estado/reply y publica al WS (reusa el harness actual).

**Calidad de IA:** `pnpm ai:smoke` (manual, API real) cuando el cliente lo pida.

---

## 10. Cobertura del entregable Fase 2

| Ítem del presupuesto | Cubierto por |
|---|---|
| Detección de intención y clasificación por materia legal | `Classification.materia` + `rules.ts` |
| Clasificación de seguimiento (interesado/rechazo/postergar/…) | `Classification.followUp` |
| Transcripción de audios e interpretación de imágenes | `enrich.ts` (Whisper + visión) |
| Lógica de viabilidad por rama (8 materias) | `Classification.viabilidad` + `rules.ts` (del `.pen`) |

---

## 11. Riesgos y dependencias

| Riesgo / Dependencia | Mitigación |
|---|---|
| `.pen` inaccesible al implementar `rules.ts` | Criterios BORRADOR marcados para revisión de abogado; se reemplazan al leer el diagrama (§4.4). |
| Datos legales de clientes salen a OpenAI (EEUU) | Decisión asumida por el cliente; no se usan para entrenamiento (config OpenAI). Documentar en capacitación/entrega. |
| Costo por uso de API | `AI_ENABLED=false` desactiva; smoke manual controlado; sin tests contra API real. |
| Viabilidad mal asignada (riesgo legal) | Esquema cerrado + reglas estrictas por materia + templates en momentos sensibles; criterios validados por abogado. |
| No-determinismo de la IA | Momentos sensibles por template (no improvisados); solo `ask_more` es texto libre. |

---

## 12. Próximo paso

`writing-plans` → plan de implementación detallado del sub-proyecto 3.
**Antes de codear `rules.ts`:** abrir Pencil con `diagra de flujo.pen` para extraer las reglas reales (o aplicar el plan de contingencia §4.4).
