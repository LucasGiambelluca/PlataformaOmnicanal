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
};
