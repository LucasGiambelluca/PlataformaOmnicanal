/**
 * Flujo default — paridad con stub-policy.ts.
 * KEEP IN SYNC: patterns aquí deben coincidir con los de stub-policy.ts.
 */
import type { FlowNode, FlowEdge, FlowTrigger } from '@pys/shared';

// ---------------------------------------------------------------------------
// Patterns (copiados de stub-policy.ts)
// ---------------------------------------------------------------------------
const HOSTIL_PATTERNS = ['idiota', 'estafa', 'garca', 'forro', 'basura', 'chorr'];

const MATERIA_PATTERNS = [
  { handle: 'jubilaciones', patterns: ['jubilaci', 'anses', 'moratoria'] },
  { handle: 'pension',      patterns: ['pensi[oó]n'] },
  { handle: 'art',          patterns: ['\\bart\\b', 'riesgo.*trabajo', 'accidente.*laboral'] },
  { handle: 'despidos',     patterns: ['despid', 'indemniza', 'me echaron'] },
  { handle: 'transito',     patterns: ['accidente', 'choque', 'tr[aá]nsito', 'me chocaron', 'siniestro'] },
  { handle: 'multas',       patterns: ['multa'] },
  { handle: 'veraz',        patterns: ['veraz', 'nosis', 'deuda', 'informe.*crediticio'] },
];

// ---------------------------------------------------------------------------
// Trigger
// ---------------------------------------------------------------------------
export const DEFAULT_FLOW_TRIGGER: FlowTrigger = {
  channel: 'whatsapp',
  type: 'channel',
};

// ---------------------------------------------------------------------------
// Nodes
// Column layout (x): phase0=0, phase1=300, phase2=600, phase3=900, phase4=1200, phase5=1500, phase6=1800
// ---------------------------------------------------------------------------
export const DEFAULT_FLOW_NODES: FlowNode[] = [
  // ── Phase 0: Start ──────────────────────────────────────────────────────
  {
    id: 'start',
    type: 'start',
    data: {},
    position: { x: 0, y: 300 },
  },

  // ── Phase 1: Greeting + state transition ────────────────────────────────
  {
    id: 'saludo',
    type: 'message',
    data: { text: 'Hola, soy el asistente de Prats & Simon Abogados. Contame brevemente tu consulta y te ayudo.' },
    position: { x: 300, y: 200 },
  },
  {
    id: 'setCalificando',
    type: 'setState',
    data: { state: 'calificando' },
    position: { x: 300, y: 350 },
  },

  // ── Phase 2: Question (silently waits for next message) ──────────────────
  {
    id: 'pregunta',
    type: 'question',
    data: { text: '', varName: 'relato' },
    position: { x: 600, y: 300 },
  },

  // ── Phase 3a: Hostile branch ─────────────────────────────────────────────
  {
    id: 'kwHostil',
    type: 'keyword',
    data: { groups: [{ handle: 'hostil', patterns: HOSTIL_PATTERNS }] },
    position: { x: 900, y: 100 },
  },
  {
    id: 'hostilFollow',
    type: 'setFollowUp',
    data: { followUp: 'hostil' },
    position: { x: 1200, y: 0 },
  },
  {
    id: 'hostilMsg',
    type: 'message',
    data: { text: 'Entiendo. Cerramos la conversación. Si necesitás ayuda, escribinos cuando quieras.' },
    position: { x: 1500, y: 0 },
  },
  {
    id: 'hostilClose',
    type: 'close',
    data: {},
    position: { x: 1800, y: 0 },
  },

  // ── Phase 3b: Rejection branch ───────────────────────────────────────────
  {
    id: 'kwRechazo',
    type: 'keyword',
    data: { groups: [{ handle: 'rechazo', patterns: ['no me interesa', 'no gracias', '^no\\b', 'd[ée]jenme', 'ya lo resolv', 'ya resolv'] }] },
    position: { x: 900, y: 300 },
  },
  {
    id: 'rechazoFollow',
    type: 'setFollowUp',
    data: { followUp: 'rechazo' },
    position: { x: 1200, y: 250 },
  },
  {
    id: 'rechazoMsg',
    type: 'message',
    data: { text: 'Sin problema, gracias por escribirnos. Quedamos a disposición.' },
    position: { x: 1500, y: 250 },
  },
  {
    id: 'rechazoClose',
    type: 'close',
    data: {},
    position: { x: 1800, y: 250 },
  },

  // ── Phase 3c: Materia keyword ────────────────────────────────────────────
  {
    id: 'kwMateria',
    type: 'keyword',
    data: { groups: MATERIA_PATTERNS },
    position: { x: 900, y: 500 },
  },

  // Per-materia setMateria nodes (7 nodes, one per materia)
  {
    id: 'setMat_jubilaciones',
    type: 'setMateria',
    data: { materia: 'jubilaciones' },
    position: { x: 1200, y: 400 },
  },
  {
    id: 'setMat_pension',
    type: 'setMateria',
    data: { materia: 'pension' },
    position: { x: 1200, y: 480 },
  },
  {
    id: 'setMat_art',
    type: 'setMateria',
    data: { materia: 'art' },
    position: { x: 1200, y: 560 },
  },
  {
    id: 'setMat_despidos',
    type: 'setMateria',
    data: { materia: 'despidos' },
    position: { x: 1200, y: 640 },
  },
  {
    id: 'setMat_transito',
    type: 'setMateria',
    data: { materia: 'transito' },
    position: { x: 1200, y: 720 },
  },
  {
    id: 'setMat_multas',
    type: 'setMateria',
    data: { materia: 'multas' },
    position: { x: 1200, y: 800 },
  },
  {
    id: 'setMat_veraz',
    type: 'setMateria',
    data: { materia: 'veraz' },
    position: { x: 1200, y: 880 },
  },

  // ── Phase 4: Post-materia: viabilidad + followUp + state ────────────────
  {
    id: 'setViab',
    type: 'setViabilidad',
    data: { viabilidad: 'media' },
    position: { x: 1500, y: 640 },
  },
  {
    id: 'interesado',
    type: 'setFollowUp',
    data: { followUp: 'interesado' },
    position: { x: 1800, y: 600 },
  },
  {
    id: 'setViable',
    type: 'setState',
    data: { state: 'viable' },
    position: { x: 2100, y: 600 },
  },
  {
    id: 'ofrece',
    type: 'message',
    data: { text: 'Tu caso parece viable. ¿Querés que coordinemos una cita con un asesor?' },
    position: { x: 2400, y: 600 },
  },

  // ── Phase 3d: "pedir más" loop back to pregunta ──────────────────────────
  {
    id: 'pedirMas',
    type: 'message',
    data: { text: '¿Podés contarme un poco más para entender tu caso?' },
    position: { x: 1200, y: 960 },
  },

  // ── Phase 5: Cita question ───────────────────────────────────────────────
  {
    id: 'preguntaCita',
    type: 'question',
    data: { text: '', varName: 'confirmacion' },
    position: { x: 2700, y: 600 },
  },

  // Hostile check at cita phase (fan-in to existing hostil chain)
  {
    id: 'kwHostilCita',
    type: 'keyword',
    data: { groups: [{ handle: 'hostil', patterns: HOSTIL_PATTERNS }] },
    position: { x: 3000, y: 350 },
  },

  // Rejection at cita phase
  {
    id: 'kwRechazoCita',
    type: 'keyword',
    data: { groups: [{ handle: 'rechazo', patterns: ['no me interesa', 'no gracias', '^no\\b', 'd[ée]jenme', 'ya lo resolv', 'ya resolv'] }] },
    position: { x: 3000, y: 500 },
  },
  {
    id: 'rechazoCitaFollow',
    type: 'setFollowUp',
    data: { followUp: 'rechazo' },
    position: { x: 3300, y: 400 },
  },
  {
    id: 'rechazoCitaMsg',
    type: 'message',
    data: { text: 'Entendido, quedamos a disposición.' },
    position: { x: 3600, y: 400 },
  },
  {
    id: 'rechazoCitaClose',
    type: 'close',
    data: {},
    position: { x: 3900, y: 400 },
  },

  // Affirmative / insistir loop
  {
    id: 'kwAfirma',
    type: 'keyword',
    data: { groups: [{ handle: 'afirma', patterns: ['\\bs[ií]\\b', 'dale', 'quiero', 'obvio', 'coordin', 'turno', 'cita', 'me interesa'] }] },
    position: { x: 3000, y: 650 },
  },
  {
    id: 'setAgendando',
    type: 'setState',
    data: { state: 'agendando' },
    position: { x: 3300, y: 700 },
  },
  {
    id: 'handoffCita',
    type: 'handoff',
    data: { reason: 'cliente listo para agendar' },
    position: { x: 3600, y: 700 },
  },
  {
    id: 'handoffMsg',
    type: 'message',
    data: { text: 'Perfecto, te paso con un asesor para coordinar el turno.' },
    position: { x: 3900, y: 700 },
  },

  // Insistir loop
  {
    id: 'insistirCita',
    type: 'message',
    data: { text: '¿Querés que coordinemos una cita? Respondé sí o no.' },
    position: { x: 3300, y: 850 },
  },
];

// ---------------------------------------------------------------------------
// Edges
// ---------------------------------------------------------------------------
export const DEFAULT_FLOW_EDGES: FlowEdge[] = [
  // start → saludo
  { id: 'e1', source: 'start', target: 'saludo' },
  // saludo → setCalificando
  { id: 'e2', source: 'saludo', target: 'setCalificando' },
  // setCalificando → pregunta
  { id: 'e3', source: 'setCalificando', target: 'pregunta' },
  // pregunta → kwHostil (after resume)
  { id: 'e4', source: 'pregunta', target: 'kwHostil' },

  // kwHostil: hostil → hostilFollow; none → kwRechazo
  { id: 'e5',  source: 'kwHostil', target: 'hostilFollow',  sourceHandle: 'hostil' },
  { id: 'e6',  source: 'kwHostil', target: 'kwRechazo',     sourceHandle: 'none' },
  // hostil chain
  { id: 'e7',  source: 'hostilFollow', target: 'hostilMsg' },
  { id: 'e8',  source: 'hostilMsg',    target: 'hostilClose' },

  // kwRechazo: rechazo → rechazoFollow; none → kwMateria
  { id: 'e9',  source: 'kwRechazo', target: 'rechazoFollow', sourceHandle: 'rechazo' },
  { id: 'e10', source: 'kwRechazo', target: 'kwMateria',     sourceHandle: 'none' },
  // rechazo chain
  { id: 'e11', source: 'rechazoFollow', target: 'rechazoMsg' },
  { id: 'e12', source: 'rechazoMsg',    target: 'rechazoClose' },

  // kwMateria: per-materia handles → setMat_<x>; none → pedirMas
  { id: 'e13', source: 'kwMateria', target: 'setMat_jubilaciones', sourceHandle: 'jubilaciones' },
  { id: 'e14', source: 'kwMateria', target: 'setMat_pension',      sourceHandle: 'pension' },
  { id: 'e15', source: 'kwMateria', target: 'setMat_art',          sourceHandle: 'art' },
  { id: 'e16', source: 'kwMateria', target: 'setMat_despidos',     sourceHandle: 'despidos' },
  { id: 'e17', source: 'kwMateria', target: 'setMat_transito',     sourceHandle: 'transito' },
  { id: 'e18', source: 'kwMateria', target: 'setMat_multas',       sourceHandle: 'multas' },
  { id: 'e19', source: 'kwMateria', target: 'setMat_veraz',        sourceHandle: 'veraz' },
  { id: 'e20', source: 'kwMateria', target: 'pedirMas',            sourceHandle: 'none' },

  // All setMat_* → setViab (fan-in via default edge — no sourceHandle needed)
  { id: 'e21', source: 'setMat_jubilaciones', target: 'setViab' },
  { id: 'e22', source: 'setMat_pension',      target: 'setViab' },
  { id: 'e23', source: 'setMat_art',          target: 'setViab' },
  { id: 'e24', source: 'setMat_despidos',     target: 'setViab' },
  { id: 'e25', source: 'setMat_transito',     target: 'setViab' },
  { id: 'e26', source: 'setMat_multas',       target: 'setViab' },
  { id: 'e27', source: 'setMat_veraz',        target: 'setViab' },

  // setViab → interesado → setViable → ofrece → preguntaCita
  { id: 'e28', source: 'setViab',    target: 'interesado' },
  { id: 'e29', source: 'interesado', target: 'setViable' },
  { id: 'e30', source: 'setViable',  target: 'ofrece' },
  { id: 'e31', source: 'ofrece',     target: 'preguntaCita' },

  // pedirMas → pregunta (LOOP: waits for next message)
  { id: 'e32', source: 'pedirMas', target: 'pregunta' },

  // preguntaCita → kwHostilCita (after resume)
  { id: 'e33', source: 'preguntaCita', target: 'kwHostilCita' },

  // kwHostilCita: hostil → hostilFollow (fan-in); none → kwRechazoCita
  { id: 'e43', source: 'kwHostilCita', target: 'hostilFollow',  sourceHandle: 'hostil' },
  { id: 'e44', source: 'kwHostilCita', target: 'kwRechazoCita', sourceHandle: 'none' },

  // kwRechazoCita: rechazo → rechazoCitaFollow; none → kwAfirma
  { id: 'e34', source: 'kwRechazoCita', target: 'rechazoCitaFollow', sourceHandle: 'rechazo' },
  { id: 'e35', source: 'kwRechazoCita', target: 'kwAfirma',          sourceHandle: 'none' },
  // rechazoCita chain
  { id: 'e36', source: 'rechazoCitaFollow', target: 'rechazoCitaMsg' },
  { id: 'e37', source: 'rechazoCitaMsg',    target: 'rechazoCitaClose' },

  // kwAfirma: afirma → setAgendando; none → insistirCita
  { id: 'e38', source: 'kwAfirma', target: 'setAgendando',  sourceHandle: 'afirma' },
  { id: 'e39', source: 'kwAfirma', target: 'insistirCita',  sourceHandle: 'none' },

  // agendando chain
  { id: 'e40', source: 'setAgendando', target: 'handoffCita' },
  { id: 'e41', source: 'handoffCita',  target: 'handoffMsg' },
  // handoffMsg: no outgoing edge → flow ends

  // insistirCita → preguntaCita (LOOP: silently waits again)
  { id: 'e42', source: 'insistirCita', target: 'preguntaCita' },
];
