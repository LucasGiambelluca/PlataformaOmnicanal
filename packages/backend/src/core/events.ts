import type { WsEvent } from '@pys/shared';
type Handler = (e: WsEvent) => void;
const handlers = new Set<Handler>();
export const bus = {
  subscribe(h: Handler): () => void { handlers.add(h); return () => handlers.delete(h); },
  publish(e: WsEvent): void { for (const h of handlers) h(e); },
};
