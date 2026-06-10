function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}
export const config = {
  databaseUrl: req('DATABASE_URL'),
  redisUrl: req('REDIS_URL'),
  sessionSecret: req('SESSION_SECRET'),
  port: Number(process.env.PORT ?? 3000),
  panelOrigin: process.env.PANEL_ORIGIN ?? 'http://localhost:5173',
  isProd: process.env.NODE_ENV === 'production',
  ingestDebounceMs: Number(process.env.INGEST_DEBOUNCE_MS ?? 6000),
  staleMs: Number(process.env.STALE_MS ?? 72 * 60 * 60 * 1000),
  channelsSim: process.env.CHANNELS_SIM !== 'false',
  channelsVerifySignature: process.env.CHANNELS_VERIFY_SIGNATURE === 'true',
  metaAppSecret: process.env.META_APP_SECRET ?? '',
  metaVerifyToken: process.env.META_VERIFY_TOKEN ?? 'dev-verify-token',
  // Clave AES-256-GCM (32 bytes = 64 hex) para cifrar credenciales de canal en DB.
  channelsTokenKey: process.env.CHANNELS_TOKEN_KEY ?? '',
  // Motor de IA (sub-proyecto 3). Sin OPENAI_API_KEY → aiEnabled=false → stubPolicy.
  openaiApiKey: process.env.OPENAI_API_KEY ?? '',
  aiEnabled: process.env.AI_ENABLED ? process.env.AI_ENABLED === 'true' : Boolean(process.env.OPENAI_API_KEY),
  aiModel: process.env.AI_MODEL ?? 'gpt-4o',
  aiTranscribeModel: process.env.AI_TRANSCRIBE_MODEL ?? 'whisper-1',
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 20000),
  // Motor de flujos (P1). Con FLOW_ENABLED=true, FlowPolicy reemplaza stub/IA.
  flowEnabled: process.env.FLOW_ENABLED === 'true',
};
