import { useEffect, useState } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import type { Channel, Materia, Message } from '@pys/shared';
import { ChevronLeft } from 'lucide-react';
import { api } from '../../lib/api.js';
import { connectWs } from '../../lib/ws.js';
import { useAuth } from '../../lib/auth.js';
import { useIsMobile } from '../../lib/useMediaQuery.js';
import { Avatar, ChannelTag, Button, Tag } from '../../ui/components.js';

interface ConvRow { id: string; displayName: string; channel: Channel; materia: Materia | null; status: string; viabilidad: string | null; assignedAgentId: string | null; lastMessageAt: string; }

export function InboxPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const convs = useQuery({ queryKey: ['conversations'], queryFn: () => api.get<ConvRow[]>('/conversations') });
  const msgs = useQuery({ queryKey: ['messages', selected], enabled: !!selected, queryFn: () => api.get<Message[]>(`/conversations/${selected}/messages`) });

  useEffect(() => connectWs(() => { void qc.invalidateQueries({ queryKey: ['conversations'] }); if (selected) void qc.invalidateQueries({ queryKey: ['messages', selected] }); }), [qc, selected]);

  const invalidateConvs = () => qc.invalidateQueries({ queryKey: ['conversations'] });
  const take = useMutation({ mutationFn: (id: string) => api.post(`/conversations/${id}/take`), onSuccess: invalidateConvs });
  const release = useMutation({ mutationFn: (id: string) => api.post(`/conversations/${id}/release`), onSuccess: invalidateConvs });
  const close = useMutation({ mutationFn: (id: string) => api.post(`/conversations/${id}/close`), onSuccess: invalidateConvs });
  const send = useMutation({
    mutationFn: (vars: { id: string; body: string }) => api.post(`/conversations/${vars.id}/messages`, { body: vars.body }),
    onSuccess: () => { setDraft(''); if (selected) void qc.invalidateQueries({ queryKey: ['messages', selected] }); },
  });

  const isMobile = useIsMobile();
  const current = convs.data?.find((c) => c.id === selected) ?? null;
  const mine = !!current && current.assignedAgentId === user?.id;
  const closed = current?.status === 'cerrada';
  const showList = !isMobile || !selected;
  const showThread = !isMobile || !!selected;

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      {showList && (
      <div style={{ width: isMobile ? '100%' : 300, background: 'var(--cream)', borderRight: isMobile ? 'none' : '1px solid var(--line)', overflow: 'auto' }}>
        <div style={{ padding: '14px 16px', fontWeight: 900, color: 'var(--navy)', background: '#fff', borderBottom: '1px solid var(--line)' }}>Bandeja</div>
        {convs.data?.map((c) => (
          <div key={c.id} onClick={() => setSelected(c.id)} style={{ padding: '12px 16px', borderBottom: '1px solid #efeae1', display: 'flex', gap: 11, cursor: 'pointer', background: selected === c.id ? '#fff' : 'transparent', boxShadow: selected === c.id ? 'inset 3px 0 0 var(--gold)' : 'none' }}>
            <Avatar name={c.displayName} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>{c.displayName}</div>
              <div style={{ marginTop: 4, display: 'flex', gap: 5 }}><ChannelTag channel={c.channel} />{c.materia && <Tag>{c.materia}</Tag>}</div>
            </div>
          </div>
        ))}
      </div>
      )}
      {showThread && (
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: '#fff' }}>
        {!current ? <div style={{ margin: 'auto', color: 'var(--muted)' }}>Elegí una conversación</div> : (
          <>
            <div style={{ padding: '13px 18px', borderBottom: '1px solid #ececec', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                {isMobile && <button aria-label="Volver" onClick={() => setSelected(null)} style={{ background: 'transparent', border: 'none', color: 'var(--navy)', display: 'flex', padding: 2, flex: '0 0 auto' }}><ChevronLeft size={22} /></button>}
                <div style={{ fontWeight: 900, color: 'var(--navy)', minWidth: 0 }}>{current.displayName}<small style={{ display: 'block', color: 'var(--gold-ink)', fontSize: 10 }}>{current.materia ?? '—'} · viabilidad {current.viabilidad ?? '—'}{closed ? ' · cerrada' : ''}</small></div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {!current.assignedAgentId && !closed && <Button variant="navy" onClick={() => take.mutate(current.id)}>Tomar conversación</Button>}
                {mine && !closed && <Button variant="ghost" onClick={() => release.mutate(current.id)}>Soltar</Button>}
                {mine && !closed && <Button variant="ghost" onClick={() => close.mutate(current.id)}>Cerrar</Button>}
                {!!current.assignedAgentId && !mine && <span style={{ color: 'var(--muted)', fontSize: 12, alignSelf: 'center' }}>Asignada a otro agente</span>}
              </div>
            </div>
            <div style={{ flex: 1, padding: 18, display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--cream)', overflow: 'auto' }}>
              {msgs.data?.map((m) => (
                <div key={m.id} style={{ maxWidth: '62%', padding: '9px 13px', borderRadius: 13, fontSize: 13, alignSelf: m.direction === 'inbound' ? 'flex-start' : 'flex-end', background: m.direction === 'inbound' ? '#f0f1f4' : m.direction === 'outbound_bot' ? '#fff' : 'var(--navy)', color: m.direction === 'outbound_agent' ? '#fff' : 'var(--ink)', border: m.direction === 'outbound_bot' ? '1px dashed var(--gold)' : 'none' }}>{m.body}</div>
              ))}
            </div>
            {mine && !closed && (
              <form onSubmit={(e) => { e.preventDefault(); if (draft.trim()) send.mutate({ id: current.id, body: draft.trim() }); }}
                style={{ display: 'flex', gap: 8, padding: 14, borderTop: '1px solid #ececec', background: '#fff' }}>
                <input aria-label="mensaje" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Escribí una respuesta…"
                  style={{ flex: 1, border: '1px solid #d8dde4', borderRadius: 8, padding: '9px 12px', fontSize: 14 }} />
                <Button variant="gold" type="submit">Enviar</Button>
              </form>
            )}
          </>
        )}
      </div>
      )}
    </div>
  );
}
