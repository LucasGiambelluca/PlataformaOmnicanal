/**
 * Prueba manual del Motor de IA contra la API real de OpenAI.
 * Uso: pnpm --filter @pys/backend ai:smoke ["mensaje del cliente"]
 * Requiere OPENAI_API_KEY en el entorno. NO corre en CI.
 */
import type { Conversation } from '@pys/shared';
import { config } from '../core/config.js';
import { createOpenAiClient } from '../ai/openai-client.js';
import { buildSystemPrompt } from '../ai/prompts.js';

async function main(): Promise<void> {
  if (!config.openaiApiKey) {
    console.error('Falta OPENAI_API_KEY. Configurala en .env antes de correr el smoke.');
    process.exit(1);
  }
  const turn = process.argv[2] ?? 'Hola, me chocaron el auto la semana pasada y tengo lesiones en el cuello. ¿Me pueden ayudar?';
  const conv = { state: 'calificando', materia: null, viabilidad: null } as unknown as Conversation;

  const client = createOpenAiClient();
  console.log(`\n› Cliente: "${turn}"\n`);
  const start = Date.now();
  const result = await client.classify({ systemPrompt: buildSystemPrompt(conv), history: [], currentTurn: turn });
  console.log(`‹ Classification (${Date.now() - start}ms):`);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => { console.error('ai:smoke falló:', e); process.exit(1); });
