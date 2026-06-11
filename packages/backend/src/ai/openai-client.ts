import OpenAI, { toFile } from 'openai';
import { MATERIAS } from '@pys/shared';
import { config } from '../core/config.js';
import { ClassificationSchema, type AiClient, type ClassifyInput, type Classification, type ChooseOneInput } from './types.js';

/** JSON Schema para Structured Outputs de OpenAI (fuerza la forma de Classification). */
const CLASSIFICATION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['materia', 'viabilidad', 'followUp', 'decision', 'clarifyText', 'reason'],
  properties: {
    materia: { type: 'string', enum: [...MATERIAS, 'desconocida'] },
    viabilidad: { type: 'string', enum: ['alta', 'media', 'baja', 'indeterminada'] },
    followUp: { type: 'string', enum: ['interesado', 'rechazo', 'postergar', 'resuelto', 'hostil', 'ambiguo'] },
    decision: { type: 'string', enum: ['greet', 'ask_more', 'offer_meeting', 'reject', 'handoff', 'hostile_close'] },
    clarifyText: { type: ['string', 'null'] },
    reason: { type: 'string' },
  },
} as const;

/** Construcción interna parametrizable del cliente OpenAI. */
function buildClient(apiKey: string, model: string): AiClient {
  const client = new OpenAI({ apiKey, timeout: config.aiTimeoutMs });

  return {
    async classify(input: ClassifyInput): Promise<Classification> {
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: input.systemPrompt },
          ...input.history.map((t) => ({ role: t.role === 'user' ? ('user' as const) : ('assistant' as const), content: t.text })),
          { role: 'user', content: input.currentTurn },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'classification', strict: true, schema: CLASSIFICATION_SCHEMA },
        },
      });
      const content = res.choices[0]?.message.content ?? '';
      return ClassificationSchema.parse(JSON.parse(content));
    },

    async transcribe(audioUrl: string): Promise<string> {
      const resp = await fetch(audioUrl);
      if (!resp.ok) throw new Error(`fetch audio ${resp.status}`);
      const buf = Buffer.from(await resp.arrayBuffer());
      const file = await toFile(buf, 'audio.ogg');
      const res = await client.audio.transcriptions.create({ model: config.aiTranscribeModel, file });
      return res.text;
    },

    async describeImage(imageUrl: string): Promise<string> {
      const res = await client.chat.completions.create({
        model,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: 'Describí brevemente, en español, qué se ve en esta imagen para una consulta legal (documento, accidente, lesión, etc.).' },
            { type: 'image_url', image_url: { url: imageUrl } },
          ],
        }],
      });
      return res.choices[0]?.message.content ?? '';
    },

    async chooseOne(input: ChooseOneInput): Promise<string> {
      const options = [...input.options, 'fallback'];
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: 'system', content: input.systemPrompt },
          { role: 'user', content: input.userText },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'choice', strict: true,
            schema: {
              type: 'object', additionalProperties: false, required: ['choice'],
              properties: { choice: { type: 'string', enum: options } },
            },
          },
        },
      });
      const content = res.choices[0]?.message.content ?? '{}';
      const parsed = JSON.parse(content) as { choice?: string };
      return options.includes(parsed.choice ?? '') ? parsed.choice! : 'fallback';
    },
  };
}

/** Cliente OpenAI con credenciales del entorno (sub-proyecto 3). */
export function createOpenAiClient(): AiClient {
  return buildClient(config.openaiApiKey, config.aiModel);
}

/** Cliente OpenAI con credenciales explícitas (nodo aiOrchestrator: key por nodo). */
export function createOpenAiClientWith(opts: { apiKey: string; model?: string }): AiClient {
  return buildClient(opts.apiKey, opts.model ?? config.aiModel);
}
