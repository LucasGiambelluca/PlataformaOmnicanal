import { DateTime } from 'luxon';
import type { NodeExecutor, ExecutorContext } from '../types.js';
import type { Slot } from '../../../scheduling/slots.js';
import type { Action } from '../../policy.js';

const TZ = 'America/Argentina/Buenos_Aires';
const OFFICE_LABEL: Record<string, string> = { caba: 'CABA', quilmes: 'Quilmes', haedo: 'Haedo', videollamada: 'Videollamada' };

function fmt(slot: Slot): string {
  const dt = DateTime.fromISO(slot.scheduledAt).setZone(TZ).setLocale('es');
  const fecha = dt.toFormat("cccc d 'de' LLLL HH:mm'hs'");
  return `${fecha} — ${slot.agentNombre} (${OFFICE_LABEL[slot.office] ?? slot.office})`;
}

export const agendarCitaExec: NodeExecutor = {
  type: 'agendarCita',
  async run(node, ctx: ExecutorContext) {
    if (!ctx.scheduling) {
      return { actions: [{ kind: 'reply', text: 'No puedo agendar en este momento, te contacta un asesor.' }, { kind: 'handoff', reason: 'scheduling_port_missing' }], end: true };
    }

    if (!ctx.resuming) {
      const daysAhead = Number(node.data.daysAhead ?? 14);
      const limit = Number(node.data.slotsToOffer ?? 5);
      const materia = (ctx.conversation.materia ?? null) as Parameters<NonNullable<ExecutorContext['scheduling']>['findSlots']>[0]['materia'];
      const slots = await ctx.scheduling.findSlots({ materia, daysAhead, limit });
      if (slots.length === 0) {
        return { actions: [{ kind: 'reply', text: 'No tengo turnos disponibles ahora, te contacta un asesor.' }, { kind: 'handoff', reason: 'sin_slots' }], end: true };
      }
      const lines = slots.map((s, i) => `${i + 1}) ${fmt(s)}`).join('\n');
      return {
        actions: [{ kind: 'reply', text: `Estos son los próximos turnos disponibles:\n${lines}\n\nRespondé con el número del turno que preferís.` }],
        context: { offeredSlots: slots },
        waitForInput: true,
      };
    }

    const offered = (ctx.context.offeredSlots as Slot[] | undefined) ?? [];
    // Tomamos el ÚLTIMO grupo de dígitos del input. El processor concatena los mensajes
    // del turno (y un mensaje previo puede re-aparecer por la precisión del watermark),
    // así "quiero un turno 2" o "2" → 2. El último número es la elección más reciente.
    const nums = ctx.input.match(/\d+/g);
    const n = nums ? parseInt(nums[nums.length - 1]!, 10) : NaN;
    if (!Number.isInteger(n) || n < 1 || n > offered.length) {
      return { actions: [{ kind: 'reply', text: 'No te entendí. Respondé con el número del turno (por ejemplo, 1).' }], waitForInput: true };
    }
    const chosen = offered[n - 1]!;
    const book: Action = { kind: 'bookSlot', agentId: chosen.agentId, office: chosen.office, scheduledAt: chosen.scheduledAt, durationMin: chosen.durationMin };
    const confirmText = `¡Listo! Te agendé para ${fmt(chosen)}. Te esperamos.`;
    return { actions: [book, { kind: 'reply', text: confirmText }] };
  },
};
