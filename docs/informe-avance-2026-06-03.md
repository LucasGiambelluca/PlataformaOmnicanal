# Informe de Avance — Plataforma de Automatización Omnicanal

**Estudio Prats & Simon Abogados**
Fecha: 2026-06-03 · Presupuesto v2 ($320.000 ARS, 7 fases)

---

## Resumen ejecutivo

El desarrollo avanza por **sub-proyectos** (cada uno con spec → plan → implementación → tests → merge), que cubren las fases del presupuesto. A la fecha:

- ✅ **Fase 0** (Relevamiento, Arquitectura y Diseño) — **completa**
- ✅ **Fase 1** (Core Backend y Motor Conversacional) — **completa**
- 🟡 **Fase 3** (Canales Omnicanal) — **código completo, conexión real pendiente de credenciales del cliente**
- 🟡 **Fase 4** (Agendamiento) — **parcial**: el módulo de "leads sin respuesta 72hs" está hecho; el agendamiento con Google Calendar, no
- 🟡 **Fase 6** (Panel, Testing) — **núcleo del panel completo y testeado**; métricas/citas/llamadas reales quedan como pantallas-esqueleto; deploy pendiente
- ⬜ **Fase 2** (Motor de IA) — **no iniciada** (es el próximo sub-proyecto)
- ⬜ **Fase 5** (Integración Legal Surf) — no iniciada

**Dónde estamos parados:** terminadas las Fases 0 y 1, con la capa de canales (Fase 3) construida contra la spec de cada API y operando en modo simulado. El próximo paso natural es la **Fase 2 (Motor de IA)**, que reemplaza la lógica de respuesta provisoria por inteligencia real.

---

## Estado detallado por fase del presupuesto

### ✅ Fase 0 — Relevamiento, Arquitectura y Diseño
*(Entregable: documento de arquitectura + esquema de datos + prototipo navegable del panel)*

| Ítem | Estado |
|---|---|
| Ingeniería inversa de las automatizaciones n8n (flujo + ramas + subflujos) | ✅ relevado (diagrama de flujo) |
| Arquitectura del software (servicios, BD, colas, estado, deduplicación) | ✅ definida e implementada |
| Modelo de datos (contactos, conversaciones, formularios, citas, pedidos) | ✅ completo y migrado |
| Diseño UX/UI del panel | ✅ marca aplicada (navy + dorado, Lato, logos SVG) |
| Prototipo navegable | ✅ panel real funcionando |

**Cubierto por:** Sub-proyecto 1 (Cimientos + Panel).

### ✅ Fase 1 — Core Backend y Motor Conversacional
*(Entregable: API + motor conversacional base operativo)*

| Ítem | Estado |
|---|---|
| Backend Node.js + TypeScript con buenas prácticas + CI | ✅ (Fastify, Drizzle, monorepo pnpm, GitHub Actions) |
| Ingesta de webhooks y normalización (texto, audio, imagen, archivo) | ✅ |
| Motor de estado conversacional (máquina por contacto + materia) | ✅ |
| Buffer y deduplicación de mensajes en ráfaga (Redis) | ✅ (BullMQ + debounce + dedup) |
| Persistencia en PostgreSQL (contactos, conversaciones, memoria) | ✅ |

**Cubierto por:** Sub-proyecto 2 (Canales + Motor de Estado).

### ⬜ Fase 2 — Motor de Inteligencia Artificial — *PRÓXIMA*
*(Entregable: módulo de IA integrado y verificado)*

| Ítem | Estado |
|---|---|
| Detección de intención y clasificación por materia legal | ⬜ pendiente (hoy: keywords provisorios) |
| Clasificación de seguimiento (interesado/rechazo/postergar/etc.) | ⬜ pendiente (hoy: keywords) |
| Transcripción de audios e interpretación de imágenes | ⬜ pendiente |
| Lógica de viabilidad por rama (8 materias) | ⬜ pendiente (hoy: provisorio) |

**Nota:** el motor ya tiene un *seam* limpio (interfaz `Policy`) donde se enchufa la IA **sin tocar** el motor de estado ni el ruteo. Hoy corre una política determinista por palabras clave que demuestra el flujo completo; la IA la reemplaza.

### 🟡 Fase 3 — Canales Omnicanal — *código completo, conexión real pendiente*
*(Entregable: 4 canales operativos y unificados)*

| Ítem | Estado |
|---|---|
| Adaptadores WhatsApp / Messenger / Instagram / TikTok | ✅ construidos contra la spec de cada API |
| Normalización a formato común + ruteo consciente de canal | ✅ |
| Capa de envío unificada con reintentos | ✅ (modo simulado) |
| **Conexión real a Meta/TikTok** | ⛔ **bloqueada: requiere cuentas business verificadas + tokens del cliente** |

**Importante:** el presupuesto aclara que la verificación de apps/cuentas en Meta y TikTok corre por cuenta del cliente y los tiempos dependen de cada plataforma. La plataforma está lista para conectar: apenas lleguen las credenciales, se cambia a modo producción (`CHANNELS_SIM=false`) sin reescribir nada.

### 🟡 Fase 4 — Módulo de Agendamiento — *parcial*
*(Entregable: módulo de citas + base de datos de leads sin respuesta)*

| Ítem | Estado |
|---|---|
| Base de datos de leads estancados 72hs (tel, nombre, resumen) | ✅ implementado (scheduler automático → estado "estancada") |
| Solicitud de teléfono + selección de oficina (CABA/Quilmes/Haedo/video) | ⬜ pendiente |
| Clasificación de zona (GBA/Interior) y derivación por oficina | ⬜ pendiente |
| Integración Google Calendar + prioridad/capacidad por agente | ⬜ pendiente |
| Recordatorio 24hs + reprogramación | ⬜ pendiente |

### ⬜ Fase 5 — Integración Legal Surf — *no iniciada*
*(Entregable: Legal Surf propio + pedidos de jubilación automáticos)*

Carpeta + carátula automáticas en Drive al cerrar cliente · pedidos de jubilación · mapeo de campos + trazabilidad. **Pendiente.**

### 🟡 Fase 6 — Panel de Administración, Testing y Deploy — *núcleo completo*
*(Entregable: plataforma en producción + documentación + capacitación)*

| Ítem | Estado |
|---|---|
| Panel: conversaciones + derivación a humano (handoff) | ✅ |
| Formulario de recepción nativo (reemplaza el Excel, mata la doble carga) | ✅ |
| Usuarios por empleada + teléfono vinculado | ✅ |
| Pruebas funcionales / integración / carga | ✅ tests automatizados (unit + integración + e2e) |
| Panel de métricas / KPI | 🟡 pantalla-esqueleto (se llena con datos reales al avanzar) |
| Estado de citas y pedidos Legal Surf | 🟡 pantalla-esqueleto (dependen de Fases 4 y 5) |
| Panel para llamadas telefónicas | 🟡 pantalla-esqueleto |
| Migración de datos desde n8n | ⬜ pendiente |
| Deploy en producción + documentación + capacitación | ⬜ pendiente (requiere infraestructura del cliente) |

---

## Mapa sub-proyectos → fases

| Sub-proyecto | Estado | Fases del presupuesto que cubre |
|---|---|---|
| **1 — Cimientos + Panel** | ✅ completo (mergeado) | Fase 0 completa + núcleo de Fase 6 |
| **2 — Canales + Motor de Estado** | ✅ completo (mergeado) | Fase 1 completa + Fase 3 (código) + leads-72hs de Fase 4 |
| **3 — Motor de IA** | ⬜ próximo | Fase 2 |
| **4 — Agendamiento + Leads** | ⬜ pendiente | resto de Fase 4 |
| **5 — Legal Surf** | ⬜ pendiente | Fase 5 |
| (cierre) Deploy + migración n8n | ⬜ pendiente | resto de Fase 6 |

---

## Hitos de pago del presupuesto

| Pago | Monto | Condición | Estado |
|---|---|---|---|
| Pago 1 — Inicio | $96.000 | Al firmar y comenzar la Fase 0 | — |
| Pago 2 — Avance | $128.000 | Aprobación de la **Fase 3 (canales omnicanal)** | la capa de canales está **código-completa**; la "aprobación" plena depende de validar con credenciales reales de Meta/TikTok (provistas por el cliente) |
| Pago 3 — Entrega final | $96.000 | Aprobación final y deploy en producción | pendiente (faltan Fases 2, 4, 5 y el deploy) |

---

## Próximos pasos sugeridos

1. **Fase 2 — Motor de IA** (sub-proyecto 3): reemplazar la política provisoria por clasificación real (intención/materia/seguimiento/viabilidad) + transcripción de audio + visión. El motor ya está preparado para enchufarla.
2. **Gestionar credenciales Meta/TikTok** en paralelo (es del cliente y tiene tiempos externos) para poder cerrar la Fase 3 con tráfico real.
3. **Fase 4 — Agendamiento** (Google Calendar, oficinas, recordatorios) sobre la base de leads que ya existe.
4. **Fase 5 — Legal Surf** y, al final, **deploy + migración n8n + capacitación**.

---

## Evidencia técnica (a hoy)

- 2 sub-proyectos mergeados a `main`, 64 tests automatizados verdes (unit + integración + e2e), CI configurado.
- Pipeline conversacional verificado end-to-end en modo simulado: un mensaje entrante recorre ingesta → motor → respuesta del bot → handoff a humano, visible en el panel en tiempo real.
- Panel operativo con identidad de marca aplicada (logos SVG, paleta navy+dorado, tipografía Lato).
