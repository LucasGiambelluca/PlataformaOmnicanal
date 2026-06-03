# Spec — Sub-proyecto 1: Cimientos + Panel

**Plataforma de Automatización Omnicanal Legal — Prats & Simon Abogados**
Fecha: 2026-06-03 · Versión: 1.0 · Estado: aprobado para planificación

---

## 1. Contexto

La plataforma completa reemplaza las automatizaciones n8n actuales del estudio por un software propietario, omnicanal (WhatsApp, Instagram, Messenger, TikTok), con clasificación legal por IA, agendamiento, integración Legal Surf y panel de administración. Son 8 subsistemas construidos en 5 etapas.

Este spec cubre **únicamente el Sub-proyecto 1: Cimientos + Panel** — la base sobre la que se apoyan todos los módulos posteriores. Cada sub-proyecto siguiente tendrá su propio ciclo spec → plan → implementación.

### Orden de construcción de la plataforma
1. **Cimientos + Panel** (este spec)
2. Capa de canales + Motor de estado conversacional
3. Motor de IA
4. Agendamiento + Leads 72hs
5. Legal Surf

### Decisiones de scope ya tomadas
- **Canales**: WhatsApp + Instagram + Messenger (Facebook) + TikTok.
- **Roles**: Admin + Agente.
- **Pantallas completas en este sub-proyecto**: Login, Inbox, Recepción, Equipo. El resto (Agenda, Legal Surf, Llamadas 72hs, Métricas) entran como *stubs* navegables.
- **Identidad omnicanal**: cada canal es una conversación separada; sin auto-merge de la misma persona entre canales (merge manual queda para después).
- **Formulario de recepción**: campos fijos como columnas + campos variables por materia en `jsonb`.

---

## 2. Objetivo del sub-proyecto

Entregar la base técnica y el panel operativo mínimo viable:

- Monorepo, esquema de datos, autenticación y esqueleto de backend funcionando.
- Panel React con **Inbox omnicanal + handoff** y **Recepción nativa** totalmente funcionales (contra DB sembrada).
- Pantallas-esqueleto del resto, navegables, con contrato de API definido.
- Identidad de marca Prats & Simon aplicada (dark sidebar + área de trabajo clara).

**No incluye**: conexión real a las APIs de Meta/TikTok, motor de IA, lógica de agendamiento/Legal Surf (son sus propios sub-proyectos). El panel se alimenta de una DB sembrada y un stream de demo.

---

## 3. Arquitectura (Enfoque A — monolito modular)

Monorepo con **pnpm workspaces**. Backend Node + TypeScript (**Fastify**) como monolito modular sobre un único Postgres + Redis. Panel **React + Vite + TS**. Paquete `shared` con tipos/DTOs/enums como única fuente de verdad.

```
plataforma-prats-simon/
├─ package.json            # pnpm workspaces, scripts raíz
├─ pnpm-workspace.yaml
├─ docker-compose.yml      # Postgres + Redis local
├─ packages/
│  ├─ shared/              # tipos TS + DTOs + enums (materias, canales, roles, permisos)
│  │  └─ src/{types,dto,enums,permissions}.ts
│  ├─ backend/             # Node + TS (Fastify), monolito modular
│  │  ├─ src/
│  │  │  ├─ main.ts                 # bootstrap, plugins, rutas
│  │  │  ├─ db/                     # Drizzle: schema, migraciones, seed
│  │  │  ├─ core/                   # auth, config, errores, logger, ws
│  │  │  └─ modules/
│  │  │     ├─ contacts/            # contacto + identidades de canal      [COMPLETO]
│  │  │     ├─ conversations/       # conversación, mensaje, handoff       [COMPLETO]
│  │  │     ├─ intake/              # formulario recepción nativo          [COMPLETO]
│  │  │     ├─ users/               # admin/agente, teléfono vinculado     [COMPLETO]
│  │  │     ├─ scheduling/          # citas                                [STUB]
│  │  │     ├─ legalsurf/           # pedidos                              [STUB]
│  │  │     └─ metrics/             # KPI                                  [STUB]
│  │  └─ test/                      # vitest + supertest
│  └─ panel/               # React + Vite + TypeScript
│     ├─ src/
│     │  ├─ app/                    # router, layout (sidebar navy)
│     │  ├─ features/
│     │  │  ├─ inbox/               # bandeja + chat + handoff             [COMPLETO]
│     │  │  ├─ intake/              # form recepción                       [COMPLETO]
│     │  │  ├─ team/                # gestión de usuarios (admin)          [COMPLETO]
│     │  │  ├─ scheduling/          # [STUB navegable]
│     │  │  ├─ legalsurf/           # [STUB navegable]
│     │  │  ├─ calls/               # leads 72hs [STUB]
│     │  │  └─ metrics/             # [STUB]
│     │  ├─ ui/                     # design system: tokens marca, Button, Tag, Avatar…
│     │  └─ lib/                    # api client, ws client, auth
└─ .github/workflows/ci.yml         # lint + typecheck + test + build
```

**Decisiones técnicas:**
- **Fastify** sobre Express — performance + validación de schema nativa (TypeBox) que reusa tipos de `shared`.
- **Drizzle ORM** — migraciones TS type-safe, SQL explícito (mejor para las queries de métricas que vienen después).
- **`shared`** evita drift de tipos entre backend y panel.
- **STUB** = tabla en DB + endpoints que devuelven datos sembrados/vacíos + pantalla navegable. El contrato existe desde el día 1; cada fase futura rellena lógica sin tocar estructura.
- **`ui/`** = mini design system con los tokens de marca; todo lo visual deriva de ahí.

---

## 4. Modelo de datos

### Enums (en `shared`)
```
role         = admin | agente
channel      = whatsapp | instagram | messenger | tiktok
materia      = jubilaciones | pension | art | despidos | transito | multas | veraz | general
conv_status  = bot | abierta_humano | en_espera | agendada | cerrada
conv_state   = nuevo | calificando | viable | no_viable | agendando | seguimiento | estancada
follow_up    = interesado | rechazo | postergar | resuelto | hostil | ambiguo | null
viabilidad   = alta | media | baja | null
office       = caba | quilmes | haedo | videollamada
msg_dir      = inbound | outbound_bot | outbound_agent
msg_type     = text | audio | image | file
msg_status   = received | sent | delivered | read | failed
```

### Tablas (✅ COMPLETO / 🔲 STUB)

**✅ users** — `id · role · nombre · email · password_hash · phone · office(nullable) · active · created_at · deleted_at`

**✅ contacts** — `id · display_name · phone(nullable) · notas · created_at · updated_at · deleted_at`

**✅ channel_identities** — `id · contact_id→contacts · channel · external_id · handle · UNIQUE(channel, external_id)`

**✅ conversations** — `id · contact_id · channel_identity_id · channel · status(conv_status) · state(conv_state) · materia(nullable) · viabilidad · follow_up · assigned_agent_id→users(nullable) · last_message_at · created_at · closed_at`

**✅ messages** — `id · conversation_id · direction(msg_dir) · type(msg_type) · body · media_url(nullable) · external_id · status(msg_status) · sender_agent_id(nullable) · created_at`
Índices: `(conversation_id, created_at)`, `external_id`.

**✅ handoff_events** — `id · conversation_id · agent_id · action(take|release|close|reassign) · created_at`

**✅ intake_forms** — `id · contact_id · conversation_id(nullable) · materia · nombre · dni · telefono · zona · campos(jsonb) · resumen · completo(bool) · created_by_agent_id · created_at · updated_at`

**🔲 offices** (seed) — `code · nombre · direccion · timezone`
**🔲 appointments** — `id · conversation_id · contact_id · office · agent_id · scheduled_at · status · google_event_id(nullable) · created_at`
**🔲 legalsurf_orders** — `id · contact_id · tipo · estado · drive_folder_url(nullable) · payload(jsonb) · created_at`
**🔲 stale_leads** — derivada de conversaciones estancadas >72hs: `conversation_id · phone · nombre · resumen · last_contact_at`

**Transversal:** timestamps en UTC; presentación en `America/Argentina/Buenos_Aires`; soft-delete en contacts/users; migraciones Drizzle versionadas.

**Relaciones núcleo:** `contact 1─N channel_identities`, `contact 1─N conversations`, `conversation 1─N messages`, `conversation N─1 agent`.

---

## 5. Autenticación y roles

**Sesiones server-side en Redis** (no JWT): permite revocación instantánea y autentica el WebSocket del inbox con la misma cookie.

**Flujo:**
- Login `email + password` → hash **argon2id** → sesión en Redis (TTL 12h sliding) → cookie `httpOnly · Secure · SameSite=Lax`.
- Sin registro público: el admin crea usuarios y setea contraseña inicial; el agente la cambia al primer login.
- Reset de contraseña: lo dispara el admin (sin email-flow en este sub-proyecto).
- Protecciones: rate-limit en `/login` (5/min/IP), CSRF token en mutaciones, lockout temporal tras 10 intentos fallidos.
- **WebSocket**: valida la cookie de sesión en el `upgrade`; sesión revocada → socket cae.

**Matriz de permisos:**

| Acción | Admin | Agente |
|---|:--:|:--:|
| Ver bandeja / tomar cualquier conversación | ✅ | ✅ |
| Responder / handoff / cerrar conversación | ✅ | ✅ |
| Cargar formulario de recepción | ✅ | ✅ |
| Ver sus propias métricas | ✅ | ✅ |
| Ver métricas globales | ✅ | ❌ |
| Crear/editar/desactivar usuarios | ✅ | ❌ |
| Vincular teléfono a agente | ✅ | ❌ |
| Configuración global (oficinas) | ✅ | ❌ |
| Reasignar conversación ajena | ✅ | ❌ |

**Implementación:** middleware `requireAuth` + `requireRole('admin')`; scoping en la query (no solo UI); helper `can(user, action)` en `shared`, reusado por guard de backend y visibilidad de panel.

---

## 6. Panel — pantallas

Identidad de marca: **sidebar navy `#00172C`** con logo dorado; **área de trabajo clara** (blanco/crema `#faf8f4`); navy y **dorado `#DAA376`** como acentos; tipografía **Lato** (Black titulares, Bold CTA, Regular/Light cuerpo). Tokens en `ui/`.

| Pantalla | Estado | Contenido |
|---|---|---|
| **Login** | ✅ | email + password, marca |
| **Inbox** | ✅ | lista de conversaciones (tags por canal + materia) · chat (burbujas entrante/bot/agente) · handoff "Tomar conversación" · panel IA (materia/estado/viabilidad/zona) · realtime por WebSocket |
| **Recepción** | ✅ | ficha nativa: contacto (nombre/DNI/tel/email/zona) + materia/viabilidad + campos variables por materia (`jsonb`) + resumen · precarga desde conversación · autoguardado de borrador |
| **Equipo** | ✅ | admin: alta/baja de agentes, vincular teléfono, oficina, reset de contraseña |
| Agenda / Citas | 🔲 stub | calendario navegable vacío |
| Legal Surf | 🔲 stub | lista de pedidos |
| Llamadas 72hs | 🔲 stub | lista de leads estancados |
| Métricas | 🔲 stub | tarjetas KPI con placeholders |

**Realtime:** el Inbox se suscribe por WebSocket; nuevos mensajes y cambios de asignación (take/release) llegan en vivo a los clientes conectados.

---

## 7. Seed / mock

El panel **siempre** habla con la API real; los datos mock son una **DB sembrada** (`pnpm db:seed`, idempotente, Faker con seed fijo):

- 1 admin + 6 agentes reales: Daiana (CABA), Serena (Quilmes), Maura (Haedo), Dani/Lourdes/Lara (videollamada).
- 4 oficinas (CABA, Quilmes, Haedo, Videollamada).
- ~25 contactos con `channel_identities` en los 4 canales.
- ~30 conversaciones en distintos status/state/materia/viabilidad; algunas asignadas, en bot, y estancadas >72hs (alimenta el stub de Llamadas).
- Mensajes realistas por conversación (incluye tipos audio/imagen).
- 5–6 fichas de recepción en distintas materias (con `jsonb` variable).
- 2–3 filas en los stubs (appointments, legalsurf_orders) para que las pantallas no se vean vacías.

**Demo realtime:** script opcional `pnpm mock:stream` empuja un mensaje entrante nuevo cada X segundos por el mismo path que usará Meta → el inbox se actualiza en vivo sin canales reales conectados.

---

## 8. Testing y CI

**Backend** (`vitest` + `supertest`):
- Unit: guards de permisos (`can()`), scoping (agente → 403 en `/metrics/global`), helpers de máquina de estados.
- Integración: API contra Postgres efímero (Testcontainers) — login, listar/tomar conversación, crear ficha, CRUD usuarios. DB limpia por test.
- WebSocket: cliente A toma conversación → cliente B recibe el evento.

**Panel** (`vitest` + Testing Library + MSW):
- Render de Inbox y Recepción contra API mockeada.
- `can()` oculta/muestra controles según rol.

**E2E (Playwright): opcional.** Flujo login → inbox → tomar → responder. No bloquea el sub-proyecto.

**CI** (`.github/workflows/ci.yml`, en cada push/PR):
```
lint (eslint) → typecheck (tsc --noEmit en backend+panel+shared) → test (vitest) → build (backend + panel)
```
Servicios Postgres + Redis como containers del job. Merge bloqueado si algo falla. Coverage reportado sin gate estricto.

**Calidad de base:** ESLint + Prettier compartidos; `tsconfig` estricto (`strict`, `noUncheckedIndexedAccess`); Husky + lint-staged opcional.

---

## 9. Criterios de aceptación

- [ ] `docker-compose up` levanta Postgres + Redis; `pnpm db:migrate && pnpm db:seed` deja la base lista.
- [ ] Login funciona con sesión Redis; logout y revocación cortan acceso y WebSocket.
- [ ] Admin y Agente ven y pueden lo que define la matriz de permisos (verificado en backend, no solo UI).
- [ ] Inbox lista conversaciones sembradas con tags de canal/materia; abrir una muestra sus mensajes.
- [ ] Tomar/soltar/cerrar conversación funciona y se refleja en vivo en otro cliente (WebSocket).
- [ ] Recepción crea y edita una ficha (campos fijos + `jsonb` por materia), con precarga desde conversación.
- [ ] Equipo permite a un admin crear/desactivar un agente y vincular su teléfono.
- [ ] Las 4 pantallas stub son navegables sin romper.
- [ ] `pnpm mock:stream` hace aparecer mensajes nuevos en el inbox en vivo.
- [ ] CI verde: lint + typecheck + test + build.

---

## 10. Fuera de alcance (sub-proyectos posteriores)

Conexión real a Meta/TikTok · webhooks productivos · motor de IA (clasificación/transcripción/visión/viabilidad) · lógica de agendamiento + Google Calendar · integración Legal Surf + Drive · panel de llamadas telefónicas funcional · métricas/KPI reales · merge de identidad omnicanal · app móvil.
