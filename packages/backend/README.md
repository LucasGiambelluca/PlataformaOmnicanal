# Backend — Prats & Simon

## Cómo correr (dev)

Requiere Docker (Postgres + Redis):

```bash
docker compose up -d
pnpm db:migrate
pnpm db:seed
pnpm dev                              # api (:3000) + panel (:5173)
pnpm --filter @pys/backend worker     # worker (ingest/outbound/scheduler) — en otra terminal
```

Demo del pipeline conversacional (con api + worker corriendo):

```bash
pnpm --filter @pys/backend sim:inbound --script happy-transito     # camino feliz → handoff
pnpm --filter @pys/backend sim:inbound --channel whatsapp --text "tuve un accidente"
pnpm --filter @pys/backend sim:inbound --stream --interval 5        # stream de demo
```

Sim mode (`CHANNELS_SIM=true`, por defecto) no pega a providers reales. Para conectar Meta/TikTok de verdad: setear credenciales + `CHANNELS_SIM=false` + `CHANNELS_VERIFY_SIGNATURE=true`.
