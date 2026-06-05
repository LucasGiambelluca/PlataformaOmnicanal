import type { Message } from '@pys/shared';
import type { AiClient } from './types.js';

/**
 * Convierte los mensajes nuevos del turno en un único texto que ve la IA.
 * Audio → transcripción (Whisper); imagen → descripción (visión).
 * Un fallo de multimedia degrada ESE mensaje (placeholder) pero no tira el turno.
 */
export async function enrich(client: AiClient, messages: Message[]): Promise<string> {
  const parts = await Promise.all(messages.map((m) => enrichOne(client, m)));
  return parts.filter((p) => p.length > 0).join('\n');
}

async function enrichOne(client: AiClient, m: Message): Promise<string> {
  if (m.type === 'audio') {
    if (!m.mediaUrl) return '[audio no transcrito]';
    try {
      return await client.transcribe(m.mediaUrl);
    } catch {
      return '[audio no transcrito]';
    }
  }
  if (m.type === 'image') {
    if (!m.mediaUrl) return '[imagen no procesada]';
    try {
      return await client.describeImage(m.mediaUrl);
    } catch {
      return '[imagen no procesada]';
    }
  }
  return m.body;
}
