import type { ReactNode } from 'react';
import type { Channel } from '@pys/shared';

export function Button({ children, variant = 'gold', ...rest }: { children: ReactNode; variant?: 'gold' | 'navy' | 'ghost' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles: Record<string, React.CSSProperties> = {
    gold: { background: 'var(--gold)', color: 'var(--navy)' },
    navy: { background: 'var(--navy)', color: '#fff' },
    ghost: { background: '#fff', color: 'var(--muted)', border: '1px solid #d8dde4' },
  };
  return <button {...rest} style={{ border: 'none', borderRadius: 8, padding: '9px 16px', fontWeight: 900, fontSize: 13, ...styles[variant] }}>{children}</button>;
}

export function Tag({ children, color }: { children: ReactNode; color?: string }) {
  return <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 20, fontWeight: 700, background: '#eef1f5', color: color ?? 'var(--muted)' }}>{children}</span>;
}

const CH_LABEL: Record<Channel, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', tiktok: 'TikTok' };
const CH_COLOR: Record<Channel, string> = { whatsapp: 'var(--wa)', instagram: 'var(--ig)', messenger: 'var(--ms)', tiktok: '#111' };
export function ChannelTag({ channel }: { channel: Channel }) { return <Tag color={CH_COLOR[channel]}>{CH_LABEL[channel]}</Tag>; }

export function Avatar({ name, color }: { name: string; color?: string }) {
  const initials = name.split(' ').slice(0, 2).map((s) => s[0] ?? '').join('').toUpperCase();
  return <div style={{ width: 34, height: 34, borderRadius: '50%', background: color ?? 'var(--navy-2)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, flex: '0 0 34px' }}>{initials}</div>;
}
