# 📊 Panorama del Proyecto — Plataforma Prats & Simon

**Fecha:** 2026-06-11 · **Branch actual:** `motor-flujos-builder`

---

## 1. ¿Qué es este proyecto?

Una **plataforma de automatización omnicanal** para el estudio jurídico **Prats & Simon Abogados** (Argentina). Reemplaza una serie de automatizaciones n8n por un sistema propio que:

- Recibe consultas por **WhatsApp, Instagram, Messenger y TikTok**
- Las califica automáticamente con **IA** (materia legal, viabilidad, intención)
- Gestiona la conversación via una **máquina de estados** conversacional
- Provee un **panel de administración** en tiempo real para los agentes humanos
- Incluye derivación a humano (handoff), recepción de casos, agendamiento de citas, y métricas

**Presupuesto:** $320.000 ARS en 7 fases (0-6)

---

## 2. Arquitectura

```mermaid
graph TB
    subgraph "Canales Externos"
        WA["WhatsApp Cloud API"]
        IG["Instagram DM"]
        MSG["Messenger"]
        TK["TikTok"]
    end

    subgraph "Backend (Fastify + Node.js)"
        WH["Webhooks"]
        NORM["Normalización"]
        Q["BullMQ (Redis)"]
        ENG["Motor de Estado"]
        POL["Policy (IA / Stub)"]
        FLOW["Flow Engine"]
        DB["PostgreSQL (Drizzle ORM)"]
        WS["WebSocket"]
        API["REST API"]
    end

    subgraph "Panel (React + Vite)"
        INBOX["Inbox Conversaciones"]
        INTAKE["Recepción"]
        TEAM["Equipo"]
        FLOWS_UI["Builder de Flujos"]
        CONN["Conexiones"]
        STUBS["Stubs (Agenda/Métricas/etc.)"]
    end

    WA & IG & MSG & TK --> WH
    WH --> NORM --> Q --> ENG
    ENG --> POL
    ENG --> FLOW
    POL --> DB
    FLOW --> DB
    DB --> API
    API --> INBOX & INTAKE & TEAM & FLOWS_UI & CONN
    ENG --> WS --> INBOX
```

### Stack Tecnológico

| Capa | Tecnologías |
|------|-------------|
| **Monorepo** | pnpm workspaces, 3 paquetes (`backend`, `panel`, `shared`) |
| **Backend** | Node.js ≥20, Fastify 4, TypeScript, Drizzle ORM, BullMQ, Redis, PostgreSQL 16 |
| **Panel** | React 18, Vite 5, React Router 6, TanStack Query, ReactFlow (XYFlow), Lucide Icons |
| **IA** | OpenAI SDK (GPT), Zod para validación de salida estructurada |
| **Infra local** | Docker Compose (PostgreSQL + Redis) |
| **Testing** | Vitest, Testing Library, Supertest, MSW |
| **CI/CD** | GitHub Actions (`ci.yml`) |

---

## 3. Estructura del Código

```
plataforma prats y simon/
├── packages/
│   ├── backend/                    # @pys/backend
│   │   ├── src/
│   │   │   ├── ai/                 # 🧠 Motor IA (prompts, rules, OpenAI client, enrich)
│   │   │   ├── channels/           # 📱 Adaptadores (WhatsApp, IG, Messenger, TikTok, sim)
│   │   │   ├── core/               # ⚙️ Config, auth, crypto, redis, queue, ws, events
│   │   │   ├── db/                 # 🗄️ Schema Drizzle, migrations, seed
│   │   │   ├── engine/             # 🔄 Motor conversacional (policy, processor, machine, flow/)
│   │   │   │   └── flow/           # 🔀 Flow engine (ejecutores, data sources, orquestador)
│   │   │   ├── modules/            # 🌐 Rutas API (auth, conversations, messages, intake, etc.)
│   │   │   └── workers/            # 👷 BullMQ workers (inbound, outbound)
│   │   ├── test/                   # 🧪 40 archivos de test
│   │   └── drizzle/                # 📋 6 migraciones SQL
│   │
│   ├── panel/                      # @pys/panel
│   │   ├── src/
│   │   │   ├── app/                # Router + AppLayout (sidebar navy/dorado)
│   │   │   ├── features/           # 7 features (auth, inbox, intake, team, flows, connections, stubs)
│   │   │   ├── lib/                # API client, auth context, WS, hooks
│   │   │   ├── ui/                 # Design tokens + componentes base
│   │   │   └── assets/             # Logos SVG, isotipo
│   │   └── images/                 # Imágenes estáticas
│   │
│   └── shared/                     # @pys/shared
│       └── src/                    # Enums, types, permissions, flow types
│
├── docs/
│   ├── informe-avance-2026-06-03.md
│   └── superpowers/
│       ├── specs/   (7 documentos de diseño)
│       └── plans/   (5 planes de implementación)
│
└── docker-compose.yml              # PostgreSQL 16 + Redis 7
```

### Métricas del Código

| Métrica | Valor |
|---------|-------|
| **Archivos fuente** (`.ts`, `.tsx`, `.css`) | ~145 |
| **Tamaño total fuente** | ~292 KB |
| **Tests backend** | 40 archivos |
| **Commits totales** | 117 |
| **Migraciones DB** | 6 |
| **Specs/Plans documentados** | 12 documentos |

---

## 4. Modelo de Datos

```mermaid
erDiagram
    users ||--o{ handoffEvents : "agente"
    users ||--o{ conversations : "asignado"
    users ||--o{ intakeForms : "creado por"
    
    contacts ||--o{ channelIdentities : "tiene"
    contacts ||--o{ conversations : "participa"
    contacts ||--o{ intakeForms : "sobre"
    contacts ||--o{ appointments : "tiene"
    contacts ||--o{ legalsurfOrders : "tiene"
    
    channelIdentities ||--o{ conversations : "canal"
    
    conversations ||--o{ messages : "contiene"
    conversations ||--o{ handoffEvents : "eventos"
    conversations ||--o{ flowExecutions : "ejecuta"
    
    flows ||--o{ flowExecutions : "instancia"
    
    channelConnections {
        uuid id PK
        enum channel UK
        text credentials_enc
        boolean is_active
    }
```

**13 tablas:** `users`, `contacts`, `channelIdentities`, `conversations`, `messages`, `handoffEvents`, `intakeForms`, `offices`, `appointments`, `legalsurfOrders`, `flows`, `flowExecutions`, `channelConnections`

---

## 5. Estado por Fase del Presupuesto

| Fase | Nombre | Estado | % |
|------|--------|--------|---|
| **0** | Relevamiento, Arquitectura y Diseño | ✅ Completa | 100% |
| **1** | Core Backend y Motor Conversacional | ✅ Completa | 100% |
| **2** | Motor de Inteligencia Artificial | 🟡 Parcial | ~60% |
| **3** | Canales Omnicanal | 🟡 Código completo, conexión real pendiente | 85% |
| **4** | Agendamiento | 🟡 Parcial (leads 72hs + spec escrita) | 25% |
| **5** | Integración Legal Surf | ⬜ No iniciada | 0% |
| **6** | Panel, Testing y Deploy | 🟡 Núcleo completo + stubs | 65% |

### Detalle de lo que está y lo que falta:

#### ✅ Lo que ya funciona
- **Pipeline conversacional completo** (ingesta → motor de estado → respuesta → handoff)
- **4 adaptadores de canal** (WhatsApp, IG, Messenger, TikTok) en modo simulado
- **CRUD de conexiones de canal** con cifrado AES-256-GCM de credenciales
- **Panel operativo**: Inbox con WS en tiempo real, Recepción, Equipo, Login con sesión
- **Motor de flujos visuales** (ReactFlow builder + engine backend con ejecutores)
- **Flow Engine** con ejecutores: `generic`, `legal`, `aiAgent`, `aiOrchestrator`
- **IA integrada**: prompts, reglas por materia, validación Zod, fallback a handoff
- **Buffer + deduplicación** de mensajes con BullMQ + Redis
- **Máquina de estados** conversacional (`nuevo → calificando → viable → agendando → etc.`)
- **Identidad de marca** (navy + dorado, Lato, logos SVG)
- **40 tests automatizados** (unit + integración + e2e)
- **CI configurado** (GitHub Actions)

#### 🟡 Parcialmente hecho
- **Motor IA**: la interfaz `AiClient` y `ai-policy.ts` están escritos, los prompts y reglas existen, pero las reglas de viabilidad son **PROVISORIAS** (marcadas como borrador, requieren revisión de abogado)
- **Canales**: código completo pero ⛔ **sin credenciales reales de Meta/TikTok** (depende del cliente)
- **Agendamiento**: existe la spec (`p3a-design.md`) y el scheduler de leads estancados, pero falta todo lo de Google Calendar, oficinas, recordatorios

#### ⬜ Pendiente
- **Legal Surf** (Fase 5 completa)
- **Google Calendar** + selección de oficina + recordatorios
- **Transcripción de audio** + **interpretación de imágenes** con la IA
- **Panel de métricas/KPI** (hoy es stub)
- **Deploy a producción**
- **Migración de datos desde n8n**
- **Capacitación al cliente**

---

## 6. Branches Activos

| Branch | Descripción | Estado |
|--------|-------------|--------|
| `main` | Rama principal estable | 2 sub-proyectos mergeados |
| `motor-flujos-builder` ⬅️ **actual** | Builder de flujos + conexiones de canales | En progreso |
| `sub-proyecto-3-motor-ia` | Motor de IA | Creada, por empezar |
| `sub-proyecto-4-agendamiento` | Agendamiento nativo | Creada, spec escrita |

---

## 7. Flujo de Desarrollo

El proyecto sigue un **ciclo por sub-proyecto** bien documentado:

```
Spec (diseño) → Plan (tareas TDD) → Implementación → Tests → Merge a main
```

| Sub-proyecto | Estado | Fases que cubre |
|---|---|---|
| **1 — Cimientos + Panel** | ✅ mergeado | Fase 0 + núcleo Fase 6 |
| **2 — Canales + Motor de Estado** | ✅ mergeado | Fase 1 + Fase 3 (código) + leads 72hs |
| **P1 — Motor de Flujos** | ✅ en branch actual | Base de Fase 2 |
| **P1.5 — Builder completo + Orquestador** | ✅ en branch actual | Extension Fase 2 |
| **B — Conexiones de Canales** | ✅ en branch actual | Cierre de Fase 3 (código) |
| **P3a — Agendamiento** | 📄 spec escrita | Fase 4 |
| **3 — Motor de IA** | 📄 spec escrita | Fase 2 (clasificación real) |

---

## 8. Deuda Técnica y Riesgos

> [!WARNING]
> **Reglas de viabilidad provisorias** — El archivo `ai/rules.ts` contiene criterios de calificación por materia marcados como `⚠️ BORRADOR — requiere revisión de abogado`. Están basados en conocimiento general, no en los flujos originales de n8n (`diagra de flujo.pen`).

> [!WARNING]
> **Credenciales de Meta/TikTok** — Los adaptadores de canal funcionan en modo simulado. La conexión real está bloqueada por credenciales del cliente (verificación de apps business).

> [!NOTE]
> **Branch `motor-flujos-builder` sin mergear** — Hay trabajo significativo (flujos + builder + conexiones) que todavía no está en `main`. Este es el siguiente merge natural.

> [!NOTE]
> **Stub pages** — Las rutas `/agenda`, `/legalsurf`, `/llamadas` y `/metricas` son páginas esqueleto que muestran solo el título. Se llenarán cuando se implementen las fases correspondientes.

---

## 9. Próximos Pasos Sugeridos (Prioridad)

1. **🔀 Mergear `motor-flujos-builder` → `main`** — Estabilizar el builder de flujos y las conexiones de canales
2. **🧠 Motor de IA (Fase 2)** — Reemplazar la policy provisoria por clasificación real con OpenAI (la infraestructura ya está lista: `AiClient`, prompts, reglas)
3. **📱 Gestionar credenciales Meta/TikTok** en paralelo (del lado del cliente)
4. **📅 Agendamiento (Fase 4)** — Google Calendar, oficinas, recordatorios (spec `p3a` ya escrita)
5. **📋 Legal Surf (Fase 5)** — Carpetas Drive, pedidos de jubilación
6. **🚀 Deploy + migración n8n + capacitación**

---

## 10. Hitos de Pago

| Pago | Monto | Condición | Estado actual |
|------|-------|-----------|---------------|
| **1 — Inicio** | $96.000 | Firma + Fase 0 | Fase 0 completa |
| **2 — Avance** | $128.000 | Aprobación Fase 3 (canales) | Código completo; falta validar con credenciales reales |
| **3 — Entrega** | $96.000 | Deploy final | Pendiente (Fases 2, 4, 5 + deploy) |
