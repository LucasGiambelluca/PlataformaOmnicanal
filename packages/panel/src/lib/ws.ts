import type { WsEvent } from '@pys/shared';
export function connectWs(onEvent: (e: WsEvent) => void): () => void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onmessage = (m) => { try { onEvent(JSON.parse(m.data) as WsEvent); } catch { /* ignore */ } };
  return () => ws.close();
}
