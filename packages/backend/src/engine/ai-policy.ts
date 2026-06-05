import type { Conversation, Message } from '@pys/shared';
import type { Policy, PolicyContext, PolicyDecision, Action } from './policy.js';
import type { AiClient, Classification, ChatTurn } from '../ai/types.js';
import { ClassificationSchema } from '../ai/types.js';
import { enrich } from '../ai/enrich.js';
import { buildSystemPrompt } from '../ai/prompts.js';
import { templates } from '../ai/templates.js';

/**
 * Policy basada en IA: enrich → prompt → classify → valida (zod) → mapea a Action[].
 * Cualquier fallo (classify lanza / zod inválido) → deriva a humano (handoff), sin reintentos.
 * Un fallo de multimedia degrada el mensaje dentro de `enrich`, no tira el turno.
 */
export function createAiPolicy(client: AiClient): Policy {
  return {
    async decide(ctx: PolicyContext): Promise<PolicyDecision> {
      try {
        const currentTurn = await enrich(client, ctx.newMessages);
        const history = toChatTurns(ctx.history ?? []);
        const systemPrompt = buildSystemPrompt(ctx.conversation);
        const raw = await client.classify({ systemPrompt, history, currentTurn });
        const classification = ClassificationSchema.parse(raw);
        return { actions: mapDecision(classification, ctx.conversation) };
      } catch (e) {
        const reason = `ai_error:${e instanceof Error ? e.message : String(e)}`;
        return { actions: [{ kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason }] };
      }
    },
  };
}

function toChatTurns(history: Message[]): ChatTurn[] {
  return history.map((m) => ({ role: m.direction === 'inbound' ? 'user' : 'assistant', text: m.body }));
}

/** Estado fijo por decision (no lo decide la IA); el processor lo descarta si !canTransition. */
function mapDecision(c: Classification, _conv: Conversation): Action[] {
  const actions: Action[] = [];

  // setMateria/setViabilidad solo si la IA tiene señal concreta.
  if (c.materia !== 'desconocida') actions.push({ kind: 'setMateria', materia: c.materia });
  if (c.viabilidad !== 'indeterminada') actions.push({ kind: 'setViabilidad', viabilidad: c.viabilidad });

  switch (c.decision) {
    case 'greet':
      actions.push({ kind: 'setState', state: 'calificando' }, { kind: 'reply', text: templates.saludo });
      break;
    case 'ask_more':
      actions.push({ kind: 'reply', text: c.clarifyText?.trim() || '¿Podés contarme un poco más sobre tu caso?' });
      break;
    case 'offer_meeting':
      actions.push(
        { kind: 'setFollowUp', followUp: 'interesado' },
        { kind: 'setState', state: 'viable' },
        { kind: 'reply', text: templates.viable },
      );
      break;
    case 'reject':
      actions.push({ kind: 'setFollowUp', followUp: 'rechazo' }, { kind: 'reply', text: templates.cierreAmable }, { kind: 'close' });
      break;
    case 'hostile_close':
      actions.push({ kind: 'setFollowUp', followUp: 'hostil' }, { kind: 'reply', text: templates.hostil }, { kind: 'close' });
      break;
    case 'handoff':
      actions.push({ kind: 'setState', state: 'agendando' }, { kind: 'reply', text: templates.derivacion }, { kind: 'handoff', reason: c.reason });
      break;
  }
  return actions;
}
