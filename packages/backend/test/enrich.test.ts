import { describe, it, expect } from 'vitest';
import type { Message } from '@pys/shared';
import type { AiClient } from '../src/ai/types.js';
import { enrich } from '../src/ai/enrich.js';

function msg(p: Partial<Message>): Message {
  return {
    id: 'm', conversationId: 'c1', direction: 'inbound', type: 'text', body: '',
    mediaUrl: null, externalId: null, status: 'received', senderAgentId: null, createdAt: '', ...p,
  } as Message;
}

function fakeClient(over: Partial<AiClient> = {}): AiClient {
  return {
    classify: async () => { throw new Error('no usado'); },
    transcribe: async () => 'TRANSCRIPCION',
    describeImage: async () => 'DESCRIPCION_IMAGEN',
    chooseOne: async () => 'fallback',
    ...over,
  };
}

describe('enrich', () => {
  it('concatena el texto de los mensajes de texto', async () => {
    const out = await enrich(fakeClient(), [msg({ type: 'text', body: 'hola' }), msg({ type: 'text', body: 'tuve un accidente' })]);
    expect(out).toContain('hola');
    expect(out).toContain('tuve un accidente');
  });

  it('transcribe audios y los incluye en el turno', async () => {
    let calledWith: string | null = null;
    const client = fakeClient({ transcribe: async (url) => { calledWith = url; return 'me chocaron'; } });
    const out = await enrich(client, [msg({ type: 'audio', mediaUrl: 'http://x/a.ogg' })]);
    expect(calledWith).toBe('http://x/a.ogg');
    expect(out).toContain('me chocaron');
  });

  it('describe imágenes y las incluye en el turno', async () => {
    let calledWith: string | null = null;
    const client = fakeClient({ describeImage: async (url) => { calledWith = url; return 'foto de un choque'; } });
    const out = await enrich(client, [msg({ type: 'image', mediaUrl: 'http://x/i.jpg' })]);
    expect(calledWith).toBe('http://x/i.jpg');
    expect(out).toContain('foto de un choque');
  });

  it('si falla la transcripción degrada ese mensaje sin tirar el turno', async () => {
    const client = fakeClient({ transcribe: async () => { throw new Error('whisper down'); } });
    const out = await enrich(client, [msg({ type: 'text', body: 'hola' }), msg({ type: 'audio', mediaUrl: 'http://x/a.ogg' })]);
    expect(out).toContain('hola');
    expect(out).toContain('[audio no transcrito]');
  });

  it('si falla la descripción de imagen degrada ese mensaje sin tirar el turno', async () => {
    const client = fakeClient({ describeImage: async () => { throw new Error('vision down'); } });
    const out = await enrich(client, [msg({ type: 'image', mediaUrl: 'http://x/i.jpg' })]);
    expect(out).toContain('[imagen no procesada]');
  });
});
