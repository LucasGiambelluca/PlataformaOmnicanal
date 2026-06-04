import type { Materia } from '@pys/shared';
import type { Policy, PolicyContext, PolicyDecision, Action } from './policy.js';

const MATERIA_KW: [RegExp, Materia][] = [
  [/jubilaci|anses|moratoria/i, 'jubilaciones'],
  [/pensi[oó]n/i, 'pension'],
  [/\bart\b|riesgo.*trabajo|accidente.*laboral/i, 'art'],
  [/despid|indemniza|me echaron/i, 'despidos'],
  [/accidente|choque|tr[aá]nsito|me chocaron|siniestro/i, 'transito'],
  [/multa/i, 'multas'],
  [/veraz|nosis|deuda|informe.*crediticio/i, 'veraz'],
];
const HOSTIL = /idiota|estafa|garca|forro|basura|chorr/i;
const RECHAZO = /no me interesa|no gracias|^no\b|d[ée]jenme|ya lo resolv|ya resolv/i;
const AFIRMA = /\bs[ií]\b|dale|quiero|obvio|coordin|turno|cita|me interesa/i;

function detectMateria(text: string): Materia | null {
  for (const [re, m] of MATERIA_KW) if (re.test(text)) return m;
  return null;
}

export const stubPolicy: Policy = {
  async decide(ctx: PolicyContext): Promise<PolicyDecision> {
    const text = ctx.newMessages.map((m) => m.body).join(' ').toLowerCase();
    const actions: Action[] = [];
    const state = ctx.conversation.state;

    if (HOSTIL.test(text)) {
      actions.push({ kind: 'setFollowUp', followUp: 'hostil' }, { kind: 'reply', text: 'Entiendo. Cerramos la conversación. Si necesitás ayuda, escribinos cuando quieras.' }, { kind: 'close' });
      return { actions };
    }

    if (state === 'nuevo') {
      actions.push({ kind: 'reply', text: 'Hola, soy el asistente de Prats & Simon Abogados. Contame brevemente tu consulta y te ayudo.' }, { kind: 'setState', state: 'calificando' });
      return { actions };
    }

    if (state === 'calificando') {
      if (RECHAZO.test(text)) {
        actions.push({ kind: 'setFollowUp', followUp: 'rechazo' }, { kind: 'reply', text: 'Sin problema, gracias por escribirnos. Quedamos a disposición.' }, { kind: 'close' });
        return { actions };
      }
      const materia = detectMateria(text);
      if (materia) {
        actions.push(
          { kind: 'setMateria', materia },
          { kind: 'setViabilidad', viabilidad: 'media' },
          { kind: 'setFollowUp', followUp: 'interesado' },
          { kind: 'setState', state: 'viable' },
          { kind: 'reply', text: `Tu caso de ${materia} parece viable. ¿Querés que coordinemos una cita con un asesor?` },
        );
        return { actions };
      }
      actions.push({ kind: 'reply', text: '¿Podés contarme un poco más para entender tu caso?' });
      return { actions };
    }

    if (state === 'viable') {
      if (AFIRMA.test(text)) {
        actions.push({ kind: 'setState', state: 'agendando' }, { kind: 'handoff', reason: 'cliente listo para agendar' }, { kind: 'reply', text: 'Perfecto, te paso con un asesor para coordinar el turno.' });
        return { actions };
      }
      if (RECHAZO.test(text)) {
        actions.push({ kind: 'setFollowUp', followUp: 'rechazo' }, { kind: 'reply', text: 'Entendido, quedamos a disposición.' }, { kind: 'close' });
        return { actions };
      }
      actions.push({ kind: 'reply', text: '¿Querés que coordinemos una cita? Respondé sí o no.' });
      return { actions };
    }

    return { actions };
  },
};
