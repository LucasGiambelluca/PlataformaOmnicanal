import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PORT = process.env['PORT'] ?? 3000;
const BASE = `http://localhost:${PORT}`;
const __dirname = dirname(fileURLToPath(import.meta.url));

function arg(name: string, def: string): string;
function arg(name: string, def?: undefined): string | undefined;
function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] ?? def : def;
}
const has = (name: string) => process.argv.includes(`--${name}`);

function buildPayload(channel: string, user: string, text: string, phoneNumberId?: string) {
  const id = `${channel}-${user}-${Date.now()}-${Math.floor(performance.now())}`;
  if (channel === 'whatsapp') {
    return {
      entry: [
        {
          changes: [
            {
              value: {
                // Incluir phone_number_id permite al router B1 rutear por identityKey.
                // Si se omite, el router cae al fallback "única conexión activa del canal".
                ...(phoneNumberId ? { metadata: { phone_number_id: phoneNumberId } } : {}),
                contacts: [{ profile: { name: user }, wa_id: user }],
                messages: [
                  {
                    from: user,
                    id,
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: 'text',
                    text: { body: text },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
  }
  if (channel === 'tiktok') {
    return {
      data: {
        user: { open_id: user, nickname: user },
        message: {
          id,
          create_time: Math.floor(Date.now() / 1000),
          type: 'text',
          content: text,
        },
      },
    };
  }
  return {
    entry: [
      {
        messaging: [
          {
            sender: { id: user },
            recipient: { id: 'PAGE' },
            timestamp: Date.now(),
            message: { mid: id, text },
          },
        ],
      },
    ],
  };
}

async function postOne(channel: string, user: string, text: string, phoneNumberId?: string) {
  const res = await fetch(`${BASE}/webhooks/${channel}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(buildPayload(channel, user, text, phoneNumberId)),
  });
  console.log(`→ ${channel} ${user}: "${text}" (${res.status})`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const channel = arg('channel', 'whatsapp');
  const user = arg('user', `sim-${channel}-1`);
  const phoneNumberId = arg('phone-number-id');
  const scriptName = arg('script');
  if (scriptName !== undefined) {
    const turns: string[] = JSON.parse(
      readFileSync(join(__dirname, 'scripts', `${scriptName}.json`), 'utf8'),
    ) as string[];
    for (const t of turns) {
      await postOne(channel, user, t, phoneNumberId);
      await sleep(8000);
    }
    return;
  }
  if (has('stream')) {
    const interval = Number(arg('interval', '5')) * 1000;
    const frases = ['Hola, necesito ayuda', '¿Me podés llamar?', 'tuve un accidente', '¿cuánto sale?'];
    let i = 0;
    setInterval(() => {
      const frase = frases[i % frases.length] ?? frases[0] ?? '';
      void postOne(channel, `${user}-${i % 3}`, frase, phoneNumberId);
      i += 1;
    }, interval);
    console.log('stream corriendo (Ctrl-C para parar)');
    return;
  }
  await postOne(channel, user, arg('text', 'hola'), phoneNumberId);
}
void main();
